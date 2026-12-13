// node scripts/test-rari-engine.mjs — checks all thirty R-Ari stages and plays them with a simple bot.
import assert from 'node:assert';
import { Game, LEVELS, BOSSES, FIELD, buildPath, botShot } from '../public/games/r-ari/source/js/engine.js';

assert.strictEqual(LEVELS.length, 30); assert.strictEqual(BOSSES.length, 5);
assert.deepStrictEqual(LEVELS.filter((l) => l.boss).map((l) => l.index), [5, 11, 17, 23, 29]);     // a boss after every five rounds
assert.strictEqual(new Set(LEVELS.filter((l) => l.boss).map((l) => l.boss.kind)).size, 5);          // five different bosses
for (let i = 1; i < 30; i++) assert.ok(LEVELS[i].time < LEVELS[i - 1].time, 'every stage has less time than the one before');
const rounds = LEVELS.filter((l) => !l.boss);
for (let i = 1; i < rounds.length; i++) assert.ok(rounds[i].total > rounds[i - 1].total && rounds[i].speed > rounds[i - 1].speed && rounds[i].colors >= rounds[i - 1].colors, 'rounds never get easier');
assert.strictEqual(LEVELS[0].time, 160); assert.strictEqual(LEVELS[29].time, 73);
// tracks stay inside the frame, never cross the cannon, and keep their lanes apart
for (const l of LEVELS) {
  const p = buildPath(l.shape, l.mirror); assert.ok(p.len > 20, 'track too short');
  for (let s = 0.5; s < p.len; s += 0.5) { const [x, y] = p.at(s); assert.ok(x > FIELD.left && x < FIELD.right && y > FIELD.bottom && y < FIELD.top, `${l.name} leaves the field`); assert.ok(Math.hypot(x - p.shooter[0], y - p.shooter[1]) > 2.4, `${l.name} runs over the cannon`); }
  for (let a = 0; a < p.len; a += 1) for (let b = a + 3; b < p.len; b += 1) { const P = p.at(a), Q = p.at(b); assert.ok(Math.hypot(P[0] - Q[0], P[1] - Q[1]) > 1.05, `${l.name}: two lanes touch`); }
}

const THINK = Number(process.env.THINK || 0.55), SEEDS = Number(process.env.SEEDS || 4);
const report = [];
for (let level = 0; level < 30; level++) {
  let wins = 0, left = 0, why = {};
  for (let seed = 1; seed <= SEEDS; seed++) {
    const g = new Game({ level, seed: seed * 7919 + level }); g.start(); let wait = 1.2;
    for (let step = 0; step < 60 * 200 && g.status === 'playing'; step++) {
      wait -= 1 / 60;
      if (wait <= 0 && !g.shot && g.freezeT <= 0) { const shot = botShot(g); if (shot.swap) g.swap(); if (g.shooter.slide) g.move(shot.x); g.fire(shot.angle); wait = THINK; }
      g.update(1 / 60);
      for (let i = 1; i < g.balls.length; i++) assert.ok(g.balls[i - 1].s - g.balls[i].s > 0.98, 'two balls overlap');
      g.events.length = 0;
    }
    assert.ok(['won', 'lost'].includes(g.status), 'the stage never ended'); assert.ok(Number.isFinite(g.score) && g.score >= 0);
    if (g.status === 'won') { wins++; left += g.time; } else why[g.reason] = (why[g.reason] || 0) + 1;
  }
  const l = LEVELS[level];
  report.push(`${String(level + 1).padStart(2)} ${l.name.padEnd(15)} ${l.shape.padEnd(10)} ${l.boss ? 'hp ' + String(l.boss.hp).padStart(2) + '  ' : 'balls ' + l.total} col ${l.colors} v ${l.speed.toFixed(2)} time ${String(l.time).padStart(3)} | bot wins ${wins}/${SEEDS}${wins ? ', ' + Math.round(left / wins) + 's left' : ''} ${JSON.stringify(why)}`);
}
if (process.env.REPORT) console.log(report.join('\n'));

// a shot into two of its colour clears three; a bomb takes its neighbours; the clock ends a stage
{ const g = new Game({ level: 0, seed: 1 }); g.start(); for (let i = 0; i < 600; i++) g.update(1 / 60); g.events.length = 0;
  const i = g.balls.findIndex((b, k) => k > 0 && b.s > 2 && g.balls[k - 1].color === b.color && g.balls[k - 1].s - b.s < 1.05); assert.ok(i > 0, 'no pair to test with');
  const before = g.balls.length, at = g.pos(g.balls[i]); g.insert(i, { x: at[0], y: at[1], color: g.balls[i].color }, at);
  assert.ok(g.balls.length <= before - 2 && g.events.some((e) => e.type === 'pop'), 'three in a row should clear'); }
{ const g = new Game({ level: 29, seed: 2 }); g.start(); const hp = g.boss.hp; g.strike({ x: 0, y: 12, color: 0 }); assert.ok(g.boss.hp === hp - 1 || g.events.some((e) => e.type === 'boss-block')); }
{ const g = new Game({ level: 5, seed: 2 }); g.start(); for (let i = 0; i < 8; i++) g.strike({ x: 0, y: 12, color: 0 }); assert.strictEqual(g.status, 'won'); assert.ok(g.events.some((e) => e.type === 'boss-dead')); }
{ const g = new Game({ level: 29, seed: 3 }); g.start(); for (let i = 0; i < 80 * 60 && g.status === 'playing'; i++) { g.update(1 / 60); if (g.balls[0] && g.balls[0].s > 10) g.balls.splice(0, g.balls.length - 3); } assert.strictEqual(g.reason, 'TIME UP'); }
{ const a = new Game({ level: 8, seed: 9 }), b = new Game({ level: 8, seed: 9 }); a.start(); b.start(); for (let i = 0; i < 300; i++) { a.update(1 / 60); b.update(1 / 60); } assert.deepStrictEqual(a.balls, b.balls); }
console.log('r-ari engine ok');
