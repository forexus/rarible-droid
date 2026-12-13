// node scripts/test-rstack-engine.mjs — checks the R-Stack rules and plays whole runs with a simple bot.
import assert from 'node:assert';
import { Game, COLS, ROWS, TOP, LEVELS, SHAPES, fallTime, botPlan, wrap } from '../public/games/r-stack/source/js/engine.js';

for (let id = 1; id <= 7; id++) for (const turn of SHAPES[id]) assert.strictEqual(turn.length, 4);
for (let l = 2; l <= LEVELS; l++) assert.ok(fallTime(l) <= fallTime(l - 1), 'never slower');
assert.ok(fallTime(1) > 0.8 && fallTime(LEVELS) <= 0.08);

// the drum has no side walls: a piece moved once round the ring is back where it began
{ const g = new Game({ seed: 1 }); g.start(); const x = g.piece.x; for (let i = 0; i < COLS; i++) assert.ok(g.move(1)); assert.strictEqual(g.piece.x, x); assert.ok(g.move(-1)); assert.strictEqual(g.piece.x, wrap(x - 1)); }
// a full ring clears and scores; a ring with one gap does not
{ const g = new Game({ seed: 2 }); g.start(); for (let c = 0; c < COLS; c++) g.grid[0][c] = c < COLS - 1 ? 1 : 0; g.grid[1][0] = 2;
  g.piece = { id: 1, rot: 1, x: COLS - 1 - 2, y: 3 }; assert.deepStrictEqual(g.cells().map((c) => c[0]), [COLS - 1, COLS - 1, COLS - 1, COLS - 1]);
  g.hardDrop(); const e = g.events.find((x) => x.type === 'clear'); assert.ok(e && e.count === 1 && g.rings === 1 && g.score >= 100, 'one ring'); assert.strictEqual(g.grid[0][0], 2, 'what was above came down'); }
// four rings at once pay 800 a level, and twice in a row pays half as much again
{ const g = new Game({ seed: 3 }); g.start(); const fill = () => { for (let y = 0; y < 4; y++) for (let c = 0; c < COLS; c++) g.grid[y][c] = c === 5 ? 0 : 3; g.piece = { id: 1, rot: 1, x: 3, y: 6 }; g.events.length = 0; g.hardDrop(); return g.events.find((x) => x.type === 'clear'); };
  const a = fill(), b = fill(); assert.strictEqual(a.count, 4); assert.ok(a.gain >= 800 && b.backToBack && b.gain >= 1200, JSON.stringify([a.gain, b.gain])); }
// hold swaps once per piece; a locked block above the drum ends the run
{ const g = new Game({ seed: 4 }); g.start(); const first = g.piece.id; assert.ok(g.hold()); assert.strictEqual(g.held, first); assert.ok(!g.hold()); }
{ const g = new Game({ seed: 5 }); g.start(); for (let i = 0; i < 40 && g.status === 'playing'; i++) g.hardDrop(); assert.strictEqual(g.status, 'lost'); }
// the same seed deals the same pieces
{ const a = new Game({ seed: 9 }), b = new Game({ seed: 9 }); assert.deepStrictEqual([a.piece.id, ...a.queue], [b.piece.id, ...b.queue]); }

const SEEDS = Number(process.env.SEEDS || 4); const report = [];
for (let seed = 1; seed <= SEEDS; seed++) {
  const g = new Game({ seed: seed * 7919 }); g.start(); let guard = 0;
  while (g.status === 'playing' && guard++ < 4000) {
    const plan = botPlan(g); if (plan.hold) g.hold();
    for (let i = 0; i < 4 && g.piece.rot !== plan.rot; i++) g.rotate(1);
    for (let i = 0; i < COLS && g.piece.x !== plan.x; i++) g.move(wrap(plan.x - g.piece.x) <= COLS / 2 ? 1 : -1);
    g.hardDrop();
    for (let y = 0; y < ROWS; y++) assert.ok(!g.grid[y].every((c) => c), 'a full ring was left standing');
    for (let y = 1; y < ROWS; y++) for (let c = 0; c < COLS; c++) assert.ok(g.grid[y][c] >= 0 && g.grid[y][c] <= 7);
    g.events.length = 0;
  }
  assert.ok(['won', 'lost'].includes(g.status)); assert.ok(Number.isFinite(g.score));
  report.push(`seed ${seed}: ${g.status}, ${g.rings} rings, level ${g.level}, ${g.pieces} pieces, score ${g.score}`);
}
if (process.env.REPORT) console.log(report.join('\n'));
console.log('r-stack engine ok');
