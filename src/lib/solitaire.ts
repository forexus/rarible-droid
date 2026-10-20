import type { Card } from "./types";
import { freshDeck, shuffle } from "./cards";

export type PileCard = Card & { up: boolean };

export type Klondike = {
  tableau: PileCard[][];
  foundations: PileCard[][];
  stock: PileCard[];
  waste: PileCard[];
  draw: 1 | 3;
};

export type Sel =
  | { zone: "waste" }
  | { zone: "tab"; col: number; index: number }
  | { zone: "found"; suit: number }
  | null;

function opposite(a: Card, b: Card): boolean {
  const red = (s: number) => s === 1 || s === 2;
  return red(a.s) !== red(b.s);
}

export function dealKlondike(draw: 1 | 3 = 1, rnd: () => number = Math.random): Klondike {
  const deck = shuffle(freshDeck(), rnd).map((c) => ({ ...c, up: false }));
  const tableau: PileCard[][] = [];
  for (let col = 0; col < 7; col++) {
    const pile: PileCard[] = [];
    for (let row = 0; row <= col; row++) {
      const card = deck.pop()!;
      card.up = row === col;
      pile.push(card);
    }
    tableau.push(pile);
  }
  return { tableau, foundations: [[], [], [], []], stock: deck, waste: [], draw };
}

function runOk(pile: PileCard[], index: number): boolean {
  const slice = pile.slice(index);
  if (slice.some((c) => !c.up)) return false;
  for (let i = 0; i < slice.length - 1; i++) {
    const a = slice[i]!;
    const b = slice[i + 1]!;
    if (!opposite(a, b) || a.r !== b.r + 1) return false;
  }
  return true;
}

function foundationIndex(card: Card, foundations: PileCard[][]): number {
  for (let i = 0; i < 4; i++) {
    const pile = foundations[i]!;
    if (pile.length === 0) {
      if (card.r === 1) return i;
    } else {
      const top = pile[pile.length - 1]!;
      if (top.s === card.s && top.r + 1 === card.r) return i;
    }
  }
  return -1;
}

export function klondikeWon(g: Klondike): boolean {
  return g.foundations.reduce((n, p) => n + p.length, 0) === 52;
}

function cloneCard(c: PileCard): PileCard {
  return { r: c.r, s: c.s, up: c.up };
}

function cloneKlondike(g: Klondike): Klondike {
  return {
    tableau: g.tableau.map((p) => p.map(cloneCard)),
    foundations: g.foundations.map((p) => p.map(cloneCard)),
    stock: g.stock.map(cloneCard),
    waste: g.waste.map(cloneCard),
    draw: g.draw,
  };
}

export function drawStock(g: Klondike): Klondike {
  if (g.stock.length === 0 && g.waste.length === 0) return g;
  const next = cloneKlondike(g);
  if (next.stock.length === 0) {
    next.stock = [...next.waste].reverse().map((c) => ({ ...c, up: false }));
    next.waste = [];
    return next;
  }
  const take = Math.min(next.draw, next.stock.length);
  for (let i = 0; i < take; i++) {
    const card = next.stock.pop()!;
    next.waste.push({ ...card, up: true });
  }
  return next;
}

export function applyKlondike(
  g: Klondike,
  sel: Sel,
  dest: { zone: "found" } | { zone: "tab"; col: number },
): Klondike | null {
  if (!sel) return null;
  if (dest.zone === "tab" && sel.zone === "tab" && sel.col === dest.col) return null;
  if (dest.zone === "found" && sel.zone === "found") return null;
  let moving: PileCard[] = [];
  const next = cloneKlondike(g);
  if (sel.zone === "waste") {
    if (next.waste.length === 0) return null;
    moving = [next.waste[next.waste.length - 1]!];
  } else if (sel.zone === "found") {
    const pile = next.foundations[sel.suit];
    if (!pile || pile.length === 0) return null;
    moving = [pile[pile.length - 1]!];
  } else {
    const pile = next.tableau[sel.col];
    if (!pile || !runOk(pile, sel.index)) return null;
    moving = pile.slice(sel.index);
  }
  const head = moving[0]!;
  if (dest.zone === "found") {
    if (moving.length !== 1) return null;
    const idx = foundationIndex(head, next.foundations);
    if (idx < 0) return null;
    next.foundations[idx]!.push({ ...head, up: true });
  } else {
    const pile = next.tableau[dest.col]!;
    if (pile.length === 0) {
      if (head.r !== 13) return null;
    } else {
      const top = pile[pile.length - 1]!;
      if (!top.up || !opposite(top, head) || top.r !== head.r + 1) return null;
    }
    pile.push(...moving.map((c) => ({ ...c, up: true })));
  }
  if (sel.zone === "waste") next.waste.pop();
  else if (sel.zone === "found") next.foundations[sel.suit]!.pop();
  else {
    const pile = next.tableau[sel.col]!;
    pile.splice(sel.index);
    const top = pile[pile.length - 1];
    if (top && !top.up) pile[pile.length - 1] = { ...top, up: true };
  }
  return next;
}

