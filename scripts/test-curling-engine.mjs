// Checks the Curling Legends rules and physics without a browser. Run: node scripts/test-curling-engine.mjs
import { Match, planShot, simulate, solve, counting, inFGZ, R, HOG, TEE, BACK, SIDE, HOUSE, STAMINA } from '../public/games/curling-legends/source/js/engine.js';

let checks = 0; const ok = (c, msg) => { checks++; if (!c) { console.error('FAIL', msg); process.exit(1); } };
const stone = (team, x, y) => ({ id: 100 + Math.random(), team, x, y, vx: 0, vy: 0, a: 0, w: 0, turn: 0, in: true, held: false, touched: false, power: '' });
const run = (m, max = 60) => { let t = 0; while (m.phase === 'travel' && t < max) { m.update(1 / 60); t += 1 / 60; } m.events.length = 0; };
const put = (m, list) => { m.stones = list.map(([team, x, y]) => stone(team, x, y)); };
const fresh = (opt = {}) => { const m = new Match({ seed: 7, hammer: 1, humans: [false, false], ...opt }); m.fast = true; m.start(); m.events.length = 0; return m; };

// ---- physics ----
{ const a = simulate([], { team: 0, aimX: 0, v0: 4.04, turn: 1 }), b = simulate([], { team: 0, aimX: 0, v0: 4.04, turn: -1 }), c = simulate([], { team: 0, aimX: 0, v0: 4.04, turn: 1, sweep: [-30, 0] });
  ok(a.cur.x > 0.6 && a.cur.x < 1.4, 'a draw curls about a metre: ' + a.cur.x.toFixed(2)); ok(Math.abs(a.cur.x + b.cur.x) < 1e-9, 'the other turn curls the other way by the same amount');
  ok(c.cur.y > a.cur.y + 1.2 && c.cur.x < a.cur.x - 0.1, 'sweeping carries a stone further and straighter'); ok(a.time > 8 && a.time < 14, 'a draw takes about ten seconds');
  const hit = simulate([], { team: 0, aimX: 0, v0: 6.5, turn: 1 }, { untilY: TEE }); ok(hit.cur.x < 0.25 && hit.time < 5, 'a takeout runs fast and nearly straight'); }
{ for (const [x, y, turn] of [[0, 0, 1], [0.9, -0.5, -1], [-1.3, 0.6, 1], [0, -3.5, -1]]) { const s = solve({ x, y }, { turn }), r = simulate([], { team: 0, ...s, turn }); ok(Math.hypot(r.cur.x - x, r.cur.y - y) < 0.02, `the solver draws to ${x}, ${y}`); } }
{ // a square hit: the shooter stops near the spot, the struck stone leaves
  const s = solve({ x: 0, y: 0 }, { turn: 1, speedAt: 3.2 }), r = simulate([stone(1, 0, 0)], { team: 0, ...s, turn: 1 });
  ok(!r.stones[0].in && r.cur.in && Math.hypot(r.cur.x, r.cur.y) < 0.9, 'a nose hit removes the stone and the shooter stays'); ok(r.cur.touched, 'the shooter is marked as having struck a stone'); }
{ const s = solve({ x: 0, y: 0 }, { turn: 1, speedAt: 2.2 }), plain = simulate([stone(1, 0, 0)], { team: 0, ...s, turn: 1 }), heavy = simulate([stone(1, 0, 0)], { team: 0, ...s, turn: 1, power: 'thunder' });
  ok(heavy.cur.y > plain.cur.y + 0.3, 'a thunder stone ploughs on through a hit');
  const g = solve({ x: 0, y: 0 }, { turn: 1 }), gx = simulate([], { team: 0, ...g, turn: 1 }, { untilY: -4 }).cur.x, blocked = simulate([stone(1, gx, -4)], { team: 0, ...g, turn: 1 }), ghost = simulate([stone(1, gx, -4)], { team: 0, ...g, turn: 1, power: 'ghost' });
  ok(blocked.cur.touched && !ghost.cur.touched && Math.hypot(ghost.cur.x, ghost.cur.y) < 0.03, 'a ghost stone passes through a guard and lands on the button');
  const far = solve({ x: 0.9, y: -0.9 }, { turn: 1 }), n = simulate([], { team: 0, ...far, turn: 1 }), mg = simulate([], { team: 0, ...far, turn: 1, power: 'magnet' });
  ok(Math.hypot(mg.cur.x, mg.cur.y) < Math.hypot(n.cur.x, n.cur.y) - 0.3, 'a magnet stone is drawn towards the button'); }

