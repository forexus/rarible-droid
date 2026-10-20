import type { Card, Suit } from "./types";

export const SUITS: Suit[] = [0, 1, 2, 3];
export const SUIT_LABEL = ["♠", "♥", "♦", "♣"] as const;

export function isRed(card: Card): boolean {
  return card.s === 1 || card.s === 2;
}

export function rankLabel(r: number): string {
  if (r === 1) return "A";
  if (r === 11) return "J";
  if (r === 12) return "Q";
  if (r === 13) return "K";
  return String(r);
}

export function freshDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) {
    for (let r = 1; r <= 13; r++) deck.push({ r, s });
  }
  return deck;
}

export function shuffle<T>(list: T[], rnd: () => number = Math.random): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = a[i];
    a[i] = a[j]!;
    a[j] = tmp!;
  }
  return a;
}

export function multiDeck(decks: number): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < decks; i++) out.push(...freshDeck());
  return shuffle(out);
}

export function uid(prefix = ""): string {
  const n = Math.random().toString(36).slice(2, 10);
  return prefix ? `${prefix}-${n}` : n;
}

export function weekKey(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function formatPts(n: number): string {
  return new Intl.NumberFormat("en-US").format(Math.trunc(n));
}

export function shortAddr(addr: string): string {
  if (addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
