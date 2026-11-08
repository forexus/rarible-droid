// 500 named levels, XP curve, and the saved player profile.

const TIERS = [
  "Fresh Mint", "Paper Hands", "Floor Sweeper", "Gas Saver", "Wallet Rookie", "Drop Hunter", "Pixel Scout", "Block Runner",
  "Chain Walker", "Bid Sniper", "Lazy Minter", "Rug Dodger", "Trait Seeker", "Diamond Grip", "Royalty Raider", "Airdrop Ace",
  "Smart Contract", "Floor Breaker", "Gas War Vet", "Rare Finder", "Collection Captain", "Whale Spotter", "Burn Master",
  "Genesis Holder", "Metadata Mage", "Volt Striker", "Mythic Tracker", "Rarible Ranger", "Orderbook Outlaw", "Market Maker",
  "Liquidity Lord", "Protocol Paladin", "Ledger Legend", "Hash Hunter", "Zero-Knowledge", "Layer Two Titan", "Bridge Breaker",
  "Validator", "Consensus King", "Blue-Chip Baron", "Grail Keeper", "Floor Lord", "Golden Droid", "Volcano Walker",
  "Keycard Commander", "Colossus Slayer", "Storm Survivor", "Island Sovereign", "Rarible Immortal", "Rarible Legend",
];
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export const MAX_LEVEL = 500;

export function levelName(level: number) {
  const l = Math.max(1, Math.min(MAX_LEVEL, level));
  if (l === MAX_LEVEL) return "Rarible Legend - Max";
  const t = Math.floor((l - 1) / 10);
  return `${TIERS[t]} ${NUMERALS[(l - 1) % 10]}`;
}

export const LEVEL_NAMES: string[] = Array.from({ length: MAX_LEVEL }, (_, i) => levelName(i + 1));

/** XP needed to go from `level` to `level + 1` */
export function xpToNext(level: number) {
  return Math.round(500 + level * 85 + Math.pow(level, 1.55) * 3);
}

export function levelFromXp(totalXp: number) {
  let lvl = 1;
  let xp = totalXp;
  while (lvl < MAX_LEVEL && xp >= xpToNext(lvl)) {
    xp -= xpToNext(lvl);
    lvl++;
  }
  return { level: lvl, into: xp, need: lvl >= MAX_LEVEL ? 0 : xpToNext(lvl) };
}

export const XP = {
  kill: 150,
  botKill: 90,
  bossKill: 1500,
  damage: 0.5,
  chest: 25,
  survivePerMin: 40,
  placementTop10: 300,
  win: 2500,
  keycardUse: 200,
} as const;

export type Profile = {
  xp: number;
  matches: number;
  wins: number;
  kills: number;
  bossKills: number;
  damage: number;
  bestPlace: number;
  name: string;
};

const KEY = "rarible-royale-profile";

export function loadProfile(): Profile {
  const base: Profile = { xp: 0, matches: 0, wins: 0, kills: 0, bossKills: 0, damage: 0, bestPlace: 0, name: "" };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...base, ...JSON.parse(raw) };
  } catch {
    /* private mode */
  }
  return base;
}

export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}
