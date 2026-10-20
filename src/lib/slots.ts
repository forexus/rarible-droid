/** Three-reel slots. Same odds as a 21-stop strip: each icon once per reel, stop uniform. */

export const BASE_BET = 20;
export const HOLD_FEE = 5;

export const SLOT_SYMBOLS: { id: number; name: string; file: number }[] = [
  { id: 0, name: "Melon", file: 1 },
  { id: 1, name: "Lemon", file: 2 },
  { id: 2, name: "Cherries", file: 3 },
  { id: 3, name: "Orb", file: 4 },
  { id: 4, name: "Bloom", file: 5 },
  { id: 5, name: "Wave", file: 6 },
  { id: 6, name: "Diamond", file: 7 },
  { id: 7, name: "Ruby", file: 8 },
  { id: 8, name: "Heart", file: 9 },
  { id: 9, name: "Bell", file: 10 },
  { id: 10, name: "Cat", file: 11 },
  { id: 11, name: "Berry", file: 12 },
  { id: 12, name: "Clover", file: 13 },
  { id: 13, name: "Eight", file: 14 },
  { id: 14, name: "Leaf", file: 15 },
  { id: 15, name: "Star", file: 16 },
  { id: 16, name: "Chest", file: 17 },
  { id: 17, name: "Gold", file: 18 },
  { id: 18, name: "Crown", file: 19 },
  { id: 19, name: "Seven", file: 20 },
  { id: 20, name: "Bar", file: 21 },
];

/** Each reel is one of every icon. Middle symbol is the stop. Top is the stop before it, bottom the one after. */
export const STRIPS: number[][] = [
  [7, 3, 19, 1, 14, 6, 11, 0, 16, 8, 20, 4, 12, 5, 17, 9, 2, 15, 10, 18, 13],
  [2, 15, 8, 20, 5, 11, 18, 1, 13, 6, 0, 16, 9, 19, 4, 12, 7, 17, 3, 10, 14],
  [16, 4, 12, 9, 0, 18, 7, 14, 3, 20, 10, 1, 6, 15, 11, 8, 19, 5, 13, 2, 17],
];

export const THREE = [9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 16, 17, 18, 19, 20, 25, 35, 80];
export const PAIR = [2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 12];
export const EDGE3 = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 5, 7, 16];
export const EDGE2 = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];

const N = 21;

export type LineKind = "three" | "pair" | "split" | "miss";
export type RowName = "top" | "mid" | "bot";

export type LineHit = {
  row: RowName;
  kind: LineKind;
  symbol: number;
  mult: number;
  pay: number;
};

export type SlotState = {
  stops: [number, number, number];
  holdsAllowed: boolean;
  holdLock: boolean;
};

export type Pull = {
  state: SlotState;
  stops: [number, number, number];
  grid: number[][];
  lines: Record<RowName, LineHit>;
  cost: number;
  payout: number;
  kind: LineKind | "edge";
  mult: number;
  usedMask: number;
  holdIgnored: boolean;
};

export function freshSlots(): SlotState {
  return { stops: [0, 4, 8], holdsAllowed: false, holdLock: false };
}

/** Strip starts on the icons already showing, then rolls `laps` full turns and lands on `toStop`. */
export function spinStrip(reel: number, fromStop: number, toStop: number, laps = 2): number[] {
  const strip = STRIPS[reel]!;
  const startTop = (fromStop - 1 + N) % N;
  const endTop = (toStop - 1 + N) % N;
  const delta = (endTop - startTop + N) % N;
  const travel = Math.max(1, laps) * N + delta;
  const out: number[] = [];
  for (let i = 0; i < travel + 3; i++) out.push(strip[(startTop + i) % N]!);
  return out;
}

export function windowOf(reel: number, stop: number): [number, number, number] {
  const strip = STRIPS[reel]!;
  const at = (i: number) => strip[((i % N) + N) % N]!;
  return [at(stop - 1), at(stop), at(stop + 1)];
}

export function evalLine(a: number, b: number, c: number, three: number[], pair: number[]): Omit<LineHit, "row" | "pay"> {
  if (a === b && b === c) return { kind: "three", symbol: a, mult: three[a]! };
  if (a === b) return { kind: "pair", symbol: a, mult: pair[a]! };
  if (b === c) return { kind: "pair", symbol: b, mult: pair[b]! };
  if (a === c) return { kind: "split", symbol: a, mult: 0 };
  return { kind: "miss", symbol: -1, mult: 0 };
}

function bits(mask: number): number {
  let n = 0;
  for (let i = 0; i < 3; i++) if (mask & (1 << i)) n++;
  return n;
}

/** At most two reels. A third lock is dropped. */
export function sanitizeHold(mask: number): number {
  let out = 0;
  let n = 0;
  for (let i = 0; i < 3; i++) {
    if (mask & (1 << i)) {
      if (n >= 2) break;
      out |= 1 << i;
      n++;
    }
  }
  return out;
}

export function quoteSpin(state: SlotState, holdMask: number): { cost: number; used: number; ignored: boolean } {
  const ask = sanitizeHold(holdMask);
  const used = state.holdsAllowed && !state.holdLock ? ask : 0;
  return { cost: BASE_BET + HOLD_FEE * bits(used), used, ignored: ask !== 0 && used === 0 };
}

export function pull(state: SlotState, holdMask: number, rnd: () => number = Math.random): Pull {
  const quote = quoteSpin(state, holdMask);
  const stops: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    stops[i] = quote.used & (1 << i) ? state.stops[i]! : Math.floor(rnd() * N);
  }
  const grid = stops.map((stop, reel) => windowOf(reel, stop));
  const cols = [0, 1, 2].map((row) => grid.map((col) => col[row]!)) as [number, number, number][];
  const topEv = evalLine(cols[0]![0]!, cols[0]![1]!, cols[0]![2]!, EDGE3, EDGE2);
  const midEv = evalLine(cols[1]![0]!, cols[1]![1]!, cols[1]![2]!, THREE, PAIR);
  const botEv = evalLine(cols[2]![0]!, cols[2]![1]!, cols[2]![2]!, EDGE3, EDGE2);
  const line = (row: RowName, ev: Omit<LineHit, "row" | "pay">): LineHit => ({
    ...ev,
    row,
    pay: ev.mult * BASE_BET,
  });
  const lines = { top: line("top", topEv), mid: line("mid", midEv), bot: line("bot", botEv) };
  const payout = lines.top.pay + lines.mid.pay + lines.bot.pay;
  const kind: Pull["kind"] = midEv.kind === "miss" && payout > 0 ? "edge" : midEv.kind;
  const paid = payout > 0;
  return {
    state: {
      stops,
      holdLock: quote.used > 0,
      holdsAllowed: !paid,
    },
    stops,
    grid,
    lines,
    cost: quote.cost,
    payout,
    kind,
    mult: midEv.mult,
    usedMask: quote.used,
    holdIgnored: quote.ignored,
  };
}
