// Weapon arsenal, rarity tiers, randomised stat rolls and perks. Deterministic: same seed -> same item.

export type WeaponClass = "pistol" | "smg" | "ar" | "shotgun" | "dmr" | "sniper" | "lmg" | "launcher";
export type AmmoType = "light" | "medium" | "heavy" | "shells" | "rockets";
export type Rarity = 0 | 1 | 2 | 3 | 4 | 5;

export const RARITY = [
  { name: "Common", color: "#b8bcc4", mult: 1.0, perks: 0 },
  { name: "Uncommon", color: "#5fd35a", mult: 1.07, perks: 0 },
  { name: "Rare", color: "#3fa4ff", mult: 1.15, perks: 1 },
  { name: "Epic", color: "#c06bff", mult: 1.24, perks: 1 },
  { name: "Legendary", color: "#ffb21e", mult: 1.34, perks: 2 },
  { name: "Mythic", color: "#fbf000", mult: 1.46, perks: 3 },
] as const;

export type WeaponDef = {
  id: string;
  name: string;
  cls: WeaponClass;
  ammo: AmmoType;
  damage: number;      // per pellet
  pellets: number;
  rpm: number;         // rounds per minute
  mag: number;
  reload: number;      // seconds
  spread: number;      // hip spread (degrees)
  adsSpread: number;   // ADS spread
  range: number;       // effective range metres (falloff starts)
  head: number;        // headshot multiplier
  zoom: number;        // ADS fov multiplier
  auto: boolean;
  burst?: number;
  projectile?: { speed: number; radius: number; gravity: number; homing?: boolean };
  recoil: number;
  minRarity?: Rarity;
};

