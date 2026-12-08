// The Abyss career: manage a crew through Local, National and GeoSphere leagues. Pure logic, saved as JSON.
import { CREWS, OPPONENTS, LEAGUES, CYBER, ARMORY, makeRoster, makePlayer, rng, effStats, maxHp, rating } from "./data.js";

export const SAVE_KEY = "abyss-career-v1";
const STATS = ["spd", "str", "skl", "arm"];

const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export function newCareer(crewId, seed = (Math.random() * 1e9) | 0) {
  const crew = CREWS.find((c) => c.id === crewId) || CREWS[0];
  const c = {
    v: 1,
    crew: crew.id,
    seed,
    credits: 1200,
    leagueIx: 0,
    roster: makeRoster(seed, 4.2, crew.bias),
    armory: { crate: 0, stims: 0, bribe: 0 },
    titles: [],
    champion: false,
    matches: 0,
    record: { w: 0, l: 0 },
    market: [],
    news: [],
  };
  c.season = newSeason(c, 0);
  refreshMarket(c);
  return c;
}

export function newSeason(c, ix) {
  const L = LEAGUES[ix];
  const r = rng(c.seed + ix * 101 + (c.titles.length + c.matches) * 7);
  const fixtures = [...L.teams];
  for (let i = fixtures.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [fixtures[i], fixtures[j]] = [fixtures[j], fixtures[i]];
  }
  const table = { me: { w: 0, l: 0, pf: 0, pa: 0 } };
  for (const id of L.teams) table[id] = { w: 0, l: 0, pf: 0, pa: 0 };
  return { league: ix, round: 0, fixtures, table, results: [], over: false };
}

export const league = (c) => LEAGUES[c.season.league];
export const crewOf = (c) => CREWS.find((x) => x.id === c.crew) || CREWS[0];
export function nextOpponent(c) {
  return c.season.over ? null : c.season.fixtures[c.season.round];
}
export function opponentRoster(c, id) {
  const o = OPPONENTS[id];
  return makeRoster(hash(id + ":" + c.seed + ":" + c.matches), o.level);
}

/** The lineup the match engine uses: starters (first 8 alive), then bench. */
export function lineup(c) {
  // never send fewer than eight out: draft rookies into dead slots if needed
  while (c.roster.filter((p) => p.status !== "dead").length < 8) {
    const ix = c.roster.findIndex((p) => p.status === "dead");
    if (ix < 0 || !draft(c, ix)) break;
  }
  autoLineup(c);
  return c.roster.filter((p) => p.status !== "dead");
}
/** Keep the dead out of the starting eight. */
export function autoLineup(c) {
  const R = c.roster;
  for (let i = 0; i < Math.min(8, R.length); i++) {
    if (R[i].status !== "dead") continue;
    const j = R.findIndex((p, k) => k >= 8 && p.status !== "dead");
    if (j > 0) [R[i], R[j]] = [R[j], R[i]];
  }
}

export function perks(c) {
  const p = {};
  for (const k of Object.keys(ARMORY)) if (c.armory[k] > 0) p[k] = true;
  return p;
}
function usePerks(c) {
  for (const k of Object.keys(ARMORY)) if (c.armory[k] > 0) c.armory[k]--;
}

