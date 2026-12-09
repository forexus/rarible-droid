// Online play on Playroom Kit (https://joinplayroom.com).
//
// Who decides what:
//   * every client simulates its OWN character against its own copy of the level (built from a shared seed
//     and run on a shared clock), and publishes that character's position ~15x a second;
//   * the HOST also simulates the bots, plans the rounds, rules on finishing places, keys and tails,
//     and announces each round's result;
//   * hits travel as small events: the attacker's client says "knock X", and X's owner applies it.
//
// Two transports share one interface: Playroom (real) and a BroadcastChannel stand-in used only by the
// automated tests (?mp=local), so the game logic above the transport is the code that gets tested.
import * as THREE from 'three';
import { G } from './util.js';

export const GAME_ID = 'kxjdVb3SD7PxwS6P5JPi';
export const MAX_PLAYERS = 30;   // the largest show the game offers
const SEND_MS = 66;
const STATES = ['normal', 'dive', 'getup', 'stun', 'mantle', 'slam', 'dash'];
const r2 = (n) => Math.round(n * 100) / 100;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

// ---------------- Playroom transport ----------------
async function playroomTransport(onPlayers, code) {
  if (!window.Playroom) await loadScript(new URL('./playroom.js', location.href).href);
  const PR = window.Playroom;
  const players = new Map();
  let onEvent = () => {}, onHostMsg = () => {};
  PR.onPlayerJoin((p) => {
    players.set(p.id, p); onPlayers();
    p.onQuit(() => { players.delete(p.id); onPlayers(p.id); });
  });
  // skipLobby: the game draws its own lobby (main.js), so Playroom only carries the connection.
  // With no code given, Playroom joins the room named in the page address (#r=R<code>) or opens a new one.
  const init = { gameId: GAME_ID, skipLobby: true, maxPlayersPerRoom: MAX_PLAYERS, reconnectGracePeriod: 8000 };
  if (code) init.roomCode = code;
  await PR.insertCoin(init);
  PR.RPC.register('e', async (data, sender) => { onEvent(data, sender && sender.id); });
  PR.RPC.register('h', async (data, sender) => { if (PR.isHost()) onHostMsg(data, sender && sender.id); });
  return {
    kind: 'playroom',
    isHost: () => PR.isHost(),
    me: () => PR.myPlayer().id,
    ids: () => [...players.keys()].sort(),
    nameOf: (id) => { const p = players.get(id); const pr = p && p.getProfile && p.getProfile(); return (pr && pr.name) || ''; },
    setShared: (k, v, rel) => PR.setState(k, v, !!rel),
    getShared: (k) => PR.getState(k),
    setMine: (k, v, rel) => PR.myPlayer().setState(k, v, !!rel),
    getOf: (id, k) => { const p = players.get(id); return p ? p.getState(k) : undefined; },
    send: (data) => PR.RPC.call('e', data, PR.RPC.Mode.OTHERS),
    toHost: (data) => { if (PR.isHost()) onHostMsg(data, PR.myPlayer().id); else PR.RPC.call('h', data, PR.RPC.Mode.HOST); },
    onEvent: (f) => { onEvent = f; }, onHostMsg: (f) => { onHostMsg = f; },
    roomCode: () => (PR.getRoomCode ? PR.getRoomCode() : ''),
    leave: () => { try { PR.myPlayer().leaveRoom(); } catch (e) {} },
  };
}

