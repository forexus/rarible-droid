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
const SEND_MS = 80;        // my own character: ~12 updates a second
const BOT_SEND_MS = 140;   // the host's bots: ~7 a second (they are many, and puppets predict between updates)
const MAX_LEAD = 0.6;      // never predict a puppet more than this many seconds ahead
const r1 = (n) => Math.round(n * 10) / 10;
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
async function localTransport(onPlayers, room, want, lag = 0) {
  const ch = new BroadcastChannel('dumpguys-' + room);
  const me = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const players = new Map([[me, {}]]);
  const shared = {};
  let onEvent = () => {}, onHostMsg = () => {};
  const host = () => [...players.keys()].sort()[0];
  const handle = (ev) => {
    const m = ev.data;
    if (m.t === 'hello') { if (!players.has(m.id)) { players.set(m.id, {}); ch.postMessage({ t: 'hello', id: me }); for (const k in players.get(me)) ch.postMessage({ t: 'p', id: me, k, v: players.get(me)[k] }); for (const k in shared) if (host() === me) ch.postMessage({ t: 's', k, v: shared[k] }); onPlayers(); } }
    else if (m.t === 'bye') { players.delete(m.id); onPlayers(m.id); }
    else if (m.t === 's') shared[m.k] = m.v;
    else if (m.t === 'p') { if (!players.has(m.id)) players.set(m.id, {}); players.get(m.id)[m.k] = m.v; }
    else if (m.t === 'e') onEvent(m.d, m.from);
    else if (m.t === 'h') { if (host() === me) onHostMsg(m.d, m.from); }
  };
  // ?lagms=300 delays everything that arrives, to rehearse a slow connection
  ch.onmessage = (ev) => { if (lag && ev.data.t !== 'hello') setTimeout(() => handle(ev), lag); else handle(ev); };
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
    this.tr = opts.local ? await localTransport(changed, opts.room || 'test', opts.want || 2, opts.lag || 0) : await playroomTransport(changed, opts.code);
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
      (c.grounded ? 1 : 0) | (c.turbo > 0 ? 2 : 0) | (c.shield > 0 ? 4 : 0) | (c.out ? 8 : 0) | (c.finished ? 16 : 0) | (c.celebrate ? 32 : 0) | (c.spring > 0 ? 64 : 0),
      r1(c.vel.x), r1(c.vel.y), r1(c.vel.z)];
  }
  /**
   * A fresh update for a puppet. `sent` is when it left its owner (shared clock), so we know how old it is
   * and can place the puppet where its owner is NOW (position + velocity x age), not where it was.
   */
  apply(c, a, now, sent) {
    if (!a || !c.remote) return;
    const n = c.net || (c.net = { p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, t: 0, has: false, sent: 0 });
    if (n.has && n.sent === sent) return;
    n.sent = sent;
    const age = Math.max(0, Math.min(MAX_LEAD, (this.now() - sent) / 1000 || 0));
    if (!c.isBot) this.lag = this.lag === undefined ? age : this.lag * 0.9 + age * 0.1;
    n.v.set(a[6] || 0, a[7] || 0, a[8] || 0);
    const st = STATES[a[4]] || 'normal', f = a[5], air = !(f & 1);
    const lead = st === 'stun' || st === 'getup' || st === 'mantle' ? 0 : age;
    n.p.set(a[0] + n.v.x * lead, a[1] + (air ? Math.max(-3, n.v.y * lead - 13 * lead * lead) : 0), a[2] + n.v.z * lead);
    n.yaw = a[3]; n.t = now; n.air = air; n.still = lead === 0;
    c.vel.copy(n.v);
    if (!n.has || c.pos.distanceToSquared(n.p) > 49) c.pos.copy(n.p);
    n.has = true;
    n.st = st;
    if (c.pred) { if (st === 'stun') c.pred = null; }   // the owner confirmed the hit: follow the real thing
    if (!c.pred && c.state !== st) { c.state = st; c.stateT = 0; }
    c.grounded = !air; c.turbo = f & 2 ? 1 : 0; c.shield = f & 4 ? 2 : 0; c.spring = f & 64 ? 1 : 0;
  }
  /** Called every frame: send my characters, pull everyone else's, glide puppets toward their targets. */
  sync(chars, dt, player) {
    if (!this.tr) return;
    const now = performance.now(), host = this.host;
    // Clock: the host's time is the round clock. Each sample arrives a little late, so the largest
    // offset seen is the one that travelled fastest and is closest to the truth.
    if (host) { if (now - (this.lastClk || 0) > 1000) { this.lastClk = now; this.tr.setShared('clk', Date.now(), false); } this.offset = 0; }
    else { const c = this.tr.getShared('clk'); if (c && c !== this.clkSeen) { this.clkSeen = c; const off = c - Date.now(); this.offset = this.offInit ? Math.max(this.offset - 0.5, off) : off; this.offInit = true; } }
    // bots follow whoever is host right now (Playroom picks a new host if the old one leaves)
    for (const c of chars) if (c.isBot) c.remote = !host;
    if (now - this.lastSend > SEND_MS) {
      this.lastSend = now;
      if (player && !player.remote) {
        const a = this.pack(player), key = a.join(',');
        if (key !== this.sentKey || now - (this.sentAt || 0) > 500) { this.sentKey = key; this.sentAt = now; a.push(this.now()); this.tr.setMine('s', a, false); }
      }
    }
    if (host && now - (this.lastBots || 0) > BOT_SEND_MS) {
      this.lastBots = now;
      const o = { t: this.now() }; for (const c of chars) if (c.isBot && !c.out) o[c.netId] = this.pack(c);
      this.tr.setShared('bots', o, false);
    }
    const bots = host ? null : this.tr.getShared('bots');
    const k = 1 - Math.exp(-16 * dt);
    for (const c of chars) {
      if (!c.remote) continue;
      if (c.isBot) { if (bots && bots[c.netId]) this.apply(c, bots[c.netId], now, bots.t); }
      else { const a = this.tr.getOf(c.ownerId, 's'); if (a) this.apply(c, a, now, a[9]); }
      const n = c.net; if (!n || !n.has) continue;
      // between updates keep the target moving the way the owner was moving (for a short while)
      const quiet = (now - n.t) / 1000;
      if (!n.still && quiet < 0.35) { n.p.x += n.v.x * dt; n.p.z += n.v.z * dt; }
      else if (quiet > 0.35) c.vel.multiplyScalar(0.85);
      if (c.pred) {
        // a hit I dealt, shown ahead of the owner's confirmation
        const pr = c.pred; pr.t -= dt;
        pr.v.y -= 30 * dt; c.pos.addScaledVector(pr.v, dt);
        if (c.pos.y < pr.floor) { c.pos.y = pr.floor; pr.v.y = 0; pr.v.multiplyScalar(0.9); }
        if (pr.t <= 0) { c.pred = null; if (c.state !== n.st) { c.state = n.st || 'normal'; c.stateT = 0; } }
        c.stateT += dt;
        continue;
      }
      c.pos.lerp(n.p, k);
      let dy = n.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * k; c.root.rotation.y = c.yaw;
      c.stateT += dt;
    }
  }
}

export async function connectNet(look, opts) { return new Net().connect(look, opts); }
export { STATES };