export const WEAPONS: WeaponDef[] = [
  // pistols
  { id: "p9", name: "P9 Sidearm", cls: "pistol", ammo: "light", damage: 24, pellets: 1, rpm: 400, mag: 16, reload: 1.3, spread: 2.2, adsSpread: 0.8, range: 45, head: 2, zoom: 0.85, auto: false, recoil: 0.6 },
  { id: "handcannon", name: "Hand Cannon", cls: "pistol", ammo: "heavy", damage: 62, pellets: 1, rpm: 140, mag: 7, reload: 1.8, spread: 2.6, adsSpread: 0.6, range: 60, head: 2, zoom: 0.8, auto: false, recoil: 2.2, minRarity: 2 },
  { id: "machinepistol", name: "Buzz Machine Pistol", cls: "pistol", ammo: "light", damage: 16, pellets: 1, rpm: 900, mag: 24, reload: 1.5, spread: 3.2, adsSpread: 1.8, range: 30, head: 1.75, zoom: 0.9, auto: true, recoil: 0.5 },
  // smgs
  { id: "viper", name: "Viper SMG", cls: "smg", ammo: "light", damage: 19, pellets: 1, rpm: 780, mag: 30, reload: 1.9, spread: 2.6, adsSpread: 1.3, range: 40, head: 1.75, zoom: 0.85, auto: true, recoil: 0.55 },
  { id: "ripper", name: "Ripper SMG", cls: "smg", ammo: "light", damage: 15, pellets: 1, rpm: 1050, mag: 40, reload: 2.1, spread: 3.0, adsSpread: 1.6, range: 32, head: 1.75, zoom: 0.85, auto: true, recoil: 0.45 },
  { id: "pdw", name: "Pixel PDW", cls: "smg", ammo: "light", damage: 22, pellets: 1, rpm: 660, mag: 35, reload: 2.0, spread: 2.2, adsSpread: 1.0, range: 48, head: 1.8, zoom: 0.8, auto: true, recoil: 0.6, minRarity: 1 },
  // assault rifles
  { id: "ranger", name: "Ranger AR", cls: "ar", ammo: "medium", damage: 31, pellets: 1, rpm: 560, mag: 30, reload: 2.2, spread: 2.0, adsSpread: 0.35, range: 90, head: 1.8, zoom: 0.7, auto: true, recoil: 0.8 },
  { id: "havoc", name: "Havoc AR", cls: "ar", ammo: "medium", damage: 36, pellets: 1, rpm: 480, mag: 30, reload: 2.4, spread: 2.4, adsSpread: 0.5, range: 85, head: 1.8, zoom: 0.7, auto: true, recoil: 1.1 },
  { id: "burst", name: "Tri-Burst AR", cls: "ar", ammo: "medium", damage: 30, pellets: 1, rpm: 720, mag: 27, reload: 2.3, spread: 2.1, adsSpread: 0.3, range: 95, head: 1.9, zoom: 0.65, auto: false, burst: 3, recoil: 0.9 },
  { id: "scar", name: "Mint Heavy AR", cls: "ar", ammo: "medium", damage: 42, pellets: 1, rpm: 400, mag: 25, reload: 2.6, spread: 2.3, adsSpread: 0.4, range: 100, head: 1.8, zoom: 0.65, auto: true, recoil: 1.3, minRarity: 3 },
  // shotguns
  { id: "pump", name: "Pump Shotgun", cls: "shotgun", ammo: "shells", damage: 11, pellets: 10, rpm: 60, mag: 5, reload: 4.2, spread: 6.5, adsSpread: 5.5, range: 14, head: 1.6, zoom: 0.9, auto: false, recoil: 3 },
  { id: "tactical", name: "Tactical Shotgun", cls: "shotgun", ammo: "shells", damage: 8, pellets: 10, rpm: 110, mag: 8, reload: 5, spread: 6, adsSpread: 5, range: 12, head: 1.6, zoom: 0.9, auto: false, recoil: 2.2 },
  { id: "double", name: "Double Barrel", cls: "shotgun", ammo: "shells", damage: 13, pellets: 12, rpm: 240, mag: 2, reload: 2.6, spread: 7.5, adsSpread: 6.5, range: 10, head: 1.5, zoom: 0.9, auto: false, recoil: 3.5, minRarity: 2 },
  { id: "drum", name: "Drum Shotgun", cls: "shotgun", ammo: "shells", damage: 7, pellets: 9, rpm: 260, mag: 10, reload: 3.6, spread: 6.8, adsSpread: 6, range: 11, head: 1.5, zoom: 0.9, auto: true, recoil: 1.6, minRarity: 1 },
  // marksman
  { id: "scout", name: "Scout DMR", cls: "dmr", ammo: "medium", damage: 52, pellets: 1, rpm: 220, mag: 12, reload: 2.4, spread: 2.4, adsSpread: 0.12, range: 180, head: 2, zoom: 0.42, auto: false, recoil: 1.6 },
  { id: "hunting", name: "Hunting Rifle", cls: "dmr", ammo: "heavy", damage: 78, pellets: 1, rpm: 75, mag: 1, reload: 1.5, spread: 3, adsSpread: 0.05, range: 220, head: 2.2, zoom: 0.45, auto: false, recoil: 2.4 },
  // snipers
  { id: "bolt", name: "Bolt Sniper", cls: "sniper", ammo: "heavy", damage: 105, pellets: 1, rpm: 40, mag: 5, reload: 3, spread: 5, adsSpread: 0.0, range: 600, head: 2.5, zoom: 0.22, auto: false, recoil: 3, projectile: { speed: 650, radius: 0, gravity: 4 } },
  { id: "heavy50", name: "Heavy .50 Sniper", cls: "sniper", ammo: "heavy", damage: 140, pellets: 1, rpm: 30, mag: 4, reload: 3.5, spread: 6, adsSpread: 0.0, range: 700, head: 2.5, zoom: 0.18, auto: false, recoil: 4, projectile: { speed: 520, radius: 0, gravity: 6 }, minRarity: 3 },
  // LMGs
  { id: "brawler", name: "Brawler LMG", cls: "lmg", ammo: "medium", damage: 27, pellets: 1, rpm: 700, mag: 100, reload: 4.4, spread: 3.2, adsSpread: 1.4, range: 80, head: 1.6, zoom: 0.75, auto: true, recoil: 0.9 },
  { id: "saw", name: "SAW-9 LMG", cls: "lmg", ammo: "medium", damage: 30, pellets: 1, rpm: 620, mag: 80, reload: 4.0, spread: 2.9, adsSpread: 1.1, range: 85, head: 1.6, zoom: 0.72, auto: true, recoil: 1.0, minRarity: 1 },
  { id: "minigun", name: "Minigun", cls: "lmg", ammo: "light", damage: 19, pellets: 1, rpm: 1400, mag: 300, reload: 5.5, spread: 4, adsSpread: 3, range: 60, head: 1.5, zoom: 0.9, auto: true, recoil: 0.35, minRarity: 3 },
  // explosives
  { id: "rocket", name: "Rocket Launcher", cls: "launcher", ammo: "rockets", damage: 110, pellets: 1, rpm: 50, mag: 1, reload: 2.8, spread: 1, adsSpread: 0.2, range: 300, head: 1, zoom: 0.8, auto: false, recoil: 3, projectile: { speed: 80, radius: 6, gravity: 0 }, minRarity: 2 },
  { id: "grenadel", name: "Grenade Launcher", cls: "launcher", ammo: "rockets", damage: 90, pellets: 1, rpm: 110, mag: 6, reload: 3.4, spread: 1.5, adsSpread: 0.6, range: 120, head: 1, zoom: 0.85, auto: false, recoil: 2, projectile: { speed: 55, radius: 5, gravity: 18 }, minRarity: 1 },
  { id: "homing", name: "Homing Launcher", cls: "launcher", ammo: "rockets", damage: 120, pellets: 1, rpm: 40, mag: 1, reload: 3.2, spread: 1, adsSpread: 0.2, range: 400, head: 1, zoom: 0.7, auto: false, recoil: 3, projectile: { speed: 55, radius: 6, gravity: 0, homing: true }, minRarity: 4 },
  { id: "crossbow", name: "Explosive Crossbow", cls: "launcher", ammo: "rockets", damage: 85, pellets: 1, rpm: 80, mag: 3, reload: 2.4, spread: 1, adsSpread: 0.15, range: 200, head: 1.5, zoom: 0.6, auto: false, recoil: 1.5, projectile: { speed: 140, radius: 4, gravity: 10 }, minRarity: 2 },
];