/** Fold a finished match into the career. Returns a report for the result screen. */
export function applyResult(c, summary, oppId) {
  const L = league(c);
  const won = summary.winner === 0;
  const rep = { won, oppId, goals: summary.goals, prize: 0, lines: [], deaths: [], injuries: [], seasonEnd: null };
  usePerks(c);
  // player condition carries over
  let pts = 0;
  let kos = 0;
  let kills = 0;
  for (const mp of summary.players) {
    if (mp.team !== 0) continue;
    const rec = c.roster.find((r) => r.id === mp.rec.id);
    if (!rec) continue;
    rec.games++;
    rec.goals += mp.stats.goals;
    rec.kos += mp.stats.kos;
    rec.kills += mp.stats.kills;
    pts += mp.stats.goals;
    kos += mp.stats.kos;
    kills += mp.stats.kills;
    if (mp.state === "dead") {
      rec.status = "dead";
      rec.hp = 0;
      rep.deaths.push(rec);
    } else {
      rec.hp = Math.max(mp.state === "ko" ? 10 : 1, Math.round(mp.hp));
      rec.status = rec.hp < maxHp(rec) * 0.8 ? "injured" : "fit";
      if (rec.status === "injured") rep.injuries.push(rec);
    }
  }
  // bench players rest and recover a little
  for (const r of c.roster) if (r.status !== "dead") {
    r.hp = Math.min(maxHp(r), r.hp + 15);
    if (r.hp >= maxHp(r) * 0.8) r.status = "fit";
  }
  const base = won ? L.prize : Math.round(L.prize * 0.3);
  rep.lines.push([won ? "Match win" : "Appearance fee", base]);
  rep.lines.push([`Points scored × ${pts}`, pts * 15]);
  rep.lines.push([`Knock-outs × ${kos}`, kos * 25]);
  rep.lines.push([`Fatalities × ${kills}`, kills * 40]);
  rep.prize = base + pts * 15 + kos * 25 + kills * 40;
  c.credits += rep.prize;
  c.matches++;
  c.record[won ? "w" : "l"]++;
  // league table
  const S = c.season;
  const T = S.table;
  T.me[won ? "w" : "l"]++;
  T.me.pf += summary.goals[0];
  T.me.pa += summary.goals[1];
  T[oppId][won ? "l" : "w"]++;
  T[oppId].pf += summary.goals[1];
  T[oppId].pa += summary.goals[0];
  S.results.push({ round: S.round, opp: oppId, goals: summary.goals, won });
  // the rest of the league plays this round too
  const r = rng(c.seed + c.matches * 31);
  const others = L.teams.filter((id) => id !== oppId);
  for (let i = 0; i + 1 < others.length; i += 2) {
    const a = others[i];
    const b = others[i + 1];
    const pa = OPPONENTS[a].level / (OPPONENTS[a].level + OPPONENTS[b].level);
    const aw = r() < pa;
    const sa = 6 + Math.floor(r() * 18);
    const sb = Math.max(0, sa - 1 - Math.floor(r() * 10));
    T[a][aw ? "w" : "l"]++;
    T[b][aw ? "l" : "w"]++;
    T[a].pf += aw ? sa : sb;
    T[a].pa += aw ? sb : sa;
    T[b].pf += aw ? sb : sa;
    T[b].pa += aw ? sa : sb;
  }
  if (others.length % 2 === 1) {
    const a = others[others.length - 1];
    const aw = r() < 0.5;
    T[a][aw ? "w" : "l"]++;
  }
  S.round++;
  if (S.round >= S.fixtures.length) {
    S.over = true;
    const st = standings(c);
    const champ = st[0].id === "me";
    rep.seasonEnd = { champ, place: st.findIndex((e) => e.id === "me") + 1, league: L, standings: st };
    if (champ) {
      c.credits += L.title;
      c.titles.push(L.id);
      rep.lines.push([`${L.name} title`, L.title]);
      rep.prize += L.title;
      if (c.leagueIx < LEAGUES.length - 1) c.leagueIx++;
      else c.champion = true;
    }
    c.season = newSeason(c, c.leagueIx);
  }
  refreshMarket(c);
  autoLineup(c);
  return rep;
}

export function standings(c) {
  const T = c.season.table;
  return Object.entries(T)
    .map(([id, e]) => ({ id, ...e, pd: e.pf - e.pa }))
    .sort((a, b) => b.w - a.w || b.pd - a.pd || (a.id === "me" ? -1 : 1));
}

