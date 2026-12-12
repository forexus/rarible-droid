// Connections. Three transports share one interface:
//   solo      nobody else: the table runs in this page;
//   playroom  online play on Playroom Kit, like Dump Guys;
//   local     a BroadcastChannel stand-in between tabs, used only by the automated tests (?mp=local).
// The host runs the table (host.js). Everyone else sends their moves to the host and draws what it publishes.
//
// Hole cards: the host seals each player's two cards with a key only that player can derive
// (ECDH P-256 -> AES-GCM), so other players at the table cannot read them from the shared state.
export const GAME_ID = '4z9FrcOZjla8ConV1dMp';   // the Playroom project for chips tables
export const MAX_PLAYERS = 8;
const subtle = globalThis.crypto && globalThis.crypto.subtle;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class Sealer {
  async init() {
    this.pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
    this.pub = b64(await subtle.exportKey('raw', this.pair.publicKey));
    this.keys = new Map();
    return this;
  }
  async keyFor(theirPub) {
    if (!this.keys.has(theirPub)) {
      const pk = await subtle.importKey('raw', unb64(theirPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      this.keys.set(theirPub, await subtle.deriveKey({ name: 'ECDH', public: pk }, this.pair.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
    }
    return this.keys.get(theirPub);
  }
  async seal(theirPub, cards, hand) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode('h' + hand) }, await this.keyFor(theirPub), new Uint8Array(cards));
    const out = new Uint8Array(12 + ct.byteLength); out.set(iv); out.set(new Uint8Array(ct), 12);
    return b64(out);
  }
  async open(theirPub, sealed, hand) {
    const raw = unb64(sealed);
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: new TextEncoder().encode('h' + hand) }, await this.keyFor(theirPub), raw.slice(12));
    return [...new Uint8Array(pt)];
  }
}

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
}

export function soloTransport() {
  const shared = {}, mine = {}; let onHostMsg = () => {};
  return {
    kind: 'solo', isHost: () => true, me: () => 'me', ids: () => ['me'],
    setShared: (k, v) => { shared[k] = v; }, getShared: (k) => shared[k],
    setMine: (k, v) => { mine[k] = v; }, getOf: (id, k) => mine[k],
    toHost: (d) => onHostMsg(d, 'me'), onHostMsg: (f) => { onHostMsg = f; },
    roomCode: () => '', leave: () => {},
  };
}

export async function playroomTransport(code) {
  if (!window.Playroom) await loadScript(new URL('./playroom.js', location.href).href);
  const PR = window.Playroom, players = new Map();
  let onHostMsg = () => {};
  PR.onPlayerJoin((p) => { players.set(p.id, p); p.onQuit(() => players.delete(p.id)); });
  const init = { gameId: GAME_ID, skipLobby: true, maxPlayersPerRoom: MAX_PLAYERS, reconnectGracePeriod: 8000 };
  if (code) init.roomCode = code;
  await PR.insertCoin(init);
  PR.RPC.register('h', async (data, sender) => { if (PR.isHost()) onHostMsg(data, sender && sender.id); });
  return {
    kind: 'playroom', isHost: () => PR.isHost(), me: () => PR.myPlayer().id, ids: () => [...players.keys()].sort(),
    setShared: (k, v) => PR.setState(k, v, true), getShared: (k) => PR.getState(k),
    setMine: (k, v) => PR.myPlayer().setState(k, v, true), getOf: (id, k) => { const p = players.get(id); return p ? p.getState(k) : undefined; },
    toHost: (d) => { if (PR.isHost()) onHostMsg(d, PR.myPlayer().id); else PR.RPC.call('h', d, PR.RPC.Mode.HOST); },
    onHostMsg: (f) => { onHostMsg = f; },
    roomCode: () => (PR.getRoomCode ? PR.getRoomCode() : ''), leave: () => { try { PR.myPlayer().leaveRoom(); } catch (e) {} },
  };
}

export async function localTransport(room) {
  const ch = new BroadcastChannel('droidholdem-' + room);
  const me = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const players = new Map([[me, {}]]), shared = {};
  let onHostMsg = () => {};
  const host = () => [...players.keys()].sort()[0];
  ch.onmessage = (ev) => {
    const m = ev.data;
    if (m.t === 'hello') { if (!players.has(m.id)) { players.set(m.id, {}); ch.postMessage({ t: 'hello', id: me }); for (const k in players.get(me)) ch.postMessage({ t: 'p', id: me, k, v: players.get(me)[k] }); if (host() === me) for (const k in shared) ch.postMessage({ t: 's', k, v: shared[k] }); } }
    else if (m.t === 'bye') players.delete(m.id);
    else if (m.t === 's') shared[m.k] = m.v;
    else if (m.t === 'p') { if (!players.has(m.id)) players.set(m.id, {}); players.get(m.id)[m.k] = m.v; }
    else if (m.t === 'h') { if (host() === me) onHostMsg(m.d, m.from); }
  };
  ch.postMessage({ t: 'hello', id: me });
  window.addEventListener('pagehide', () => ch.postMessage({ t: 'bye', id: me }));
  await new Promise((r) => setTimeout(r, 500));
  return {
    kind: 'local', isHost: () => host() === me, me: () => me, ids: () => [...players.keys()].sort(),
    setShared: (k, v) => { shared[k] = v; ch.postMessage({ t: 's', k, v }); }, getShared: (k) => shared[k],
    setMine: (k, v) => { players.get(me)[k] = v; ch.postMessage({ t: 'p', id: me, k, v }); }, getOf: (id, k) => (players.get(id) || {})[k],
    toHost: (d) => { if (host() === me) onHostMsg(d, me); else ch.postMessage({ t: 'h', d, from: me }); }, onHostMsg: (f) => { onHostMsg = f; },
    roomCode: () => room, leave: () => { ch.postMessage({ t: 'bye', id: me }); ch.close(); },
  };
}