// ---------------- test transport (same tab origin, no server) ----------------
async function localTransport(onPlayers, room, want) {
  const ch = new BroadcastChannel('dumpguys-' + room);
  const me = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const players = new Map([[me, {}]]);
  const shared = {};
  let onEvent = () => {}, onHostMsg = () => {};
  const host = () => [...players.keys()].sort()[0];
  ch.onmessage = (ev) => {
    const m = ev.data;
    if (m.t === 'hello') { if (!players.has(m.id)) { players.set(m.id, {}); ch.postMessage({ t: 'hello', id: me }); for (const k in players.get(me)) ch.postMessage({ t: 'p', id: me, k, v: players.get(me)[k] }); for (const k in shared) if (host() === me) ch.postMessage({ t: 's', k, v: shared[k] }); onPlayers(); } }
    else if (m.t === 'bye') { players.delete(m.id); onPlayers(m.id); }
    else if (m.t === 's') shared[m.k] = m.v;
    else if (m.t === 'p') { if (!players.has(m.id)) players.set(m.id, {}); players.get(m.id)[m.k] = m.v; }
    else if (m.t === 'e') onEvent(m.d, m.from);
    else if (m.t === 'h') { if (host() === me) onHostMsg(m.d, m.from); }
  };
  ch.postMessage({ t: 'hello', id: me });
  window.addEventListener('pagehide', () => ch.postMessage({ t: 'bye', id: me }));
  const t0 = Date.now();
  while (players.size < want && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 300));
  return {
    kind: 'local',
    isHost: () => host() === me, me: () => me, ids: () => [...players.keys()].sort(), nameOf: () => '',
    setShared: (k, v) => { shared[k] = v; ch.postMessage({ t: 's', k, v }); },
    getShared: (k) => shared[k],
    setMine: (k, v) => { players.get(me)[k] = v; ch.postMessage({ t: 'p', id: me, k, v }); },
    getOf: (id, k) => (players.get(id) || {})[k],
    send: (d) => ch.postMessage({ t: 'e', d, from: me }),
    toHost: (d) => { if (host() === me) onHostMsg(d, me); else ch.postMessage({ t: 'h', d, from: me }); },
    onEvent: (f) => { onEvent = f; }, onHostMsg: (f) => { onHostMsg = f; },
    roomCode: () => room, leave: () => { ch.postMessage({ t: 'bye', id: me }); ch.close(); },
  };
}

// ---------------- the game-facing object (G.net) ----------------
export class Net {
  constructor() { this.tr = null; this.byId = new Map(); this.lastSend = 0; this.offset = 0; this.seen = {}; this.handlers = {}; this.quit = []; }
  get host() { return this.tr.isHost(); }
  get me() { return this.tr.me(); }
  get canGrab() { return true; }
  now() { return Date.now() + this.offset; }

  async connect(look, opts = {}) {
    const changed = (goneId) => { if (goneId) this.quit.push(goneId); };
    this.tr = opts.local ? await localTransport(changed, opts.room || 'test', opts.want || 2) : await playroomTransport(changed, opts.code);
    this.tr.setMine('look', look, true);
    this.tr.onEvent((d) => this.receive(d));
    this.tr.onHostMsg((d, from) => this.hostReceive(d, from));
    return this;
  }
  leave() { if (this.tr) this.tr.leave(); this.tr = null; }
  on(name, fn) { this.handlers[name] = fn; }

  /** Has a shared record (show / round / result) changed since we last looked? */
  fresh(key) {
    const v = this.tr.getShared(key);
    if (!v || v.n === undefined || this.seen[key] === v.n) return null;
    this.seen[key] = v.n;
    return v;
  }
  publish(key, value) { value.n = (this.pubN = (this.pubN || 0) + 1) + Math.floor(Math.random() * 1e6) * 1000; this.seen[key] = value.n; this.tr.setShared(key, value, true); return value; }
  looks() { const out = {}; for (const id of this.tr.ids()) out[id] = { ...(this.tr.getOf(id, 'look') || {}), prName: this.tr.nameOf(id) }; return out; }

  register(chars) { this.byId.clear(); for (const c of chars) if (c.netId) this.byId.set(c.netId, c); }
  char(id) { return this.byId.get(id); }

