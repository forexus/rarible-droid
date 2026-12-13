// node scripts/test-bustabot-engine.mjs — checks all thirty Bust-A-Bot sectors and plays them with a simple bot.
import assert from 'node:assert';
import { Game, LEVELS, ZONES, LIMIT, botAngle, key, neighbours } from '../public/games/bust-a-bot/source/js/engine.js';

assert.strictEqual(LEVELS.length, 30); assert.strictEqual(ZONES.length, 5);
for (let i = 1; i < 30; i++) {
  assert.ok(LEVELS[i].time < LEVELS[i - 1].time, 'every sector has less time than the one before');
  assert.ok(LEVELS[i].rows >= LEVELS[i - 1].rows && LEVELS[i].colors >= LEVELS[i - 1].colors && LEVELS[i].press <= LEVELS[i - 1].press && LEVELS[i].stones >= LEVELS[i - 1].stones, 'never easier');
}
assert.strictEqual(LEVELS[0].time, 180); assert.strictEqual(LEVELS[29].time, 93);

const THINK = Number(process.env.THINK || 0.9);   // seconds the bot takes to aim each shot
const report = [];
for (let level = 0; level < 30; level++) {
  let wins = 0, left = 0, shots = 0; const SEEDS = Number(process.env.SEEDS || 4);
  for (let seed = 1; seed <= SEEDS; seed++) {
    const g = new Game({ level, seed: seed * 7919 + level });
    // the layout: something to shoot at, all of it hanging from the ceiling, stones never in the top row
    assert.ok(g.cells.size >= 20, 'too few balls'); assert.strictEqual(g.prune().length, 0, 'a ball was not held up');
    for (const b of g.cells.values()) { assert.ok(b.kind !== 'stone' || b.r > 0, 'stone in the top row'); assert.ok(b.r + g.drop < LIMIT); assert.ok(b.kind === 'stone' ? b.color === -1 : b.color >= 0 && b.color < g.cfg.colors); }
    assert.strictEqual([...g.cells.values()].filter((b) => b.kind === 'stone').length, Math.min(g.cfg.stones, [...g.cells.values()].filter((b) => b.r > 0).length));
    g.start();
    for (let guard = 0; guard < 400 && g.status === 'playing'; guard++) {
      const angle = botAngle(g);
      for (let t = 0; t < THINK && g.status === 'playing'; t += 1 / 60) g.update(1 / 60);
      if (g.status !== 'playing') break;
      assert.ok(g.fire(angle), 'the shot was refused');
      for (let i = 0; i < 600 && g.ball; i++) g.update(1 / 60);
      assert.ok(!g.ball, 'the ball never landed');
      for (const e of g.events) if (e.type === 'stick') assert.ok(e.r === 0 || neighbours(e.r, e.c).some(([r, c]) => g.cells.has(key(r, c))) || !g.cells.has(key(e.r, e.c)), 'a ball stuck in mid-air');
      g.events.length = 0;
    }
    assert.ok(['won', 'lost'].includes(g.status)); assert.ok(Number.isFinite(g.score) && g.score >= 0);
    if (g.status === 'won') { wins++; left += g.time; } shots += g.shots;
  }
  report.push(`${String(level + 1).padStart(2)} ${LEVELS[level].name.padEnd(16)} ${LEVELS[level].pattern.padEnd(8)} rows ${LEVELS[level].rows} col ${LEVELS[level].colors} press ${String(LEVELS[level].press).padStart(2)} stones ${LEVELS[level].stones} time ${String(LEVELS[level].time).padStart(3)} | bot wins ${String(wins).padStart(2)}/${SEEDS}, ${wins ? Math.round(left / wins) + 's left' : '-'}, ${Math.round(shots / SEEDS)} shots`);
}
if (process.env.REPORT) console.log(report.join('\n'));

// powers
{ const g = new Game({ level: 0, seed: 5, charges: 2 }); g.start(); assert.ok(g.setPower('bolt')); const before = g.cells.size; assert.ok(g.fire(Math.PI / 2)); for (let i = 0; i < 600 && g.ball; i++) g.update(1 / 60); assert.ok(g.cells.size < before && g.charges === 1, 'the bolt clears a row and costs a charge'); }
{ const g = new Game({ level: 0, seed: 5, charges: 0 }); g.start(); assert.ok(!g.setPower('nova'), 'no charge, no power'); }
{ const g = new Game({ level: 0, seed: 5 }); g.start(); const a = g.current, b = g.next; assert.ok(g.swap()); assert.deepStrictEqual([g.current, g.next], [b, a]); }
// the clock ends the sector
{ const g = new Game({ level: 29, seed: 3 }); g.start(); for (let i = 0; i < 95 * 60 && g.status === 'playing'; i++) g.update(1 / 60); assert.strictEqual(g.status, 'lost'); assert.strictEqual(g.reason, 'TIME UP'); }
// the same seed gives the same sector
{ const a = new Game({ level: 12, seed: 99 }), b = new Game({ level: 12, seed: 99 }); assert.deepStrictEqual([...a.cells.values()], [...b.cells.values()]); }
console.log('bust-a-bot engine ok');
