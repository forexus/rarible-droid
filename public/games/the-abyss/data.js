// The Abyss: static game data. Crews, arenas, leagues, weapons, unarmed moves, cybernetics and roster generation.
// Everything here is original to The Abyss.

export const ROLES = ["GK", "DF", "DF", "MF", "MF", "MF", "FW", "FW"];
export const ROLE_NAME = { GK: "Keeper", DF: "Breaker", MF: "Runner", FW: "Striker" };

/** Crews the player can manage. */
export const CREWS = [
  { id: "reapers", name: "Rarible Reapers", short: "RRP", color: 0xf3ff45, accent: 0x161a10, glow: 0xf3ff45, motto: "Balanced. Built to win the long war.", bias: { spd: 0, str: 0, skl: 1, arm: 0 } },
  { id: "jackals", name: "Chrome Jackals", short: "CJX", color: 0x3ff0ff, accent: 0x0b1a22, glow: 0x6ff6ff, motto: "Fast hands, faster feet.", bias: { spd: 2, str: -1, skl: 0, arm: 0 } },
  { id: "saints", name: "Hexblood Saints", short: "HXS", color: 0xff2fa8, accent: 0x220818, glow: 0xff5cc0, motto: "Every hit is a sermon.", bias: { spd: 0, str: 2, skl: -1, arm: 0 } },
  { id: "hounds", name: "Rustline Hounds", short: "RLH", color: 0xff7a1a, accent: 0x24120a, glow: 0xff9a3c, motto: "Armoured. Patient. Unbreakable.", bias: { spd: -1, str: 0, skl: 0, arm: 2 } },
];

/** Prison arenas around the world. */
export const ARENAS = {
  abyss: { id: "abyss", city: "Block Zero", name: "THE ABYSS", neon: 0xf3ff45, neon2: 0xff2f6d, floor: 0x15181c, fog: 0x07080b, sky: ["#020306", "#0a0e14", "#1a1f0a"], weather: "steam", skyline: 0 },
  london: { id: "london", city: "London", name: "THAMES HOLD", neon: 0x5aa8ff, neon2: 0xff3b3b, floor: 0x13171c, fog: 0x0a0f16, sky: ["#03060c", "#0d1a2a", "#25374a"], weather: "rain", skyline: 1 },
  tokyo: { id: "tokyo", city: "Tokyo", name: "SHINJUKU DEEP", neon: 0xff2f8a, neon2: 0x3ff0ff, floor: 0x16101a, fog: 0x0e0612, sky: ["#06020a", "#240a2e", "#5a1040"], weather: "rain", skyline: 2 },
  la: { id: "la", city: "Los Angeles", name: "BASIN PEN", neon: 0xff8a2a, neon2: 0xa66bff, floor: 0x1a1410, fog: 0x140a06, sky: ["#0a0302", "#3a1208", "#a0441a"], weather: "smog", skyline: 3 },
  newyork: { id: "newyork", city: "New York", name: "HUDSON VAULT", neon: 0xe8eef8, neon2: 0xffc531, floor: 0x15171a, fog: 0x08090c, sky: ["#020305", "#0f141c", "#2a2f3a"], weather: "steam", skyline: 4 },
  hongkong: { id: "hongkong", city: "Hong Kong", name: "KOWLOON STACK", neon: 0xff3fd2, neon2: 0x2bffc6, floor: 0x10141a, fog: 0x060a10, sky: ["#02040a", "#0a1a2c", "#1a3a4a"], weather: "rain", skyline: 5 },
  berlin: { id: "berlin", city: "Berlin", name: "SPREE BUNKER", neon: 0x43e0ff, neon2: 0xff5a1f, floor: 0x141518, fog: 0x07080a, sky: ["#030304", "#121418", "#26201c"], weather: "snow", skyline: 6 },
};