export const PERKS = [
  { id: "extmag", name: "Extended Mag", desc: "+35% magazine" },
  { id: "quickdraw", name: "Quick Reload", desc: "-30% reload time" },
  { id: "headhunter", name: "Headhunter", desc: "+25% headshot damage" },
  { id: "vampiric", name: "Vampiric", desc: "Heals 10% of damage dealt" },
  { id: "steady", name: "Steady Hands", desc: "-35% spread" },
  { id: "rapid", name: "Hair Trigger", desc: "+15% fire rate" },
  { id: "longshot", name: "Longshot", desc: "+50% effective range" },
  { id: "shredder", name: "Shield Shredder", desc: "+30% damage to shields" },
  { id: "incendiary", name: "Incendiary", desc: "Burns targets for 5 dps" },
] as const;
export type PerkId = (typeof PERKS)[number]["id"];

export type WeaponItem = {
  def: string;
  rarity: Rarity;
  damage: number;
  rpm: number;
  mag: number;
  reload: number;
  spread: number;
  adsSpread: number;
  range: number;
  head: number;
  perks: PerkId[];
  /** 0-100 power score shown in the UI */
  score: number;
  ammoIn: number;
};

export function def(id: string) {
  return WEAPON_MAP.get(id) ?? WEAPONS[0];
}
export const WEAPON_MAP = new Map(WEAPONS.map((w) => [w.id, w]));

