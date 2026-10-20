import type { FeedItem, LedgerRow, Member, Raffle, StageEvent } from "./types";

export type AnalyticsRange = "24h" | "7d" | "30d" | "365d";

export type AnalyticsBucket = {
  at: number;
  label: string;
  active: number;
  signups: number;
  earned: number;
  spent: number;
};

export type GameStat = { name: string; plays: number; earned: number; spent: number };

export type AnalyticsReport = {
  range: AnalyticsRange;
  buckets: AnalyticsBucket[];
  active: number;
  signups: number;
  earned: number;
  spent: number;
  net: number;
  collectors: number;
  wallets: number;
  evm: number;
  sol: number;
  countries: number;
  paused: number;
  tickets: number;
  rafflesOpen: number;
  draws: number;
  stageClaims: number;
  sales: number;
  gacha: number;
  games: GameStat[];
  source: "live" | "preview";
};

const GAMES: [string, string][] = [
  ["blackjack", "Blackjack"],
  ["poker", "Poker"],
  ["roulette", "Roulette"],
  ["slots", "Slots"],
  ["mint rush", "Mint Rush+"],
  ["orbit", "Orbit Rush"],
  ["r-hunt", "R-Hunt"],
  ["snakes", "R-Snakes"],
  ["klondike", "Klondike"],
  ["freecell", "FreeCell"],
  ["tripeaks", "TriPeaks"],
  ["tic tac toe", "Tic Tac Toe"],
  ["raffle", "Raffles"],
  ["stage", "Stage"],
  ["floor", "Floor"],
];

export function gameName(reason: string): string {
  const text = reason.toLowerCase();
  for (const [needle, name] of GAMES) {
    if (text.includes(needle)) return name;
  }
  return "Other";
}

export function bucketEdges(range: AnalyticsRange, now = Date.now()): number[] {
  const clock = new Date(now);
  if (range === "24h") {
    const end = Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth(), clock.getUTCDate(), clock.getUTCHours() + 1);
    return Array.from({ length: 25 }, (_, i) => end - (24 - i) * 3_600_000);
  }
  if (range === "365d") {
    const start = Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth() - 11, 1);
    return Array.from({ length: 13 }, (_, i) => {
      const day = new Date(start);
      return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + i, 1);
    });
  }
  const days = range === "7d" ? 7 : 30;
  const end = Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth(), clock.getUTCDate() + 1);
  return Array.from({ length: days + 1 }, (_, i) => end - (days - i) * 86_400_000);
}

export function bucketLabel(range: AnalyticsRange, at: number): string {
  const zone = "UTC";
  if (range === "24h") return new Date(at).toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
  if (range === "365d") return new Date(at).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: zone });
  return new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "short", timeZone: zone });
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function reportFromBot(raw: Record<string, unknown>, range: AnalyticsRange): AnalyticsReport | null {
  if (raw.ok === false || !Array.isArray(raw.buckets)) return null;
  const buckets: AnalyticsBucket[] = raw.buckets.map((item) => {
    const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return {
      at: num(row.at),
      label: typeof row.label === "string" ? row.label : "",
      active: num(row.active),
      signups: num(row.signups),
      earned: num(row.earned),
      spent: num(row.spent),
    };
  });
  const games = Array.isArray(raw.games)
    ? raw.games.map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return { name: String(row.name || "Other"), plays: num(row.plays), earned: num(row.earned), spent: num(row.spent) };
      })
    : [];
  const picked = (["24h", "7d", "30d", "365d"] as const).includes(raw.range as AnalyticsRange) ? (raw.range as AnalyticsRange) : range;
  return {
    range: picked,
    buckets,
    active: num(raw.active),
    signups: num(raw.signups),
    earned: num(raw.earned),
    spent: num(raw.spent),
    net: num(raw.net),
    collectors: num(raw.collectors),
    wallets: num(raw.wallets),
    evm: num(raw.evm),
    sol: num(raw.sol),
    countries: num(raw.countries),
    paused: num(raw.paused),
    tickets: num(raw.tickets),
    rafflesOpen: num(raw.raffles_open),
    draws: num(raw.draws),
    stageClaims: num(raw.stage_claims),
    sales: num(raw.sales),
    gacha: num(raw.gacha),
    games,
    source: "live",
  };
}