/** Opposing crews, grouped by league. level = average stat level. */
export const OPPONENTS = {
  butchers: { id: "butchers", name: "Block C Butchers", short: "BCB", color: 0xff3b3b, accent: 0x200606, glow: 0xff5a5a, level: 3, aggression: 0.75, arena: "abyss" },
  sewer: { id: "sewer", name: "Sewer Kings", short: "SWK", color: 0x7dff4a, accent: 0x0c1a06, glow: 0x9dff70, level: 3.4, aggression: 0.5, arena: "abyss" },
  rats: { id: "rats", name: "Static Rats", short: "STR", color: 0xa26bff, accent: 0x12081e, glow: 0xb98cff, level: 3.8, aggression: 0.6, arena: "abyss" },
  jaws: { id: "jaws", name: "Gravel Jaws", short: "GVJ", color: 0xffb21f, accent: 0x1e1404, glow: 0xffc54a, level: 4.6, aggression: 0.8, arena: "la" },
  neon: { id: "neon", name: "Neon Hounds", short: "NHD", color: 0x2bffc6, accent: 0x041a14, glow: 0x5effd6, level: 4.9, aggression: 0.55, arena: "newyork" },
  iron: { id: "iron", name: "Iron Saints", short: "IRS", color: 0xc0d0ff, accent: 0x0e1220, glow: 0xd8e2ff, level: 5.2, aggression: 0.65, arena: "berlin" },
  vipers: { id: "vipers", name: "Voltage Vipers", short: "VVP", color: 0xd6ff2b, accent: 0x161e04, glow: 0xe2ff60, level: 5.5, aggression: 0.7, arena: "london" },
  ravens: { id: "ravens", name: "Thames Ravens", short: "THR", color: 0x7aa8ff, accent: 0x0a1222, glow: 0x9cc0ff, level: 6.0, aggression: 0.6, arena: "london" },
  oni: { id: "oni", name: "Shinjuku Oni", short: "SJO", color: 0xff2f6d, accent: 0x22060e, glow: 0xff5a8a, level: 6.3, aggression: 0.85, arena: "tokyo" },
  smog: { id: "smog", name: "Basin Smog Kings", short: "BSK", color: 0xff9a3c, accent: 0x221006, glow: 0xffb066, level: 6.6, aggression: 0.7, arena: "la" },
  wolves: { id: "wolves", name: "Hudson Wolves", short: "HDW", color: 0xe8e8e8, accent: 0x14161a, glow: 0xffffff, level: 6.9, aggression: 0.65, arena: "newyork" },
  dragons: { id: "dragons", name: "Kowloon Dragons", short: "KWD", color: 0xff3fd2, accent: 0x200a1c, glow: 0xff70e0, level: 7.2, aggression: 0.75, arena: "hongkong" },
  breakers: { id: "breakers", name: "Spree Breakers", short: "SPB", color: 0x43e0ff, accent: 0x06161e, glow: 0x7aeaff, level: 7.6, aggression: 0.9, arena: "berlin" },
};

export const LEAGUES = [
  { id: "local", name: "CELL BLOCK LEAGUE", tier: "LOCAL", teams: ["butchers", "sewer", "rats"], prize: 500, title: 1500, heal: 1.5, ai: 1.2 },
  { id: "national", name: "IRON CIRCUIT", tier: "NATIONAL", teams: ["jaws", "neon", "iron", "vipers"], prize: 900, title: 3000, heal: 2.5, ai: 2.2 },
  { id: "geo", name: "THE GEOSPHERE", tier: "MAJOR", teams: ["ravens", "oni", "smog", "wolves", "dragons", "breakers"], prize: 1500, title: 8000, heal: 3.5, ai: 3.3 },
];

