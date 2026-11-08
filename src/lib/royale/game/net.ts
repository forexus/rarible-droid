// Multiplayer layer on Playroom Kit, with an identical offline implementation for solo vs bots.
type Handler = (data: any, sender: string) => void;

export type PeerState = { id: string; name: string; color: string; state: any };

export type NetMode = "online" | "offline";

export interface Net {
  mode: NetMode;
  myId: string;
  myName: string;
  myColor: string;
  isHost(): boolean;
  roomCode(): string;
  peers(): PeerState[];
  setMyState(key: string, value: any, reliable?: boolean): void;
  setGlobal(key: string, value: any, reliable?: boolean): void;
  getGlobal(key: string): any;
  /** mode: "all" includes self, "others", "host" */
  send(name: string, data: any, mode?: "all" | "others" | "host"): void;
  on(name: string, h: Handler): void;
  onJoin(cb: (p: PeerState) => void): void;
  onQuit(cb: (id: string) => void): void;
  dispose(): void;
}

class OfflineNet implements Net {
  mode: NetMode = "offline";
  myId = "me";
  myName: string;
  myColor = "#fbf000";
  private handlers = new Map<string, Handler[]>();
  private globals = new Map<string, any>();
  constructor(name: string) {
    this.myName = name;
  }
  isHost() { return true; }
  roomCode() { return ""; }
  peers() { return []; }
  setMyState() {}
  setGlobal(k: string, v: any) { this.globals.set(k, v); }
  getGlobal(k: string) { return this.globals.get(k); }
  send(name: string, data: any, mode: "all" | "others" | "host" = "all") {
    if (mode === "others") return;
    for (const h of this.handlers.get(name) ?? []) h(data, this.myId);
  }
  on(name: string, h: Handler) {
    const a = this.handlers.get(name) ?? [];
    a.push(h);
    this.handlers.set(name, a);
  }
  onJoin() {}
  onQuit() {}
  dispose() { this.handlers.clear(); }
}

export async function createNet(opts: { online: boolean; name: string; maxPlayers: number; gameId?: string }): Promise<Net> {
  if (!opts.online) return new OfflineNet(opts.name);
  const pk = await import("playroomkit");
  await pk.insertCoin({
    skipLobby: true,
    maxPlayersPerRoom: opts.maxPlayers,
    ...(opts.gameId ? { gameId: opts.gameId } : {}),
    defaultPlayerStates: { s: null },
  });
  const me = pk.myPlayer();
  me.setState("name", opts.name, true);
  const players = new Map<string, any>();
  const joinCbs: ((p: PeerState) => void)[] = [];
  const quitCbs: ((id: string) => void)[] = [];
  const disposers: (() => void)[] = [];
  const toPeer = (p: any): PeerState => {
    const prof = p.getProfile?.() ?? {};
    return { id: p.id, name: p.getState("name") || prof.name || "Player", color: prof.color?.hexString ?? "#3fa4ff", state: p.getState("s") };
  };
  disposers.push(
    pk.onPlayerJoin((p: any) => {
      players.set(p.id, p);
      if (p.id !== me.id) for (const cb of joinCbs) cb(toPeer(p));
      p.onQuit(() => {
        players.delete(p.id);
        for (const cb of quitCbs) cb(p.id);
      });
    }),
  );
  const net: Net = {
    mode: "online",
    myId: me.id,
    myName: opts.name,
    myColor: me.getProfile?.().color?.hexString ?? "#fbf000",
    isHost: () => pk.isHost(),
    roomCode: () => pk.getRoomCode() ?? "",
    peers: () => [...players.values()].filter((p) => p.id !== me.id).map(toPeer),
    setMyState: (k, v, reliable = false) => me.setState(k, v, reliable),
    setGlobal: (k, v, reliable = false) => pk.setState(k, v, reliable),
    getGlobal: (k) => pk.getState(k),
    send: (name, data, mode = "all") => {
      const m = mode === "all" ? pk.RPC.Mode.ALL : mode === "others" ? pk.RPC.Mode.OTHERS : pk.RPC.Mode.HOST;
      void pk.RPC.call(name, data, m);
    },
    on: (name, h) => {
      disposers.push(pk.RPC.register(name, async (data: any, sender: any) => {
        h(data, sender?.id ?? "");
      }));
    },
    onJoin: (cb) => joinCbs.push(cb),
    onQuit: (cb) => quitCbs.push(cb),
    dispose: () => {
      for (const d of disposers) {
        try { d(); } catch { /* ignore */ }
      }
    },
  };
  return net;
}
