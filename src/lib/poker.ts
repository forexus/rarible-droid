import type { Card } from "./types";

export type HandScore = { score: number; name: string };

function aceHigh(r: number): number {
  return r === 1 ? 14 : r;
}

function pack(cat: number, ks: number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 15 + (ks[i] ?? 0);
  return s;
}

export function score5(cards: Card[]): HandScore {
  const ranks = cards.map((c) => aceHigh(c.r)).sort((a, b) => b - a);
  const flush = cards.every((c) => c.s === cards[0]!.s);
  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0]! - uniq[4]! === 4) straightHigh = uniq[0]!;
    if (uniq.join(",") === "14,5,4,3,2") straightHigh = 5;
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const g0 = groups[0]!;
  const g1 = groups[1];

  if (flush && straightHigh) {
    return {
      score: pack(8, [straightHigh]),
      name: straightHigh === 14 ? "Royal flush" : "Straight flush",
    };
  }
  if (g0[1] === 4) {
    return { score: pack(7, [g0[0], g1?.[0] ?? 0]), name: "Four of a kind" };
  }
  if (g0[1] === 3 && g1 && g1[1] === 2) {
    return { score: pack(6, [g0[0], g1[0]]), name: "Full house" };
  }
  if (flush) return { score: pack(5, ranks), name: "Flush" };
  if (straightHigh) return { score: pack(4, [straightHigh]), name: "Straight" };
  if (g0[1] === 3) {
    const kick = groups.filter((g) => g[1] === 1).map((g) => g[0]);
    return { score: pack(3, [g0[0], ...kick]), name: "Three of a kind" };
  }
  if (g0[1] === 2 && g1 && g1[1] === 2) {
    const kick = groups.find((g) => g[1] === 1)?.[0] ?? 0;
    const hi = Math.max(g0[0], g1[0]);
    const lo = Math.min(g0[0], g1[0]);
    return { score: pack(2, [hi, lo, kick]), name: "Two pair" };
  }
  if (g0[1] === 2) {
    const kick = groups.filter((g) => g[1] === 1).map((g) => g[0]);
    return { score: pack(1, [g0[0], ...kick]), name: "Pair" };
  }
  return { score: pack(0, ranks), name: "High card" };
}

export function bestHand(cards: Card[]): HandScore {
  if (cards.length < 5) return { score: 0, name: "—" };
  if (cards.length === 5) return score5(cards);
  let best: HandScore = { score: -1, name: "" };
  const n = cards.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      for (let c = b + 1; c < n; c++) {
        for (let d = c + 1; d < n; d++) {
          for (let e = d + 1; e < n; e++) {
            const sc = score5([cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!]);
            if (sc.score > best.score) best = sc;
          }
        }
      }
    }
  }
  return best;
}