// ---- counting ----
{ const c = counting([stone(0, 0.2, 0), stone(0, -0.5, 0.3), stone(1, 0.9, 0), stone(0, 1.2, 0.2)]); ok(c.team === 0 && c.points === 2, 'two stones nearer than the other team\'s best score two');
  ok(counting([stone(0, 0, HOUSE + R - 0.01)]).points === 1 && counting([stone(0, 0, HOUSE + R + 0.01)]).points === 0, 'a stone counts if it touches the 12-foot ring'); ok(counting([stone(0, 0, -3)]).team === -1, 'no stone in the house: nobody counts'); }

// ---- the rules of a delivery ----
{ const m = fresh(); m.throw({ aimX: 0, v0: 3.3, turn: 1 }); run(m); ok(!m.cur.in && m.stones.filter((s) => s.in).length === 0, 'a stone that stops short of the far hog line is removed'); ok(m.phase !== 'travel' && m.thrown[0] === 1, 'and it still counts as thrown'); }
{ const m = fresh(); m.throw({ aimX: 0, v0: 5.4, turn: 1 }); run(m); ok(!m.cur.in, 'a stone through the back line is out'); }
{ const m = fresh(); m.throw({ aimX: 2.6, v0: 4.2, turn: 1 }); run(m); ok(!m.cur.in, 'a stone that touches the side line is out'); }
{ // five-rock rule: stone 2 of the end may not remove the guard; from stone 6 it may
  const m = fresh(); put(m, [[1, 0, -3]]); m.thrown = [0, 1]; m.turn = 0;
  const s = solve({ x: 0, y: -3 }, { turn: 1, speedAt: 3.4 }); m.throw({ ...s, turn: 1 }); run(m);
  ok(m.stones[0].in && Math.abs(m.stones[0].y + 3) < 1e-9 && Math.abs(m.stones[0].x) < 1e-9 && !m.cur.in, 'five-rock rule: the guard goes back and the shooter is removed');
  const n = fresh(); put(n, [[1, 0, -3]]); n.thrown = [3, 3]; n.turn = 0; n.throw({ ...s, turn: 1 }); run(n); ok(!n.stones[0].in, 'from the sixth stone a guard may be taken out');
  const h = fresh(); put(h, [[1, 0, 0.3]]); h.thrown = [0, 1]; h.turn = 0; const t = solve({ x: 0, y: 0.3 }, { turn: 1, speedAt: 3.2 }); h.throw({ ...t, turn: 1 }); run(h); ok(!h.stones[0].in, 'a stone in the house is never protected');
  ok(inFGZ(stone(0, 0, -3)) && !inFGZ(stone(0, 0, -1.9)) && !inFGZ(stone(0, 0, 0.5)), 'the free guard zone is in front of the house'); }
{ // sweeping by a player uses up breath
  const m = fresh({ humans: [true, false] }); m.throw({ aimX: 0, v0: 3.8, turn: 1 }); let t = 0; while (m.phase === 'travel') { m.sweep = true; m.update(1 / 60); t += 1 / 60; } const swept = m.cur.y;
  const n = fresh({ humans: [true, false] }); n.throw({ aimX: 0, v0: 3.8, turn: 1 }); run(n); ok(swept > n.cur.y + 1 && m.stamina <= 0.01, `a player's sweeping carries the stone (${(swept - n.cur.y).toFixed(2)} m) until the breath runs out`); ok(STAMINA > 3, 'stamina'); }

