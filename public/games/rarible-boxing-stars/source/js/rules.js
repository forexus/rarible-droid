// Everything about modes that needs no picture: the arcade ladder and its score, and the sixteen-fighter tournament.
import { rng } from './fight.js'; import { simulate } from './brain.js';
export const rating = (f) => f.pow + f.spd + f.chn + f.sta + f.dfn;
export const LEVELS = ['ROOKIE', 'AMATEUR', 'PRO', 'CONTENDER', 'CHAMPION', 'LEGEND'];
const shuffle = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const PATH = ['foundry', 'foundry', 'harbour', 'harbour', 'rooftop', 'rooftop', 'palace', 'palace', 'arena'], RISE = [0, 0, 1, 1, 2, 2, 3, 3, 4];
/** Eight opponents, roughly from weaker to stronger, then the champion of the league. */
export function ladder(all, me, seed) { const r = rng(seed), L = all.filter((f) => f.lg === me.lg && f.id !== me.id), ch = L.find((f) => f.style === 'Champion') || [...L].sort((a, b) => rating(b) - rating(a))[0], s = L.filter((f) => f !== ch).sort((a, b) => rating(a) + (r() * 40 - 20) - rating(b)), n = Math.floor(s.length / 8), out = []; for (let i = 0; i < 8; i++) { const g = s.slice(i * n, i === 7 ? undefined : (i + 1) * n); out.push(g[Math.floor(r() * g.length)]); } return [...out, ch].map((f) => f.id); }
/** What the run looks like at a given fight; after the title come defences without end. */
export function rung(run, all, i = run.i) { if (i < 9) return { id: run.list[i], lv: RISE[i], boost: 1, venue: PATH[i], title: i === 8 ? 'TITLE FIGHT' : `FIGHT ${i + 1}` }; const L = all.filter((f) => f.lg === run.lg && f.id !== run.me), r = rng(run.seed + i * 977), n = i - 8, V = ['arena', 'palace', 'rooftop', 'harbour', 'foundry']; return { id: L[Math.floor(r() * L.length)].id, lv: n > 2 ? 5 : 4, boost: 1 + Math.min(0.5, n * 0.035), venue: V[n % 5], title: `TITLE DEFENCE ${n}` }; }
/** Points of one arcade fight, line by line. */
export function score({ i, won, res, m, rounds = 3 }) { const s = m.stats, L = []; if (!won) return [['PUNCHES LANDED', Math.min(60, s.landed) * 10]]; L.push(['WIN', 1000 + 500 * Math.min(i, 20)]); if (res.by === 'KO' || res.by === 'TKO') L.push([res.by === 'KO' ? 'KNOCKOUT' : 'STOPPAGE', 500 + 400 * (rounds - res.round) + Math.round(Math.max(0, 60 - res.time)) * 5]); else L.push([res.by.toUpperCase(), res.by.startsWith('Unan') ? 500 : 250]); L.push(['HEALTH LEFT', Math.round(Math.max(0, m.hp)) * 10], ['BEST COMBO', Math.min(12, s.best) * 80]); if (s.counters) L.push(['COUNTERS', Math.min(12, s.counters) * 50]); if (!m.kd) L.push(['NEVER DOWN', 500]); return L; }
export const total = (L) => L.reduce((a, q) => a + q[1], 0);
// ---- the tournament ----
export const STAGES = ['ROUND OF 16', 'QUARTER FINAL', 'SEMI FINAL', 'FINAL'], HALLS = ['foundry', 'harbour', 'palace', 'arena'];
export function cup(all, me, lv, seed) { const r = rng(seed), F = shuffle(all.filter((f) => f.lg === me.lg && f.id !== me.id), r).slice(0, 15).map((f) => f.id), at = Math.floor(r() * 16); F.splice(at, 0, me.id); const m = []; for (let i = 0; i < 16; i += 2) m.push({ a: F[i], b: F[i + 1], w: null, by: '' }); return { me: me.id, lg: me.lg, lv, seed, r: 0, out: false, rounds: [m] }; }
export const mine = (T, r = T.r) => T.rounds[r].find((m) => m.a === T.me || m.b === T.me);
/** Lets one of the other matches be fought; returns false when there is none left. */
export function other(T, all) { const by = (id) => all.find((f) => f.id === id), i = T.rounds[T.r].findIndex((m) => !m.w && m.a !== T.me && m.b !== T.me); if (i < 0) return false; const m = T.rounds[T.r][i], F = simulate(by(m.a), by(m.b), { la: 3, lb: 3, seed: T.seed + T.r * 101 + i * 7 + 1 }); m.w = F.res.win ? 'b' : 'a'; m.by = `${F.res.by === 'KO' || F.res.by === 'TKO' ? `${F.res.by} R${F.res.round}` : 'DEC'}`; return true; }
export function advance(T) { const R = T.rounds[T.r]; if (R.some((m) => !m.w) || T.r >= 3) return false; const w = R.map((m) => m[m.w]), n = []; for (let i = 0; i < w.length; i += 2) n.push({ a: w[i], b: w[i + 1], w: null, by: '' }); T.rounds.push(n); T.r++; return true; }
export const seedLevel = (T) => Math.min(5, T.lv + (T.r >= 2 ? 1 : 0));
