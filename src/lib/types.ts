export type Suit = 0 | 1 | 2 | 3;
export type Card = { r: number; s: Suit };

export type RoleGroup = "gacha" | "trader" | "partner" | "verified" | "gaming";

export type NftChain = "ethereum" | "base" | "polygon" | "robinhood" | "solana";

export type RoleRule =
  | { type: "manual" }
  | { type: "game_played"; game: string; min: number }
  | { type: "allowlist"; addresses: string[] }
  | { type: "min_points"; min: number }
  | { type: "nft"; chain: NftChain; collection: string; min: number; points: number }
  | { type: "gacha"; min: number; points: number; days?: number }
  | { type: "og_verified"; points: number };

export type RoleDef = {
  id: string;
  group: RoleGroup;
  name: string;
  blurb: string;
  badge: boolean;
  discordRoleId: string;
  rule: RoleRule;
};

export type Member = {
  id: string;
  discordId: string;
  name: string;
  country: string | null;
  /** Primary address shown on older screens. Mirrors the EVM address when both are set. */
  wallet: string | null;
  walletEvm: string | null;
  walletSol: string | null;
  chain: "evm" | "solana" | null;
  walletPreview: boolean;
  xHandle: string | null;
  points: number;
  weekly: number;
  seedWeekly: number;
  roles: Record<string, boolean>;
  bannedUntil: number | null;
  isAdmin: boolean;
  avatarUrl: string | null;
};

export type LedgerRow = {
  id: string;
  at: number;
  memberId: string;
  delta: number;
  reason: string;
};

export type RaffleEntry = {
  memberId: string;
  ticket: number;
  discordId?: string;
  name?: string;
  walletEvm?: string | null;
  walletSol?: string | null;
  disqualified?: boolean;
};

export type RaffleDraw = {
  winningTicket: number;
  winnerId: string | null;
  winnerName?: string;
  winnerDiscordId?: string;
  winnerEvm?: string | null;
  winnerSol?: string | null;
  shuffleHash: string;
  /** The raffle's seed, revealed after the draw (sha256 of it is the raffle's commitment). */
  seed?: string;
  index: number;
  orderLength: number;
  sample: number[];
  at: number;
};

export type Raffle = {
  id: string;
  title: string;
  prize: string;
  detail: string;
  image: string;
  link: string;
  /** Empty string means any linked collector can enter. Kept for older raffles. */
  roleId: string;
  /** Every listed role is required. Empty means anyone linked can enter. */
  roleIds: string[];
  /** Most tickets one person can buy on this raffle. */
  maxTickets: number;
  endsAt: number;
  status: "open" | "drawn";
  entries: RaffleEntry[];
  nextTicket: number;
  /** sha256 of the draw seed, published while tickets are on sale. */
  commitment?: string;
  draw?: RaffleDraw;
};

export type FeedKind = "sale" | "gacha";

export type FeedItem = {
  id: string;
  kind: FeedKind;
  title: string;
  subtitle: string;
  meta: string;
  at: number;
};

export type StageEvent = {
  id: string;
  name: string;
  points: number;
  active: boolean;
  attendees: string[];
  url: string;
  guildId: string;
  eventId: string;
};

export type Channels = {
  verify: string;
  gacha: string;
  sales: string;
  leaderboard: string;
  raffles: string;
  stage: string;
};

export type MoveKind = "earn" | "spend" | "refund" | "admin";
