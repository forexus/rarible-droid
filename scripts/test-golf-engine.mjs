// Checks the Rarible Golf ball flight, course and rules without a browser. Run: node scripts/test-golf-engine.mjs
import { AERO, Ball, CLUBS, CUP_R, PUTTER, R, SURF, YD, flatShot, launchState, rng } from '../public/games/rarible-golf/source/js/physics.js';
import { COURSE_PAR, HOLES, Hole } from '../public/games/rarible-golf/source/js/course.js';
import { LABEL, PICKUP, Round, caddie, findDrop, fullCarry, preview, think, toPar } from '../public/games/rarible-golf/source/js/rules.js';

let checks = 0; const ok = (c, msg) => { checks++; if (!c) { console.error('FAIL', msg); process.exit(1); } };
const near = (a, b, t, msg) => ok(Math.abs(a - b) <= t, `${msg}: ${a.toFixed(2)}, expected ${b} (within ${t})`);
const flat = (S, pin = { x: 500, y: 0, z: 0 }) => ({ h: () => 0, normal: (x, z, o) => { o[0] = 0; o[1] = 1; o[2] = 0; return o; }, surf: () => S, waterLevel: () => null, outside: () => false, treesNear: () => null, speedFactor: () => 1, pin });

// ---- ball flight, against tour averages (carry in yards) ----
const TOUR = { DR: 282, '7I': 176, PW: 142 };
for (const c of CLUBS) if (TOUR[c.short]) near(flatShot(c.v, c.deg, c.rpm).carry / YD, TOUR[c.short], 22, `${c.name} carries about as far as on tour`);
{ const v = CLUBS.filter((c) => c.v).map((c) => flatShot(c.v, c.deg, c.rpm).carry); ok(v.every((d, i) => !i || d < v[i - 1]), 'every club flies shorter than the one before it'); ok(AERO.clMax < 0.4, 'lift stays in the range measured for golf balls'); }
{ const c = CLUBS.find((q) => q.short === '7I'), a = flatShot(c.v, c.deg, c.rpm, 10), b = flatShot(c.v, c.deg, c.rpm, -10); ok(a.side > 4 && Math.abs(a.side + b.side) < 0.5, 'a tilted spin axis bends the ball, the same amount either way');
  const up = flatShot(c.v, c.deg, c.rpm, 0, 0, 6), down = flatShot(c.v, c.deg, c.rpm, 0, 0, -6), still = flatShot(c.v, c.deg, c.rpm); ok(up.carry < still.carry - 5 && down.carry > still.carry + 4, 'wind in the face costs distance, wind behind adds some'); }

// ---- the green ----
{ const b = new Ball(flat(SURF.green), 0, 0); b.putt(1.83, 0); b.finish(); near(b.dist / 0.3048, 10.7, 1.2, 'the greens run about 10.7 on a stimpmeter'); }
{ const roll = (v, off) => { const f = flat(SURF.green, { x: 0, y: 0, z: -0.5 }); f.pinIn = false; const b = new Ball(f, off, 0); b.putt(v, 0); b.finish(); return b.events.some((e) => e.type === 'cup'); };
  ok(roll(1.2, 0) && roll(1.2, 0.02), 'a putt at a good pace drops'); ok(!roll(4, 0), 'a putt hit far too hard does not'); ok(!roll(1.2, CUP_R + 0.03), 'a putt past the edge does not'); }

// ---- the course ----
ok(HOLES.length === 9 && COURSE_PAR === 36, 'nine holes, par 36');
const holes = HOLES.map((_, i) => new Hole(i, { pin: i % 4 }));
for (const h of holes) {
  ok(h.surf(h.tee.x, h.tee.z).id === 0, `hole ${h.n}: the tee is a tee`); ok(h.waterLevel(h.tee.x, h.tee.z) === null, `hole ${h.n}: and dry`);
  for (let pin = 0; pin < 4; pin++) { const q = new Hole(h.n - 1, { pin }), s = [0, 0]; ok(q.surf(q.pin.x, q.pin.z).id === 6, `hole ${h.n}: pin ${pin} is on the green`); q.slopeAt(q.pin.x, q.pin.z, s); ok(Math.hypot(...s) < 0.045, `hole ${h.n}: pin ${pin} is not on a slope a ball would roll off (${Math.hypot(...s).toFixed(3)})`); }
  let bad = 0; for (let i = 0; i < h.H.length; i += 7) if (!Number.isFinite(h.H[i])) bad++; ok(!bad, `hole ${h.n}: the ground has a height everywhere`);
  near(h.toPin(h.tee.x, h.tee.z) / YD, h.yards, h.par === 3 ? 25 : 60, `hole ${h.n}: the card tells the truth about the length`);
}