// ------------------------------------------------------------ the block (management actions)
export function healCost(c, p) {
  if (p.status === "dead") return 0;
  return Math.ceil((maxHp(p) - p.hp) * league(c).heal);
}
export function heal(c, p) {
  const cost = healCost(c, p);
  if (!cost || c.credits < cost) return false;
  c.credits -= cost;
  p.hp = maxHp(p);
  p.status = "fit";
  return true;
}
export function healAllCost(c) {
  return c.roster.reduce((a, p) => a + healCost(c, p), 0);
}
export function healAll(c) {
  const cost = healAllCost(c);
  if (!cost || c.credits < cost) return false;
  for (const p of c.roster) if (p.status !== "dead") heal(c, p);
  return true;
}
export function trainCost(c, p, stat) {
  return 140 + p.stats[stat] * 55;
}
export function train(c, p, stat) {
  if (p.status === "dead" || p.stats[stat] >= 10) return false;
  const cost = trainCost(c, p, stat);
  if (c.credits < cost) return false;
  c.credits -= cost;
  p.stats[stat]++;
  return true;
}
export function install(c, p, id) {
  const u = CYBER[id];
  if (!u || p.status === "dead" || p.cyb.includes(id) || c.credits < u.cost) return false;
  c.credits -= u.cost;
  p.cyb.push(id);
  if (u.hp) p.hp += u.hp;
  return true;
}
export function buyArmory(c, id) {
  const a = ARMORY[id];
  if (!a || c.credits < a.cost || c.armory[id] >= 3) return false;
  c.credits -= a.cost;
  c.armory[id]++;
  return true;
}
export function swap(c, i, j) {
  const R = c.roster;
  if (!R[i] || !R[j]) return false;
  [R[i], R[j]] = [R[j], R[i]];
  return true;
}
export function refreshMarket(c) {
  const r = rng(c.seed * 3 + c.matches * 97 + 11);
  const lv = [4.5, 6.2, 7.8][c.leagueIx];
  const roles = ["DF", "MF", "FW", "GK", "MF"];
  const used = new Set(c.roster.map((p) => p.num));
  c.market = [0, 1, 2].map((k) => {
    const p = makePlayer(r, lv + (r() - 0.4) * 2, roles[Math.floor(r() * roles.length)], {}, used);
    p.price = Math.round((rating(p) * 14 + 300) / 10) * 10;
    return p;
  });
}
/** Hire a free agent into a dead player's slot, or the last bench slot when the roster is full. */
export function hire(c, k, replaceIx) {
  const p = c.market[k];
  if (!p || c.credits < p.price) return false;
  let ix = replaceIx ?? c.roster.findIndex((q) => q.status === "dead");
  if (ix < 0) {
    if (c.roster.length < 12) ix = c.roster.length;
    else return false;
  }
  c.credits -= p.price;
  const np = { ...p };
  delete np.price;
  c.roster[ix] = np;
  c.market.splice(k, 1);
  autoLineup(c);
  return true;
}
/** A free rookie from general population fills a dead player's slot. */
export function draft(c, ix) {
  const old = c.roster[ix];
  if (!old || old.status !== "dead") return false;
  const r = rng(c.seed + c.matches * 13 + ix * 7 + 5);
  const used = new Set(c.roster.map((p) => p.num));
  c.roster[ix] = makePlayer(r, [3.4, 4.2, 5.2][c.leagueIx], old.role, crewOf(c).bias, used);
  autoLineup(c);
  return true;
}
export function release(c, ix) {
  if (ix < 8 || !c.roster[ix]) return false;
  c.roster.splice(ix, 1);
  return true;
}

export function teamRating(c) {
  const s = c.roster.slice(0, 8).filter((p) => p.status !== "dead");
  return s.length ? Math.round(s.reduce((a, p) => a + rating(p), 0) / s.length) : 0;
}

export function save(c) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(c));
    return true;
  } catch {
    return false;
  }
}
export function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (c?.v !== 1 || !Array.isArray(c.roster)) return null;
    return c;
  } catch {
    return null;
  }
}
export function wipe() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* storage unavailable */
  }
}
export { STATS, effStats, maxHp, rating };