/** mulberry32 seeded RNG */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashSeed(...n: number[]) {
  let h = 2166136261;
  for (const v of n) {
    h ^= v | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/** rarity weights by spot tier 0..4 (tier 4 = hard-to-reach legendary spots) */
const RARITY_WEIGHTS: number[][] = [
  [60, 28, 10, 2, 0.4, 0],
  [40, 34, 18, 6, 2, 0],
  [22, 32, 28, 13, 5, 0],
  [8, 22, 34, 24, 12, 0],
  [0, 5, 22, 38, 35, 0],
];

export function rollRarity(r: () => number, tier: number, bonus = 0): Rarity {
  const w = RARITY_WEIGHTS[Math.max(0, Math.min(4, tier))];
  const tot = w.reduce((a, b) => a + b, 0);
  let x = r() * tot;
  let i = 0;
  for (; i < w.length; i++) {
    x -= w[i];
    if (x <= 0) break;
  }
  return Math.min(5, i + bonus) as Rarity;
}

export function makeWeapon(id: string, rarity: Rarity, r: () => number): WeaponItem {
  const d = def(id);
  const R = RARITY[rarity];
  // each stat rolls +-8% around the rarity-scaled base, so two Epics are never identical
  const roll = (spreadPct = 0.08) => 1 + (r() * 2 - 1) * spreadPct;
  const perks: PerkId[] = [];
  const pool = [...PERKS.map((p) => p.id)].filter((p) => !(d.cls === "launcher" && (p === "headhunter" || p === "vampiric")));
  for (let i = 0; i < R.perks; i++) {
    const p = pool.splice(Math.floor(r() * pool.length), 1)[0];
    if (p) perks.push(p);
  }
  const has = (p: PerkId) => perks.includes(p);
  const w: WeaponItem = {
    def: id,
    rarity,
    damage: Math.round(d.damage * R.mult * roll()),
    rpm: Math.round(d.rpm * (1 + (R.mult - 1) * 0.4) * roll(0.05) * (has("rapid") ? 1.15 : 1)),
    mag: Math.max(1, Math.round(d.mag * (has("extmag") ? 1.35 : 1) * (d.mag > 3 ? roll(0.06) : 1))),
    reload: +(d.reload * (1 - (R.mult - 1) * 0.5) * roll(0.06) * (has("quickdraw") ? 0.7 : 1)).toFixed(2),
    spread: +(d.spread * (2 - R.mult) * roll() * (has("steady") ? 0.65 : 1)).toFixed(2),
    adsSpread: +(d.adsSpread * (2 - R.mult) * roll() * (has("steady") ? 0.65 : 1)).toFixed(3),
    range: Math.round(d.range * roll(0.1) * (has("longshot") ? 1.5 : 1)),
    head: +(d.head * (has("headhunter") ? 1.25 : 1)).toFixed(2),
    perks,
    score: 0,
    ammoIn: 0,
  };
  w.ammoIn = w.mag;
  const dps = (w.damage * d.pellets * w.rpm) / 60;
  w.score = Math.round(Math.min(100, (dps / 9 + w.range / 12 + (5 - w.spread) * 2) * (0.6 + rarity * 0.12)));
  return w;
}

export function randomWeapon(r: () => number, tier: number, bonus = 0): WeaponItem {
  const rarity = rollRarity(r, tier, bonus);
  const options = WEAPONS.filter((w) => (w.minRarity ?? 0) <= rarity);
  // keep snipers / launchers rarer
  const weighted: WeaponDef[] = [];
  for (const o of options) {
    const k = o.cls === "launcher" || o.cls === "sniper" ? 1 : o.cls === "pistol" ? 3 : 4;
    for (let i = 0; i < k; i++) weighted.push(o);
  }
  const d = weighted[Math.floor(r() * weighted.length)];
  return makeWeapon(d.id, rarity, r);
}

export const AMMO_PICKUP: Record<AmmoType, number> = { light: 60, medium: 45, heavy: 8, shells: 12, rockets: 3 };
export const AMMO_MAX: Record<AmmoType, number> = { light: 600, medium: 500, heavy: 60, shells: 80, rockets: 18 };
export const AMMO_COLOR: Record<AmmoType, string> = { light: "#ffe27a", medium: "#7ad0ff", heavy: "#ff8a5c", shells: "#ff5c7a", rockets: "#b4ff5c" };

export type Consumable = "bandage" | "medkit" | "shieldsmall" | "shieldbig" | "grenade" | "keycard";
export const CONSUMABLES: Record<Consumable, { name: string; time: number; max: number; color: string; rarity: Rarity }> = {
  bandage: { name: "Bandages", time: 2.5, max: 10, color: "#e8e8e8", rarity: 0 },
  medkit: { name: "Med Kit", time: 7, max: 3, color: "#ff5c5c", rarity: 1 },
  shieldsmall: { name: "Mini Shield", time: 1.5, max: 6, color: "#5cc8ff", rarity: 1 },
  shieldbig: { name: "Shield Potion", time: 4, max: 3, color: "#3f7bff", rarity: 2 },
  grenade: { name: "Grenade", time: 0, max: 6, color: "#8ac34a", rarity: 1 },
  keycard: { name: "Rarible Keycard", time: 0, max: 3, color: "#fbf000", rarity: 5 },
};

export function weaponLabel(w: WeaponItem) {
  return `${RARITY[w.rarity].name} ${def(w.def).name}`;
}