export function sendHome(g: Klondike): Klondike {
  let cur = g;
  let moved = true;
  let guard = 0;
  while (moved && guard < 80) {
    moved = false;
    guard += 1;
    if (cur.waste.length) {
      const next = applyKlondike(cur, { zone: "waste" }, { zone: "found" });
      if (next) {
        cur = next;
        moved = true;
        continue;
      }
    }
    for (let col = 0; col < 7; col++) {
      const pile = cur.tableau[col]!;
      if (!pile.length || !pile[pile.length - 1]!.up) continue;
      const next = applyKlondike(cur, { zone: "tab", col, index: pile.length - 1 }, { zone: "found" });
      if (next) {
        cur = next;
        moved = true;
        break;
      }
    }
  }
  return cur;
}

export type FreeCellState = {
  columns: PileCard[][];
  cells: (PileCard | null)[];
  foundations: PileCard[][];
};

export function dealFreeCell(rnd: () => number = Math.random): FreeCellState {
  const deck = shuffle(freshDeck(), rnd).map((c) => ({ ...c, up: true }));
  const columns: PileCard[][] = Array.from({ length: 8 }, () => []);
  deck.forEach((c, i) => columns[i % 8]!.push(c));
  return { columns, cells: [null, null, null, null], foundations: [[], [], [], []] };
}

function seqOk(pile: PileCard[], index: number): boolean {
  const slice = pile.slice(index);
  for (let i = 0; i < slice.length - 1; i++) {
    const a = slice[i]!;
    const b = slice[i + 1]!;
    if (!opposite(a, b) || a.r !== b.r + 1) return false;
  }
  return slice.length > 0;
}

export function freeCellWon(g: FreeCellState): boolean {
  return g.foundations.every((p) => p.length === 13);
}

export function moveFreeCell(
  g: FreeCellState,
  from: { zone: "col"; col: number; index: number } | { zone: "cell"; cell: number },
  to: { zone: "col"; col: number } | { zone: "cell" } | { zone: "found" },
): FreeCellState | null {
  const next: FreeCellState = {
    columns: g.columns.map((c) => c.slice()),
    cells: g.cells.slice(),
    foundations: g.foundations.map((f) => f.slice()),
  };
  let moving: PileCard[] = [];
  if (from.zone === "cell") {
    const card = next.cells[from.cell];
    if (!card) return null;
    moving = [card];
  } else {
    const pile = next.columns[from.col];
    if (!pile || !seqOk(pile, from.index)) return null;
    moving = pile.slice(from.index);
  }
  const head = moving[0]!;
  if (to.zone === "cell") {
    if (moving.length !== 1) return null;
    const slot = next.cells.findIndex((c) => c === null);
    if (slot < 0) return null;
    next.cells[slot] = { ...head, up: true };
  } else if (to.zone === "found") {
    if (moving.length !== 1) return null;
    const fi = next.foundations.findIndex((p) => {
      if (p.length === 0) return head.r === 1;
      const top = p[p.length - 1]!;
      return top.s === head.s && top.r + 1 === head.r;
    });
    if (fi < 0) return null;
    next.foundations[fi]!.push({ ...head, up: true });
  } else {
    if (from.zone === "col" && from.col === to.col) return null;
    const dest = next.columns[to.col];
    if (!dest) return null;
    const toEmpty = dest.length === 0;
    if (!toEmpty) {
      const top = dest[dest.length - 1]!;
      if (!opposite(top, head) || top.r !== head.r + 1) return null;
    }
    dest.push(...moving.map((c) => ({ ...c, up: true })));
  }
  if (from.zone === "cell") next.cells[from.cell] = null;
  else next.columns[from.col]!.splice(from.index);
  return next;
}

