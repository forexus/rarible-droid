// The opponent: sees a punch a little late, knows his own style, gets tired and makes mistakes.
import { MOVES } from './moves.js'; import { combos, punchOf } from './combos.js'; import { Fight, NOIN, TICK, rng } from './fight.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// want: distance he likes; go: how often he starts; list: his favourite combinations; back: how much he moves after them; circ: circling
export const STYLES = {
  'Out-boxer': { want: 1.36, go: 0.95, back: 0.75, circ: 0.7, slip: 1.15, block: 0.85, list: ['j', 'j j', 'j c', 'j j c', 'j c lh', 'jb j c', 'c lh', 'j cb'] },
  'Swarmer': { want: 0.84, go: 1.35, back: 0.15, circ: 0.25, slip: 1.0, block: 0.9, list: ['j c lh', 'lhb rhb lh', 'j lhb lh', 'ru lh', 'lh rh lh', 'lhb lh c', 'c lh rhb', 'lu ru lh', 'jb c lh rh'] },
  'Slugger': { want: 1.02, go: 0.8, back: 0.2, circ: 0.2, slip: 0.5, block: 1.1, list: ['c', 'j c', 'j ov', 'lh', 'lhb lh', 'j c lh', 'ru', 'hm', 'cb ov', 'rh lh'] },
  'Counter': { want: 1.24, go: 0.62, back: 0.55, circ: 0.45, slip: 1.6, block: 1.0, list: ['j', 'c', 'j c', 'c lh', 'lh', 'j j', 'ru lh', 'lhb c'] },
  'Boxer-puncher': { want: 1.16, go: 1.0, back: 0.4, circ: 0.4, slip: 1.0, block: 1.0, list: ['j c', 'j j c', 'j c lh', 'c lh c', 'j lhb', 'j c lh rh', 'ru lh', 'jb c', 'j ov'] },
  'Champion': { want: 1.14, go: 1.12, back: 0.45, circ: 0.5, slip: 1.3, block: 1.15, list: ['j c lh', 'j j c', 'lhb lh c', 'j c lh ru', 'c lh c', 'jb c lh', 'ru lh rh', 'j ov', 'j lhb rhb lh'] },
};
// level 0…5
const L = (l) => ({ react: [0.34, 0.27, 0.215, 0.175, 0.145, 0.12][l], def: [0.14, 0.30, 0.46, 0.60, 0.71, 0.79][l], go: [0.42, 0.62, 0.82, 1.0, 1.12, 1.22][l], len: [1, 2, 3, 4, 5, 6][l], ctr: [0.05, 0.2, 0.4, 0.6, 0.75, 0.88][l], sp: [0.25, 0.5, 0.8, 1, 1.2, 1.4][l], own: [0.06, 0.2, 0.36, 0.5, 0.62, 0.72][l], flow: l > 1, parry: [0, 0.02, 0.06, 0.12, 0.20, 0.28][l] });
export class Brain {
  constructor(level, seed) { this.lv = L(clamp(level, 0, 5)); this.r = rng(seed); this.q = []; this.wait = 0.5 + this.r() * 0.6; this.seen = 0; this.see = null; this.hold = 0; this.side = this.r() < 0.5 ? -1 : 1; this.sideT = 1; this.out = 0; this.mood = 1; this.moodT = 0; this.o = { ...NOIN }; }
  think(F, p, dt = TICK) {
    const o = this.o, q = F.m[1 - p.i], S = STYLES[p.f.style], lv = this.lv, r = this.r, d = F.dist(); o.f = o.s = 0; o.punch = o.slip = null; o.special = false; o.block = false; if (F.state !== 'fight') return o;
    this.wait -= dt; this.hold -= dt; this.sideT -= dt; this.out -= dt; this.moodT -= dt; if (this.sideT < 0) { this.side = r() < 0.5 ? -1 : 1; this.sideT = 0.8 + r() * 2.2; } if (this.moodT < 0) { this.mood = 0.6 + r() * 0.85; this.moodT = 2.5 + r() * 4; }
    const tired = p.st < 22, hurt = p.hp < 26 || p.rock > 0, reach = 1.33 * p.t.reach;
    // a punch is coming: notice it, then choose
    const a = q.act; if (a && (a.k === 'punch' || a.k === 'charge') && a.id !== this.seen) { this.seen = a.id; const good = r() < lv.def * (0.72 + p.f.dfn / 260) * (tired ? 0.75 : 1) * (a.k === 'charge' ? 1.1 : 1); this.see = good ? { t: lv.react * (0.75 + r() * 0.5) + (a.k === 'charge' ? 0.4 : 0), a } : null; }
    if (this.see && (this.see.t -= dt) <= 0) { const A = this.see.a, mv = A.mv; this.see = null; const near = d < (mv ? mv.reach * q.t.reach + 0.22 : 2.2); if (near && !p.busy) { const left = mv ? A.s - A.t : 0.2, x = r(), sl = 0.32 * S.slip; if (mv && !mv.body && left > 0.02 && x < sl) { o.slip = mv.kind === 'hook' || mv.kind === 'over' || mv.kind === 'hay' ? (r() < 0.6 ? 'D' : 'B') : r() < 0.6 ? (r() < 0.5 ? 'L' : 'R') : 'B'; this.q = []; if (r() < lv.ctr * (S.slip > 1.4 ? 1.2 : 0.9)) { this.wait = 0.12; this.cnt = 1; } } else { this.hold = 0.24 + r() * 0.24 + (mv ? 0 : 1.1); if (r() < lv.parry && mv) this.hold = Math.max(this.hold, left + 0.05); if (r() < lv.ctr * 0.8) { this.wait = this.hold + 0.02; this.cnt = 1; } } } }
    if (this.hold > 0 && !p.busy) { o.block = true; } if (p.rock > 0) { o.f = -1; o.s = this.side; return o; }
    // special
    if (p.meter >= 100 && !p.busy && d < reach + 0.5 && r() < lv.sp * dt * (q.rock > 0 ? 6 : q.busy ? 2 : 0.7) && !(p.f.sp.eff !== 'breaker' && q.guard && r() < 0.8)) { o.special = true; this.q = []; return o; }
    // working through a combination
    if (this.q.length) { const m = MOVES[this.q[0]], rr = m.reach * p.t.reach; if (d > rr + 0.05) { o.f = 1; if ((this.lost = (this.lost || 0) + dt) > 0.4) this.q = []; } else { o.f = 0.25; if (!p.buf && (!p.act || p.act.chain || (lv.flow && p.act.k === 'punch' && p.act.hit))) { o.punch = this.q.shift(); this.lost = 0; } } if (!this.q.length) { this.wait = (0.55 + r() * 0.95) / (lv.go * S.go * this.mood) + (tired ? 0.9 : 0); if (r() < S.back) this.out = 0.35 + r() * 0.5; } return o; }
    if (p.act?.k === 'hurt') { this.q = []; if (r() < lv.def * 0.12) this.hold = 0.35; return o; }
    // choosing one
    const open = q.rock > 0 || (q.act?.k === 'punch' && q.act.t > q.act.s + q.act.a) || p.ctr > 0; if (this.wait < 0 || (open && r() < lv.ctr * 5 * dt)) { if (!hurt || r() < 0.02 || open) { let c = S.list[Math.floor(r() * S.list.length)].split(' '); const mine = r() < lv.own && !q.guard; if (mine) { const C = combos(p.f), n = Math.floor(r() * 6); c = (n > 3 ? C.find((x) => x.sig) : C[n % C.length]).s.map(punchOf); } if (q.guard && r() < 0.5) c = r() < 0.5 ? ['lhb', 'rhb', 'lh'] : ['cb', 'lhb']; if (q.rock > 0) c = r() < 0.5 ? ['c', 'lh', 'rh', 'lh'] : ['ru', 'lh', 'c', 'lh', 'ov']; if (tired) c = c.slice(0, 1); c = c.slice(0, Math.max(1, Math.round(lv.len * (0.5 + r() * 0.7)) + (mine ? 1 : 0))); if (d < MOVES[c[0]].reach * p.t.reach + 0.38) { this.q = c; this.lost = 0; this.hold = 0; o.block = false; this.cnt = 0; } else this.wait = 0.06; } }
    // feet
    let want = S.want * (0.55 + 0.45 * p.t.reach) + (this.out > 0 ? 0.35 : 0) + (hurt ? 0.45 : 0) + (tired ? 0.3 : 0) - (q.rock > 0 ? 0.35 : 0); if (this.wait < 0.2 && !hurt) want = Math.min(want, 1.12); const e = d - want; o.f = Math.abs(e) > 0.07 ? clamp(e * 3.2, -1, 1) : 0; o.s = this.side * S.circ * (Math.abs(e) < 0.4 ? 1 : 0.4); const edge = Math.max(Math.abs(p.x), Math.abs(p.z)); if (edge > 2.2 && o.f < 0) { o.f *= 0.2; const inw = Math.cos(p.yaw) * -p.x - Math.sin(p.yaw) * -p.z; o.s = Math.sign(inw || 1); } if (o.block) { o.f *= 0.5; }
    return o;
  }
}
/** A whole fight between two opponents, for tournament results and for tests. */
export function simulate(a, b, { la = 3, lb = 3, seed = 1, rounds = 3, len = 60 } = {}) { const F = new Fight({ a, b, seed, rounds, len }), A = new Brain(la, seed * 7 + 1), B = new Brain(lb, seed * 13 + 5); F.start(); let n = 0; while (F.state !== 'over' && n++ < 60 * 600) { if (F.state === 'between') { F.nextRound(); F.start(); } F.step(A.think(F, F.m[0]), B.think(F, F.m[1])); F.ev.length = 0; } return F; }