// ---- ends, hammer, scoring ----
{ const m = fresh({ hammer: 1 }); ok(m.turn === 0, 'the team without the hammer throws first');
  put(m, [[0, 0, 0], [0, 0.4, 0.2], [1, 1, 0.5]]); m.thrown = [5, 5]; m.scoreEnd(); ok(m.total[0] === 2 && m.score[0][0] === 2 && m.score[1][0] === 0, 'the end is scored: 2');
  ok(m.hammer === 1, 'the team that did not score has the hammer next'); m.update(1); ok(m.end === 2 && m.turn === 0 && m.stones.length === 0, 'the next end starts clean');
  put(m, []); m.thrown = [5, 5]; m.scoreEnd(); ok(m.hammer === 1 && m.total[0] === 2 && m.total[1] === 0, 'a blank end keeps the hammer'); m.update(1);
  put(m, [[1, 0, 0]]); m.thrown = [5, 5]; m.scoreEnd(); ok(m.hammer === 0 && m.total[1] === 1, 'scoring with the hammer hands it over'); m.update(1);
  put(m, [[1, 0, 0]]); m.thrown = [5, 5]; m.scoreEnd(); const e = m.events.filter((x) => x.type === 'end').pop(); ok(e.steal === true && m.total[1] === 2, 'scoring without the hammer is a steal'); m.update(1);
  ok(m.end === 5 && m.phase === 'plan', 'level after four ends: an extra end is played'); put(m, [[0, 0, 0]]); m.thrown = [5, 5]; m.scoreEnd(); m.update(1); ok(m.phase === 'over' && m.winner === 0 && m.total[0] === 3, 'the extra end decides the match'); }

// ---- whole matches, Droid against Droid ----
let wins = [0, 0, 0], shots = 0, t0 = performance.now(), inHouseShots = 0;
for (let seed = 1; seed <= 6; seed++) for (const [mode, la, lb] of [['arcade', 2, 0], ['arcade', 1, 1], ['pro', 2, 2]]) {
  if (la === 1 && seed > 2) continue;
  if (mode === 'pro' && seed > 1) continue;
  const m = new Match({ mode, seed, humans: [false, false] }); m.fast = true; m.start(); let guard = 0;
  while (m.phase !== 'over' && guard++ < 400000) {
    if (m.phase === 'plan') { const lvl = m.turn === 0 ? la : lb; const before = m.stoneNo; m.throw(planShot(m, m.turn, lvl)); shots++; ok(m.stoneNo === before + 1, 'a throw uses one stone'); }
    m.update(1 / 30);
    for (const s of m.stones) ok(Number.isFinite(s.x) && Number.isFinite(s.y) && (!s.in || (Math.abs(s.x) <= SIDE && s.y <= BACK + R + 1e-6)), 'a stone left the sheet without being removed');
    for (const e of m.events.splice(0)) if (e.type === 'shot' && e.labels.some((l) => /BUTTON|FOOT|HOUSE/.test(l))) inHouseShots++;
  }
  ok(m.phase === 'over', `match ${mode} ${seed} did not finish`); ok(m.end >= m.ends && m.score[0].length === m.end, 'every end has a score');
  ok(m.total[0] === m.score[0].reduce((a, b) => a + b, 0) && m.score[0].every((p, i) => p === 0 || m.score[1][i] === 0), 'only one team scores in an end');
  if (mode === 'arcade' && la === 2 && lb === 0) wins[m.winner === 0 ? 0 : m.winner === 1 ? 1 : 2]++;
}
ok(wins[0] >= 4, `a Legend Droid should usually beat a Rookie Droid (${wins})`);
ok(inHouseShots > shots * 0.25, 'the Droids find the house often enough: ' + inHouseShots + ' of ' + shots);
console.log(`ok: ${checks} checks; ${shots} Droid shots in ${((performance.now() - t0) / 1000).toFixed(1)}s; Legend beat Rookie ${wins[0]} of 6`);