export function analyticsFromFloor(
  range: AnalyticsRange,
  floor: { members: Member[]; ledger: LedgerRow[]; raffles: Raffle[]; feed: FeedItem[]; events: StageEvent[] },
  now = Date.now(),
): AnalyticsReport {
  const edges = bucketEdges(range, now);
  const since = edges[0]!;
  const until = edges[edges.length - 1]!;
  const buckets = edges.slice(0, -1).map((at) => ({
    at,
    label: bucketLabel(range, at),
    people: new Set<string>(),
    signups: 0,
    earned: 0,
    spent: 0,
  }));
  const slot = (at: number) => {
    if (at < since || at >= until) return -1;
    for (let i = 0; i < edges.length - 1; i++) {
      if (at >= edges[i]! && at < edges[i + 1]!) return i;
    }
    return -1;
  };
  const firstSeen = new Map<string, number>();
  for (const row of floor.ledger) {
    const prev = firstSeen.get(row.memberId);
    if (prev === undefined || row.at < prev) firstSeen.set(row.memberId, row.at);
  }
  const active = new Set<string>();
  let signups = 0;
  for (const [memberId, at] of firstSeen) {
    const index = slot(at);
    if (index < 0) continue;
    signups += 1;
    buckets[index]!.signups += 1;
    buckets[index]!.people.add(memberId);
    active.add(memberId);
  }
  let earned = 0;
  let spent = 0;
  const games = new Map<string, GameStat>();
  for (const row of floor.ledger) {
    const index = slot(row.at);
    if (index < 0) continue;
    buckets[index]!.people.add(row.memberId);
    active.add(row.memberId);
    if (row.delta > 0) {
      earned += row.delta;
      buckets[index]!.earned += row.delta;
    } else if (row.delta < 0) {
      spent += -row.delta;
      buckets[index]!.spent += -row.delta;
    }
    const name = gameName(row.reason);
    const stat = games.get(name) ?? { name, plays: 0, earned: 0, spent: 0 };
    stat.plays += 1;
    if (row.delta > 0) stat.earned += row.delta;
    else if (row.delta < 0) stat.spent += -row.delta;
    games.set(name, stat);
  }
  const countries = new Set(floor.members.map((m) => (m.country || "").trim().toLowerCase()).filter(Boolean));
  let evm = 0;
  let sol = 0;
  let wallets = 0;
  let paused = 0;
  for (const member of floor.members) {
    const hasEvm = !!member.walletEvm;
    const hasSol = !!member.walletSol;
    if (hasEvm) evm += 1;
    if (hasSol) sol += 1;
    if (hasEvm || hasSol) wallets += 1;
    if (member.bannedUntil && member.bannedUntil > now) paused += 1;
  }
  return {
    range,
    buckets: buckets.map((bucket) => ({
      at: bucket.at,
      label: bucket.label,
      active: bucket.people.size,
      signups: bucket.signups,
      earned: bucket.earned,
      spent: bucket.spent,
    })),
    active: active.size,
    signups,
    earned,
    spent,
    net: earned - spent,
    collectors: floor.members.length,
    wallets,
    evm,
    sol,
    countries: countries.size,
    paused,
    tickets: floor.raffles.reduce((n, raffle) => n + raffle.entries.length, 0),
    rafflesOpen: floor.raffles.filter((raffle) => raffle.status === "open").length,
    draws: 0,
    stageClaims: floor.events.reduce((n, event) => n + event.attendees.length, 0),
    sales: floor.feed.filter((item) => item.kind === "sale" && item.at >= since && item.at < until).length,
    gacha: floor.feed.filter((item) => item.kind === "gacha" && item.at >= since && item.at < until).length,
    games: [...games.values()].sort((a, b) => b.plays - a.plays).slice(0, 12),
    source: "preview",
  };
}