// ---------------------------------------------------------------- weapons (15)
// kind: melee | gun | rail | bomb | mine | gas.  lethal: chance boost for a fatality when it finishes a player.
export const WEAPONS = {
  shiv: { id: "shiv", name: "Shiv", kind: "melee", dmg: 11, reach: 1.6, arc: 0.6, cd: 0.32, uses: 14, stun: 0.3, knock: 2, lethal: 0.2, w: 10, color: 0xcfd8e0 },
  pipe: { id: "pipe", name: "Lead Pipe", kind: "melee", dmg: 16, reach: 2.0, arc: 0.7, cd: 0.55, uses: 10, stun: 0.6, down: 0.9, knock: 5, lethal: 0.15, w: 10, color: 0x8a96a0 },
  baton: { id: "baton", name: "Shock Baton", kind: "melee", dmg: 12, reach: 1.9, arc: 0.6, cd: 0.6, uses: 10, stun: 1.6, knock: 3, lethal: 0.1, shock: true, w: 9, color: 0x5ad8ff },
  chain: { id: "chain", name: "Chain Whip", kind: "melee", dmg: 13, reach: 2.9, arc: 1.2, cd: 0.6, uses: 10, stun: 0.5, knock: 4, lethal: 0.12, w: 8, color: 0xb8bcc2 },
  hammer: { id: "hammer", name: "Sledgehammer", kind: "melee", dmg: 30, reach: 2.2, arc: 0.8, cd: 1.0, uses: 6, down: 1.5, knock: 9, lethal: 0.35, w: 6, color: 0x6c7480 },
  chainsaw: { id: "chainsaw", name: "Chainsaw", kind: "melee", dmg: 6, reach: 1.9, arc: 0.5, cd: 0.1, uses: 60, stun: 0.25, knock: 1, lethal: 0.6, saw: true, w: 4, color: 0xff6a1a },
  shield: { id: "shield", name: "Riot Shield", kind: "melee", dmg: 8, reach: 1.7, arc: 0.9, cd: 0.6, uses: 12, down: 1.0, knock: 8, lethal: 0, guard: 0.4, w: 7, color: 0x3a8cff },
  knuckles: { id: "knuckles", name: "Spiked Knuckles", kind: "melee", dmg: 15, reach: 1.5, arc: 0.6, cd: 0.4, uses: 16, stun: 0.5, knock: 3, lethal: 0.15, fist: 1.6, w: 9, color: 0xd0d6dc },
  pistol: { id: "pistol", name: "Pulse Pistol", kind: "gun", dmg: 14, cd: 0.32, uses: 8, speed: 46, range: 22, spread: 0.05, pellets: 1, stun: 0.3, knock: 3, lethal: 0.25, w: 8, color: 0x3ff0ff },
  scatter: { id: "scatter", name: "Scatter Gun", kind: "gun", dmg: 7, cd: 0.8, uses: 4, speed: 38, range: 13, spread: 0.24, pellets: 6, stun: 0.5, down: 0.8, knock: 7, lethal: 0.3, w: 6, color: 0xff8a2a },
  nailgun: { id: "nailgun", name: "Nail Gun", kind: "gun", dmg: 5, cd: 0.1, uses: 30, speed: 40, range: 16, spread: 0.1, pellets: 1, stun: 0.1, knock: 1, lethal: 0.15, w: 7, color: 0xffd23a },
  rail: { id: "rail", name: "Rail Lance", kind: "rail", dmg: 38, cd: 1.3, uses: 2, range: 32, stun: 0.8, down: 1.4, knock: 10, lethal: 0.5, w: 3, color: 0xa66bff },
  frag: { id: "frag", name: "Frag Bomb", kind: "bomb", dmg: 48, radius: 4.4, cd: 0.8, uses: 2, fuse: 1.3, down: 1.8, knock: 14, lethal: 0.45, w: 5, color: 0xff4a2a },
  emp: { id: "emp", name: "EMP Mine", kind: "mine", dmg: 18, radius: 2.8, cd: 0.6, uses: 2, stun: 3, knock: 3, lethal: 0.05, w: 5, color: 0x6ff6ff },
  gas: { id: "gas", name: "Toxic Canister", kind: "gas", dmg: 7, radius: 3.6, cd: 0.8, uses: 2, fuse: 0.9, life: 6, lethal: 0.1, w: 5, color: 0x8dff3a },
};
export const WEAPON_IDS = Object.keys(WEAPONS);