export function sendFreeHome(g: FreeCellState): FreeCellState {
  let cur = g;
  let moved = true;
  let guard = 0;
  while (moved && guard < 80) {
    moved = false;
    guard += 1;
    for (let i = 0; i < 4; i++) {
      if (!cur.cells[i]) continue;
      const next = moveFreeCell(cur, { zone: "cell", cell: i }, { zone: "found" });
      if (next) {
        cur = next;
        moved = true;
      }
    }
    for (let col = 0; col < 8; col++) {
      const pile = cur.columns[col]!;
      if (!pile.length) continue;
      const next = moveFreeCell(cur, { zone: "col", col, index: pile.length - 1 }, { zone: "found" });
      if (next) {
        cur = next;
        moved = true;
      }
    }
  }
  return cur;
}

export const TRI_BLOCKERS: Record<number, [number, number]> = {
  0: [3, 4],
  1: [5, 6],
  2: [7, 8],
  3: [9, 10],
  4: [10, 11],
  5: [12, 13],
  6: [13, 14],
  7: [15, 16],
  8: [16, 17],
  9: [18, 19],
  10: [19, 20],
  11: [20, 21],
  12: [21, 22],
  13: [22, 23],
  14: [23, 24],
  15: [24, 25],
  16: [25, 26],
  17: [26, 27],
};

export function triFree(removed: boolean[], index: number): boolean {
  if (removed[index]) return false;
  const b = TRI_BLOCKERS[index];
  if (!b) return true;
  return removed[b[0]] && removed[b[1]];
}

export function triAdjacent(a: number, b: number): boolean {
  const d = Math.abs(a - b);
  return d === 1 || d === 12;
}

export type TriState = {
  tableau: (Card | null)[];
  removed: boolean[];
  stock: Card[];
  waste: Card | null;
  cleared: number;
  score: number;
  streak: number;
};

export function dealTri(rnd: () => number = Math.random): TriState {
  const deck = shuffle(freshDeck(), rnd);
  const tableau = deck.slice(0, 28);
  const stock = deck.slice(28);
  return { tableau, removed: Array(28).fill(false), stock, waste: stock.pop() ?? null, cleared: 0, score: 0, streak: 0 };
}

function homeCount(piles: PileCard[][]): number {
  return piles.reduce((n, p) => n + p.length, 0);
}

function klondikeKey(g: Klondike): string {
  const tab = g.tableau.map((p) => p.map((c) => `${c.r}${c.s}${c.up ? "u" : "d"}`).join(".")).join("|");
  const found = g.foundations.map((p) => p.map((c) => `${c.r}${c.s}`).join(".")).join("|");
  const stock = g.stock.map((c) => `${c.r}${c.s}`).join(".");
  const waste = g.waste.map((c) => `${c.r}${c.s}`).join(".");
  return `${g.draw}:${tab}:${found}:${stock}:${waste}`;
}

function klondikeDowns(g: Klondike): number {
  return g.tableau.reduce((n, p) => n + p.filter((c) => !c.up).length, 0);
}

/** True when no draw, reveal, or build can put another card home. Swapping a pile back and forth does not count. */
export function klondikeStuck(live: Klondike): boolean {
  const start = cloneKlondike(live);
  if (klondikeWon(start)) return false;
  const startHome = homeCount(start.foundations);
  const startDown = klondikeDowns(start);
  if (homeCount(sendHome(start).foundations) > startHome) return false;
  const seen = new Set<string>();
  const q: Klondike[] = [start];
  let steps = 0;
  while (q.length && steps < 1500) {
    const cur = q.shift()!;
    const key = klondikeKey(cur);
    if (seen.has(key)) continue;
    seen.add(key);
    steps += 1;
    if (homeCount(cur.foundations) > startHome || klondikeDowns(cur) < startDown) return false;
    const nexts = klondikeBranches(cur);
    for (const next of nexts) {
      if (homeCount(next.foundations) > startHome || klondikeDowns(next) < startDown) return false;
      q.push(next);
    }
  }
  return q.length === 0;
}