// ---- the rules ----
ok(LABEL(-1, 3) === 'BIRDIE' && LABEL(0, 1) === 'HOLE IN ONE' && toPar(0) === 'E' && toPar(3) === '+3' && toPar(-2) === '\u22122', 'names for scores');
const round = (o = {}) => { const r = new Round({ mode: 'stroke', holes: [0, 1, 2, 3, 4, 5, 6, 7, 8], seed: 4, players: [{ name: 'A' }], ...o }); r.nextHole((i, q) => new Hole(i, q)); r.nextTurn(); return r; };
{ const r = round({ holes: [2] }), h = r.hole, p = r.me; r.play({ club: PUTTER - 1, power: 0.75, aim: h.teeDir, face: 0, shape: 0, height: 0, spin: 0, luck: 0.5, luck2: 0.5, seed: 1 }).finish(); const o = r.settle();
  if (o.result === 'water') { ok(p.strokes === 2 && p.penalties === 1, 'water costs one stroke'); ok(h.surf(o.drop.x, o.drop.z).id !== 11 && !h.isOB(o.drop.x, o.drop.z), 'the drop is dry and in bounds'); ok(h.toPin(o.drop.x, o.drop.z) >= h.toPin(p.ball.crossed?.[0] ?? o.drop.x, p.ball.crossed?.[1] ?? o.drop.z) - 25, 'and near where the ball went in'); } else ok(false, 'a short wedge at Mirror Lake finds the lake: ' + o.result); }
{ const r = round(), p = r.me, x = p.ball.x, z = p.ball.z; p.last = { x, z, tee: true, surf: 0 }; p.strokes = 1; p.ball.place(-158, -300); p.ball.events = [{ type: 'out' }]; const o = r.settle(); ok(o.result === 'ob' && p.strokes === 2 && p.onTee && p.ball.x === x && p.ball.z === z, 'out of bounds: one stroke, from the same spot'); }
{ const r = round(), p = r.me; p.last = { x: 0, z: 0, tee: false, surf: 1 }; p.strokes = r.hole.par + PICKUP; p.ball.place(0, -50); ok(r.settle().result === 'pickup' && p.card[0] === r.hole.par + PICKUP, 'a hole is picked up at five over par'); }
for (const h of holes) for (const [x, z] of [[h.pin.x + 6, h.pin.z + 20], [h.tee.x, h.tee.z - 90]]) { const d = findDrop(h, x, z); if (d) ok(!h.isOB(d.x, d.z) && ![7, 10, 11].includes(h.surf(d.x, d.z).id), `hole ${h.n}: drops are always playable`); }
{ const r = round({ mode: 'match', holes: [0, 1, 2], players: [{ name: 'A' }, { name: 'B', ai: 1 }] }); r.players[0].card[0] = 3; r.players[1].card[0] = 5; r.players.forEach((p) => { p.done = true; }); ok(r.endHole() === 1 && r.match === 1 && !r.over, 'one up after one'); r.nextHole((i, q) => new Hole(i, q)); r.players[0].card[1] = 4; r.players[1].card[1] = 6; r.endHole(); ok(r.over && r.matchText() === '2 & 1', 'two up with one to play ends the match'); }

// ---- the caddie and the Droid ----
{ const h = holes[0], c = caddie(h, new Ball(h, h.tee.x, h.tee.z), true); ok(CLUBS[c.club ?? c]?.short === 'DR', 'a driver on a long par 4'); ok(fullCarry(0) > fullCarry(5), 'the driver goes farther than a middle iron');
  const p = preview(h, { x: h.tee.x, z: h.tee.z }, { club: 0, power: 1, aim: h.teeDir, face: 0, shape: 0, height: 0, spin: 0 }, [0, 0]); ok(p && Number.isFinite(p.x ?? p.land?.x), 'the aim preview lands somewhere'); }
const N = +process.argv[2] || 3, avg = [];
for (const level of [0, 1, 2]) { let sum = 0; for (let s = 1; s <= N; s++) { const r = new Round({ mode: 'stroke', holes: [...Array(9).keys()], seed: s * 77 + level, players: [{ name: 'D', ai: 1 }] }), rand = rng(s * 13 + level); let k = 0;
    while (!r.over) { const h = r.nextHole(); while (r.nextTurn()) { const p = r.me, g = think(h, p.ball, r.wind, level, rand, p.onTee); let q; do q = g.next(); while (!q.done); const b = r.play({ ...q.value, seed: ++k }); b.finish(); ok(b.mode === 'rest' || b.mode === 'done', 'every ball comes to rest'); const o = r.settle(); if (o.drop) r.dropAt(o.drop); ok(k < 400, 'every round ends'); } r.endHole(); }
    ok(r.total() >= 18 && r.total() <= 81, 'a round is between 18 and 81 strokes'); sum += r.vsPar(); } avg.push(sum / N); }
ok(avg[0] > avg[1] && avg[1] > avg[2], `each level of the Droid plays better than the one before (${avg.map((v) => v.toFixed(1)).join(', ')})`); ok(avg[0] < 14 && avg[2] > -12, 'and none of them plays like a machine');
console.log(`Rarible Golf engine: ${checks} checks passed. The Droid over nine holes: ${avg.map((v) => toPar(Math.round(v))).join(', ')} (amateur, pro, legend).`);