  // ---- events ----
  event(name, data) { if (this.tr) this.tr.send([name, data]); }
  toHost(name, data) { if (this.tr) this.tr.toHost([name, data]); }
  knock(c, dir, force, up, time) { this.event('kn', [c.netId, r2(dir.x), r2(dir.y), r2(dir.z), r2(force), up, time]); }
  grab(a, b) { this.event('grab', [a.netId, b.netId]); }
  claimKey(k, gen, c) { this.toHost('key', [k, gen, c.netId]); }
  receive(d) { const h = this.handlers[d[0]]; if (h) h(d[1]); }
  hostReceive(d, from) { const h = this.handlers['host:' + d[0]]; if (h) h(d[1], from); }

  // ---- state replication ----
  pack(c) {
    return [r2(c.pos.x), r2(c.pos.y), r2(c.pos.z), r2(c.yaw), STATES.indexOf(c.state),
      (c.grounded ? 1 : 0) | (c.turbo > 0 ? 2 : 0) | (c.shield > 0 ? 4 : 0) | (c.out ? 8 : 0) | (c.finished ? 16 : 0) | (c.celebrate ? 32 : 0) | (c.spring > 0 ? 64 : 0)];
  }
  apply(c, a, now) {
    if (!a || !c.remote) return;
    const n = c.net || (c.net = { p: new THREE.Vector3(), yaw: 0, t: 0, has: false });
    if (n.has && n.p.x === a[0] && n.p.y === a[1] && n.p.z === a[2] && n.st === a[4]) return;
    const dtp = Math.max(0.03, Math.min(0.3, (now - n.t) / 1000));
    if (n.has) c.vel.set((a[0] - n.p.x) / dtp, (a[1] - n.p.y) / dtp, (a[2] - n.p.z) / dtp);
    n.p.set(a[0], a[1], a[2]); n.yaw = a[3]; n.st = a[4]; n.t = now;
    if (!n.has || c.pos.distanceToSquared(n.p) > 36) c.pos.copy(n.p);
    n.has = true;
    const st = STATES[a[4]] || 'normal';
    if (c.state !== st) { c.state = st; c.stateT = 0; }
    const f = a[5];
    c.grounded = !!(f & 1); c.turbo = f & 2 ? 1 : 0; c.shield = f & 4 ? 2 : 0; c.spring = f & 64 ? 1 : 0;
  }
  /** Called every frame: send my characters, pull everyone else's, glide puppets toward their targets. */
  sync(chars, dt, player) {
    if (!this.tr) return;
    const now = performance.now(), host = this.host;
    // clock: the host's time is the round clock
    if (host) { if (now - (this.lastClk || 0) > 1500) { this.lastClk = now; this.tr.setShared('clk', Date.now(), false); } this.offset = 0; }
    else { const c = this.tr.getShared('clk'); if (c && c !== this.clkSeen) { this.clkSeen = c; const off = c - Date.now(); this.offset = this.offInit ? this.offset * 0.8 + off * 0.2 : off; this.offInit = true; } }
    // bots follow whoever is host right now (Playroom picks a new host if the old one leaves)
    for (const c of chars) if (c.isBot) c.remote = !host;
    if (now - this.lastSend > SEND_MS) {
      this.lastSend = now;
      if (player && !player.remote) this.tr.setMine('s', this.pack(player), false);
      if (host) { const o = {}; for (const c of chars) if (c.isBot) o[c.netId] = this.pack(c); this.tr.setShared('bots', o, false); }
    }
    const bots = host ? null : this.tr.getShared('bots');
    for (const c of chars) {
      if (!c.remote) continue;
      this.apply(c, c.isBot ? bots && bots[c.netId] : this.tr.getOf(c.ownerId, 's'), now);
      const n = c.net; if (!n || !n.has) continue;
      const k = 1 - Math.exp(-14 * dt);
      c.pos.lerp(n.p, k);
      let dy = n.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * k; c.root.rotation.y = c.yaw;
      c.stateT += dt;
      if (now - n.t > 400) c.vel.multiplyScalar(0.8);
    }
  }
}

export async function connectNet(look, opts) { return new Net().connect(look, opts); }
export { STATES };