function klondikeBranches(g: Klondike): Klondike[] {
  const out: Klondike[] = [];
  const drawn = drawStock(g);
  if (drawn !== g) out.push(drawn);
  if (g.waste.length) {
    const toFound = applyKlondike(g, { zone: "waste" }, { zone: "found" });
    if (toFound) out.push(toFound);
    for (let col = 0; col < 7; col++) {
      const toTab = applyKlondike(g, { zone: "waste" }, { zone: "tab", col });
      if (toTab) out.push(toTab);
    }
  }
  for (let col = 0; col < 7; col++) {
    const pile = g.tableau[col]!;
    for (let index = 0; index < pile.length; index++) {
      if (!pile[index]!.up || !runOk(pile, index)) continue;
      const reveals = index > 0 && !pile[index - 1]!.up;
      const toFound = applyKlondike(g, { zone: "tab", col, index }, { zone: "found" });
      if (toFound) out.push(toFound);
      for (let to = 0; to < 7; to++) {
        if (to === col) continue;
        const dest = g.tableau[to]!;
        const wholeFaceUp = index === 0;
        if (!reveals && wholeFaceUp && dest.length === 0) continue;
        const toTab = applyKlondike(g, { zone: "tab", col, index }, { zone: "tab", col: to });
        if (!toTab) continue;
        if (!reveals && wholeFaceUp && dest.length > 0) {
          const back = applyKlondike(toTab, { zone: "tab", col: to, index: dest.length }, { zone: "tab", col });
          if (back && klondikeKey(back) === klondikeKey(g)) continue;
        }
        out.push(toTab);
      }
    }
  }
  return out;
}

function freeKey(g: FreeCellState): string {
  const cols = g.columns.map((p) => p.map((c) => `${c.r}${c.s}`).join(".")).join("|");
  const cells = g.cells.map((c) => (c ? `${c.r}${c.s}` : "_")).join(".");
  const found = g.foundations.map((p) => p.map((c) => `${c.r}${c.s}`).join(".")).join("|");
  return `${cols}:${cells}:${found}`;
}

/** True when no sequence of builds can send another card home. */
export function freeCellStuck(start: FreeCellState): boolean {
  if (freeCellWon(start)) return false;
  const startHome = homeCount(start.foundations);
  if (homeCount(sendFreeHome(start).foundations) > startHome) return false;
  const seen = new Set<string>();
  const q: FreeCellState[] = [start];
  let steps = 0;
  while (q.length && steps < 2000) {
    const cur = q.shift()!;
    const key = freeKey(cur);
    if (seen.has(key)) continue;
    seen.add(key);
    steps += 1;
    if (homeCount(cur.foundations) > startHome) return false;
    for (const next of freeBranches(cur)) {
      if (homeCount(next.foundations) > startHome) return false;
      q.push(next);
    }
  }
  return q.length === 0;
}

function freeBranches(g: FreeCellState): FreeCellState[] {
  const out: FreeCellState[] = [];
  for (let i = 0; i < 4; i++) {
    if (!g.cells[i]) continue;
    const home = moveFreeCell(g, { zone: "cell", cell: i }, { zone: "found" });
    if (home) out.push(home);
    for (let col = 0; col < 8; col++) {
      const toCol = moveFreeCell(g, { zone: "cell", cell: i }, { zone: "col", col });
      if (toCol) out.push(toCol);
    }
  }
  for (let col = 0; col < 8; col++) {
    const pile = g.columns[col]!;
    for (let index = 0; index < pile.length; index++) {
      if (!seqOk(pile, index)) continue;
      if (index === pile.length - 1) {
        const home = moveFreeCell(g, { zone: "col", col, index }, { zone: "found" });
        if (home) out.push(home);
      }
      if (index === pile.length - 1) {
        const toCell = moveFreeCell(g, { zone: "col", col, index }, { zone: "cell" });
        if (toCell) out.push(toCell);
      }
      for (let to = 0; to < 8; to++) {
        if (to === col) continue;
        const toCol = moveFreeCell(g, { zone: "col", col, index }, { zone: "col", col: to });
        if (toCol) out.push(toCol);
      }
    }
  }
  return out;
}

export function triStuck(g: TriState): boolean {
  if (g.removed.every(Boolean)) return false;
  if (g.stock.length > 0) return false;
  if (!g.waste) return true;
  for (let i = 0; i < g.tableau.length; i++) {
    const card = g.tableau[i];
    if (card && triFree(g.removed, i) && triAdjacent(card.r, g.waste.r)) return false;
  }
  return true;
}

export function triPositions(): { x: number; y: number }[] {
  const pos: { x: number; y: number }[] = [];
  for (let i = 18; i <= 27; i++) pos[i] = { x: i - 18, y: 3 };
  for (let i = 17; i >= 0; i--) {
    const b = TRI_BLOCKERS[i]!;
    pos[i] = { x: (pos[b[0]]!.x + pos[b[1]]!.x) / 2, y: pos[b[0]]!.y - 1 };
  }
  return pos;
}
