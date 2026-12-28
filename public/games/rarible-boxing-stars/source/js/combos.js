// Named combinations. A combination is a row of buttons: j jab, c cross, h hook, u uppercut, with b behind it for the body.
// Everybody knows the first two; each fighter has two from the way he boxes and one that is only his (roster.json, "cb").
import { MOVES } from './moves.js';
const BTN = { j: 'j', c: 'c', ov: 'c', su: 'c', lh: 'h', rh: 'h', gz: 'h', hm: 'h', lu: 'u', ru: 'u', ck: 'u', bo: 'u', sh: 'u' }, ID = { j: 'j', c: 'c', h: 'lh', u: 'ru', jb: 'jb', cb: 'cb', hb: 'lhb', ub: 'shb' };
export const COMMON = [['One Two', 'j c'], ['One Two Hook', 'j c h']];
/** The button a punch belongs to. */
export const tok = (id) => (id.endsWith('b') ? `${BTN[id.slice(0, -1)]}b` : BTN[id]);
/** The punch a button asks for. */
export const punchOf = (t) => ID[t];
const row = ([n, s, f], sig) => ({ n, s: s.split(' '), f: f || null, sig });
/** Longest first, so a longer one always wins over the shorter one inside it. */
export const combos = (f) => f._cb ??= [...COMMON.map((c) => row(c, 0)), ...(f.cb || []).map((c, i, a) => row(c, i === a.length - 1 ? 1 : 0))].sort((a, b) => b.s.length - a.s.length || b.sig - a.sig);
const tail = (seq, s, n) => { if (seq.length < n) return false; for (let i = 0; i < n; i++) if (seq[seq.length - n + i] !== s[i]) return false; return true; };
/** The combination these punches have just finished, if any. */
export const done = (list, seq) => list.find((c) => tail(seq, c.s, c.s.length)) || null;
/** The combination they are on the way to: the furthest along, his own first. n = how many punches of it are thrown. */
export function path(list, seq, min = 1) { let best = null; for (const c of list) for (let n = Math.min(c.s.length - 1, seq.length); n >= min; n--) if (tail(seq, c.s, n)) { if (!best || n > best.n || (n === best.n && c.sig > best.c.sig)) best = { c, n }; break; } return best; }
/** What the last punch is worth. A finisher of his own is a power shot already. */
export const bonus = (c) => (c.f ? 1.12 : 1.02 + 0.10 * (c.s.length - 1));
/** In words, for the lists. */
export const worth = (c) => (c.f ? `Ends in a ${MOVES[c.f].name.toLowerCase()}` : `Last punch +${Math.round(bonus(c) * 100 - 100)}%`);
