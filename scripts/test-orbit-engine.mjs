// node scripts/test-orbit-engine.mjs — checks the Orbit Rush rules and flies whole runs with a simple pilot.
import assert from 'node:assert';
import { Game, WAVES, WEAPONS, PICKUPS, waveSpec, botInput } from '../public/games/orbit-rush/source/js/engine.js';

// thirty waves, a boss every sixth, five zones
{ const bosses = []; for (let n = 1; n <= WAVES; n++) { const s = waveSpec(n); assert.strictEqual(s.zone, Math.floor((n - 1) / 6)); if (s.boss >= 0) bosses.push(n); } assert.deepStrictEqual(bosses, [6, 12, 18, 24, 30]); assert.ok(waveSpec(30).rocks <= waveSpec(29).rocks); assert.ok(waveSpec(29).speed > waveSpec(1).speed * 2); }
// the field wraps round: a ship flying right comes back on the left
{ const g = new Game({ seed: 1 }); g.start(); g.rocks.length = 0; g.ship.vx = 10; g.ship.a = 0; g.ship.inv = 99; let wrapped = false, last = g.ship.x; for (let i = 0; i < 400; i++) { g.input.thrust = true; g.update(.016); if (g.ship.x < last - 5) wrapped = true; last = g.ship.x; } assert.ok(wrapped); assert.ok(Math.abs(g.ship.x) <= g.w / 2 + .01); }
// a big rock splits in two, twice
{ const g = new Game({ seed: 2 }); g.start(); g.rocks.length = 0; const r = g.addRock(3, { x: 5, y: 0, vx: 0, vy: 0 }); g.damage(r, 99); assert.strictEqual(g.rocks.length, 2); assert.ok(g.rocks.every((x) => x.size === 2)); g.damage(g.rocks[0], 99); assert.strictEqual(g.rocks.length, 3); assert.ok(g.score > 0); }
// every weapon fires and can clear a rock that sits in front of the ship
for (const w of Object.keys(WEAPONS)) for (const level of [1, 3]) {
  const g = new Game({ seed: 3 }); g.start(); g.rocks.length = 0; g.foes.length = 0; g.ship.inv = 99; g.ship.a = 0; g.weapon = w; g.level = level; g.weaponT = 99;
  const r = g.addRock(1, { x: 3.2, y: 0, vx: 0, vy: 0 }); r.vx = r.vy = 0; g.input.fire = true; g.spec.saucerEvery = 0; g.spec.cometEvery = 0;
  for (let i = 0; i < 120 && g.rocks.includes(r); i++) g.update(.016);
  assert.ok(!g.rocks.includes(r), `${w} level ${level} should break the rock`);
}
// picking the same weapon up again makes it stronger; another one swaps
{ const g = new Game({ seed: 4 }); g.start(); g.take({ kind: 'arc', x: 0, y: 0 }); assert.deepStrictEqual([g.weapon, g.level], ['arc', 1]); g.take({ kind: 'arc', x: 0, y: 0 }); g.take({ kind: 'arc', x: 0, y: 0 }); g.take({ kind: 'arc', x: 0, y: 0 }); assert.strictEqual(g.level, 3); g.take({ kind: 'nova', x: 0, y: 0 }); assert.strictEqual(g.weapon, 'nova'); assert.ok(PICKUPS.includes('seeker')); }
// a shield takes a hit, then three hits end the run
{ const g = new Game({ seed: 5 }); g.start(); g.ship.inv = 0; g.ship.shield = 1; g.hurt(); assert.strictEqual(g.lives, 3); for (let i = 0; i < 3; i++) { g.ship.inv = 0; g.ship.alive = true; g.hurt(); } assert.strictEqual(g.status, 'lost'); }
// a bomb hurts everything on the field and clears enemy fire
{ const g = new Game({ seed: 6, wave: 9 }); g.start(); g.eshots.push({ x: 1, y: 1, vx: 0, vy: 0, life: 3, r: .2 }); const before = g.rocks.filter((r) => r.size === 3).length; assert.ok(before > 0); assert.ok(g.bomb()); assert.strictEqual(g.eshots.length, 0); assert.strictEqual(g.rocks.filter((r) => r.size === 3).length, 0); assert.strictEqual(g.bombs, 0); assert.ok(!g.bomb()); }

// whole runs: with the hull locked the pilot must get through all thirty waves and five bosses
function fly(seed, god, wave = 1) {
  const g = new Game({ seed, wave }); g.god = god; g.start(); let t = 0; const seen = new Set(), bosses = new Set(); const at = {};
  while (g.status === 'playing' && t < 3600) {
    const b = botInput(g); Object.assign(g.input, b); if (b.bomb) g.bomb(); g.update(1 / 30); t += 1 / 30;
    for (const e of g.events) { seen.add(e.type); if (e.type === 'boss-dead') bosses.add(e.kind); if (e.type === 'waveclear') at[e.wave] = e.score; } g.events.length = 0;
    for (const list of [g.rocks, g.shots, g.foes, g.eshots, g.drops]) for (const o of list) assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y) && Math.abs(o.x) < g.w && Math.abs(o.y) < g.h);
    assert.ok(g.rocks.length < 140 && g.shots.length < 200 && g.eshots.length < 400, 'too many things on the field');
  }
  return { status: g.status, wave: g.wave, score: g.score, t: Math.round(t), bosses: bosses.size, seen, at, best: g.best };
}
for (const seed of [11, 12]) {
  const r = fly(seed, true); assert.strictEqual(r.status, 'won', JSON.stringify({ ...r, seen: 0, at: 0 })); assert.strictEqual(r.bosses, 5);
  for (const e of ['fire', 'rock', 'foe', 'pickup', 'arc', 'nova', 'explode', 'beam', 'charge', 'berserk', 'comet', 'saucer', 'combo', 'waveclear', 'won']) assert.ok(r.seen.has(e), 'never happened: ' + e);
  console.log(`seed ${seed} hull locked: won in ${r.t}s, score ${r.score}, best combo x${r.best}, score after wave 6/12/18/24/30: ${[6, 12, 18, 24, 30].map((w) => r.at[w]).join(' / ')}`);
}
const real = [21, 22, 23, 24, 25, 26].map((seed) => fly(seed, false));
for (const r of real) assert.ok(['won', 'lost'].includes(r.status));
console.log('pilot with three lives reached waves', real.map((r) => r.wave).join(', '), 'scores', real.map((r) => r.score).join(', '));
console.log('orbit engine ok');