// ---------------------------------------------------------------- unarmed moves (20)
// dur: total time, hit: impact time, reach: metres, lunge: forward burst speed. down/stun in seconds.
export const MOVES = {
  jab: { name: "Jab", dmg: 5, stun: 0.25, knock: 2, dur: 0.28, hit: 0.11, reach: 1.5 },
  cross: { name: "Cross", dmg: 7, stun: 0.35, knock: 3, dur: 0.32, hit: 0.13, reach: 1.55 },
  uppercut: { name: "Uppercut", dmg: 11, down: 1.0, knock: 4, lift: 6, dur: 0.45, hit: 0.2, reach: 1.5 },
  haymaker: { name: "Haymaker", dmg: 16, down: 1.3, knock: 7, dur: 0.6, hit: 0.32, reach: 1.6, lethal: 0.05 },
  tackle: { name: "Tackle", dmg: 9, down: 1.2, knock: 5, dur: 0.75, hit: 0.22, reach: 1.4, lunge: 9.5, strip: 1 },
  slide: { name: "Slide Tackle", dmg: 8, down: 1.1, knock: 3, dur: 0.8, hit: 0.18, reach: 1.35, lunge: 11.5, low: true, strip: 1 },
  charge: { name: "Body Check", dmg: 11, down: 1.1, knock: 10, dur: 0.5, hit: 0.14, reach: 1.5, lunge: 8, strip: 0.8 },
  headbutt: { name: "Headbutt", dmg: 12, stun: 1.0, knock: 3, dur: 0.42, hit: 0.2, reach: 1.3, self: 2 },
  crotch: { name: "Crotch Kick", dmg: 8, stun: 2.0, knock: 1, dur: 0.4, hit: 0.17, reach: 1.4 },
  knee: { name: "Knee Strike", dmg: 10, stun: 0.7, knock: 2, dur: 0.38, hit: 0.16, reach: 1.3 },
  elbowdrop: { name: "Elbow Drop", dmg: 16, onDown: true, dur: 0.75, hit: 0.48, reach: 1.7, lethal: 0.08 },
  stomp: { name: "Stomp", dmg: 10, onDown: true, dur: 0.4, hit: 0.2, reach: 1.4, lethal: 0.06 },
  dropkick: { name: "Dropkick", dmg: 13, down: 1.2, knock: 9, air: true, dur: 0.6, hit: 0.16, reach: 1.9, lunge: 6 },
  flyknee: { name: "Flying Knee", dmg: 15, down: 1.0, knock: 6, air: true, dur: 0.5, hit: 0.15, reach: 1.7, lunge: 5 },
  clothesline: { name: "Clothesline", dmg: 13, down: 1.4, knock: 2, dur: 0.5, hit: 0.18, reach: 1.8, lunge: 4, strip: 1 },
  suplex: { name: "Suplex", dmg: 20, down: 1.6, grab: true, dur: 1.0, hit: 0.72, reach: 1.35, lethal: 0.1, strip: 1 },
  piledriver: { name: "Pile-driver", dmg: 28, down: 2.0, grab: true, dur: 1.3, hit: 1.0, reach: 1.35, lethal: 0.3, strip: 1 },
  backfist: { name: "Spinning Backfist", dmg: 12, stun: 0.6, knock: 5, dur: 0.55, hit: 0.3, reach: 1.75 },
  shove: { name: "Shove", dmg: 3, stun: 0.4, knock: 10, dur: 0.3, hit: 0.12, reach: 1.6, strip: 0.35 },
  cageslam: { name: "Cage Slam", dmg: 24, down: 1.6, grab: true, wall: true, dur: 1.0, hit: 0.6, reach: 1.35, lethal: 0.15, strip: 1 },
};
export const MOVE_IDS = Object.keys(MOVES);

// ---------------------------------------------------------------- cybernetics and armory
export const CYBER = {
  plating: { id: "plating", name: "Titan Plating", copy: "+2 ARMOUR. Bolted-on chest and shoulder plates.", stat: "arm", add: 2, cost: 900 },
  legs: { id: "legs", name: "Hydraulic Legs", copy: "+2 SPEED. Piston calves, longer sprint.", stat: "spd", add: 2, cost: 900 },
  neural: { id: "neural", name: "Neural Aim", copy: "+2 SKILL. Targeting implant for shots and passes.", stat: "skl", add: 2, cost: 900 },
  pistons: { id: "pistons", name: "Piston Arms", copy: "+2 POWER. Every hit lands harder.", stat: "str", add: 2, cost: 900 },
  inhibitor: { id: "inhibitor", name: "Pain Inhibitor", copy: "No vomiting. Injuries slow you half as much.", cost: 700 },
  reactor: { id: "reactor", name: "Heart Reactor", copy: "+25 max health. Harder to kill.", hp: 25, cost: 1200 },
};
export const ARMORY = {
  crate: { id: "crate", name: "Weapon Crate", copy: "Your two strikers start the next match armed.", cost: 400 },
  stims: { id: "stims", name: "Stim Pack", copy: "Every starter heals 30 at each quarter break of the next match.", cost: 350 },
  bribe: { id: "bribe", name: "Bribe the Block", copy: "The inmates aim their junk at the other team next match.", cost: 300 },
};

// ---------------------------------------------------------------- names and rosters
const FIRST = ["Vance", "Okoro", "Mika", "Dmitri", "Jax", "Rosa", "Kenji", "Tariq", "Bram", "Nadia", "Silas", "Ivo", "Lio", "Zora", "Hector", "Yusuf", "Kai", "Marek", "Teo", "Juno", "Rafa", "Odin", "Cass", "Imre", "Desh", "Wren", "Ola", "Pax", "Sol", "Nico", "Brix", "Ezra", "Mags", "Duke", "Fen", "Gus", "Hana", "Ines", "Koa", "Lev"];
const LAST = ["Kade", "Mbeki", "Sato", "Volkov", "Reyes", "Hart", "Nakamura", "Haddad", "Stroud", "Kowal", "Okafor", "Lund", "Ferro", "Quinn", "Abara", "Ruiz", "Tanaka", "Drago", "Moss", "Varga", "Kruger", "Osei", "Pike", "Rook", "Salas", "Thorne", "Ueda", "Vex", "Wilde", "Yilmaz", "Zane", "Bishop", "Cruz", "Dunn", "Esposito", "Falk"];
const NICK = ["Brick", "Ghost", "Socket", "Razor", "Mute", "Tank", "Spark", "Hex", "Rivet", "Lockjaw", "Static", "Gravel", "Shank", "Crowbar", "Fuse", "Moth", "Breaker", "Cinder", "Viper", "Patch", "Hammer", "Nails", "Zero", "Glitch", "Rust", "Chrome", "Saint", "Grim", "Dozer", "Wire", "Buzz", "Knuckles", "Mamba", "Blitz", "Echo", "Halo"];
export const HELMS = ["cage", "visor", "mohawk", "gasmask", "skull", "hood", "bald", "dreads"];

export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clampStat = (v) => Math.max(1, Math.min(10, Math.round(v)));
const ROLE_BIAS = { GK: { spd: -1, str: 0, skl: 2, arm: 2 }, DF: { spd: -1, str: 2, skl: -1, arm: 1 }, MF: { spd: 1, str: 0, skl: 1, arm: -1 }, FW: { spd: 2, str: 0, skl: 1, arm: -2 } };

/** One inmate player. */
export function makePlayer(r, level, role, bias = {}, used = new Set()) {
  let num;
  do num = 10 + Math.floor(r() * 89);
  while (used.has(num));
  used.add(num);
  const rb = ROLE_BIAS[role];
  const st = {};
  for (const k of ["spd", "str", "skl", "arm"]) st[k] = clampStat(level + (rb[k] || 0) + (bias[k] || 0) * 0.5 + (r() - 0.5) * 3);
  return {
    id: Math.floor(r() * 1e9).toString(36),
    name: FIRST[Math.floor(r() * FIRST.length)] + " " + LAST[Math.floor(r() * LAST.length)],
    nick: NICK[Math.floor(r() * NICK.length)],
    num,
    role,
    stats: st,
    hp: 100,
    maxHp: 100,
    status: "fit",
    cyb: [],
    look: { build: role === "DF" ? 2 : role === "FW" ? 0 : Math.floor(r() * 3), helm: HELMS[Math.floor(r() * HELMS.length)], skin: Math.floor(r() * 6), eye: r() < 0.35, scar: r() < 0.4 },
    games: 0,
    goals: 0,
    kos: 0,
    kills: 0,
  };
}

/** 12 players: 8 starters (GK, 2 DF, 3 MF, 2 FW) + 4 bench (DF, MF, MF, FW). */
export function makeRoster(seed, level, bias = {}) {
  const r = rng(seed);
  const used = new Set();
  const roles = [...ROLES, "DF", "MF", "MF", "FW"];
  return roles.map((role) => makePlayer(r, level, role, bias, used));
}

export function rating(p) {
  const s = effStats(p);
  return Math.round(((s.spd + s.str + s.skl + s.arm) / 4) * 10);
}
/** Stats including cybernetics (capped at 12). */
export function effStats(p) {
  const s = { ...p.stats };
  for (const c of p.cyb || []) {
    const u = CYBER[c];
    if (u?.stat) s[u.stat] = Math.min(12, s[u.stat] + u.add);
  }
  return s;
}
export function maxHp(p) {
  return 100 + ((p.cyb || []).includes("reactor") ? 25 : 0);
}

export function teamDef(id) {
  return CREWS.find((c) => c.id === id) || OPPONENTS[id];
}
