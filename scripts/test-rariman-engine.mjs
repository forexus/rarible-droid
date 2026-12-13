// node scripts/test-rariman-engine.mjs — checks the 30 Rariman mazes and the rules, and plays whole runs with a simple pilot.
import assert from 'node:assert';
import { Game, LEVELS, SIZES, DIRS, makeMaze, tuning, zoneOf, botPlay } from '../public/games/rariman/source/js/engine.js';

// thirty mazes: the right size, the same on both sides, every corridor reachable, no dead ends, all different
const seenMazes = new Set();
for (let level = 1; level <= LEVELS; level++) {
  const m = makeMaze(level), [w, h] = SIZES[zoneOf(level)], at = (x, y) => m.cells[y * m.w + x];
  assert.deepStrictEqual([m.w, m.h], [w, h]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) assert.strictEqual(at(x, y), at(w - 1 - x, y), `maze ${level} is not the same on both sides`);
  const free = (x, y) => (m.tunnels.includes(y) && (x < 0 || x >= w)) || (x >= 0 && x < w && y >= 0 && y < h && !at(x, y)), wrap = (x) => (x < 0 ? w - 1 : x >= w ? 0 : x);
  let floor = 0; const seen = new Set([m.start.x + ',' + m.start.y]), queue = [[m.start.x, m.start.y]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (at(x, y)) continue; floor++; const ways = DIRS.filter(([dx, dy]) => free(x + dx, y + dy)).length; assert.ok(ways >= 2, `maze ${level} has a dead end at ${x},${y}`); if (y === 0 || y === h - 1) assert.fail('hole in the top or bottom wall'); if ((x === 0 || x === w - 1)) assert.ok(m.tunnels.includes(y)); }
  while (queue.length) { const [x, y] = queue.pop(); for (const [dx, dy] of DIRS) { if (!free(x + dx, y + dy)) continue; const k = wrap(x + dx) + ',' + (y + dy); if (!seen.has(k)) { seen.add(k); queue.push([wrap(x + dx), y + dy]); } } }
  assert.strictEqual(seen.size, floor, `maze ${level}: some corridor cannot be reached`);
  for (const c of [m.start, m.pad, ...m.cores]) assert.strictEqual(at(c.x, c.y), 0, `maze ${level}: a start, pad or core sits in a wall`);
  assert.ok(m.tunnels.length >= 1 && floor > 60);
  const key = Array.from(m.cells).join(''); assert.ok(!seenMazes.has(key), `maze ${level} is a copy of another`); seenMazes.add(key);
  assert.strictEqual(key, Array.from(makeMaze(level).cells).join(''), 'a maze must come out the same every time');
}
assert.ok(tuning(30).bot > tuning(1).bot && tuning(30).fright < tuning(1).fright && tuning(30).bots === 6 && tuning(1).storm === 0 && tuning(7).storm > 0);

const ready = (level = 1, seed = 5) => { const g = new Game({ seed, level }); g.start(); g.update(2.3); g.events.length = 0; assert.strictEqual(g.phase, 'play'); return g; };
// moving: the player follows the corridors and collects bits
{ const g = ready(); const before = g.dotsLeft, way = DIRS.find(([dx, dy]) => g.free(g.player.x + dx, g.player.y + dy)); g.setDir(way[0], way[1]); for (let i = 0; i < 20; i++) g.update(.05); assert.ok(g.dotsLeft < before && g.score > 0); }
// a tunnel leads off one side and back in on the other
{ const g = ready(3); for (const b of g.bots) b.t = 99; const y = g.maze.tunnels[0]; Object.assign(g.player, { x: 1, y, dx: -1, dy: 0, p: 0 }); g.setDir(-1, 0); for (let i = 0; i < 12; i++) g.update(.05); assert.ok(g.player.x > g.maze.w / 2, 'the player should come out on the far side'); }
// a core turns the bots, and a turned bot can be knocked offline; its core flies home and it comes back
{ const g = ready(); for (const b of g.bots) { b.state = 'out'; b.t = 0; } const c = g.maze.cores[0]; g.eat(c.x, c.y); assert.ok(g.bots.every((b) => b.state === 'fright')); const b = g.bots[0]; Object.assign(b, { x: g.player.x, y: g.player.y, p: 0 }); const s = g.score; g.update(.02); assert.strictEqual(b.state, 'eyes'); assert.ok(g.score >= s + 200); for (let i = 0; i < 400 && b.state === 'eyes'; i++) g.update(.05); assert.strictEqual(b.state, 'pen'); }
// a bot ends a life, unless the player hops over it or has a shield
{ const g = ready(); const b = g.bots[0]; Object.assign(b, { state: 'out', x: g.player.x, y: g.player.y, p: 0 }); g.update(.02); assert.strictEqual(g.phase, 'dying'); assert.strictEqual(g.lives, 2);
  const h = ready(); assert.ok(h.hop()); Object.assign(h.bots[0], { state: 'out', x: h.player.x, y: h.player.y, p: 0 }); h.update(.02); assert.strictEqual(h.phase, 'play'); assert.ok(!h.hop(), 'the hop needs time to recharge');
  const s = ready(); s.player.shield = 1; Object.assign(s.bots[0], { state: 'out', x: s.player.x, y: s.player.y, p: 0 }); s.update(.02); assert.strictEqual(s.phase, 'play'); assert.strictEqual(s.player.shield, 0); assert.strictEqual(s.bots[0].state, 'stun'); }
// pickups: lightning knocks out every bot in reach, freeze stops them
{ const g = ready(); for (const b of g.bots) { b.state = 'out'; b.x = g.player.x; b.y = g.player.y - 2; } g.take('bolt', 1, 1); assert.ok(g.bots.every((b) => b.state === 'eyes')); assert.ok(g.events.some((e) => e.type === 'bolt' && e.hits.length === g.bots.length));
  const f = ready(); for (const b of f.bots) b.state = 'out'; f.take('freeze', 1, 1); assert.ok(f.bots.every((b) => b.state === 'stun')); }
// a storm strike is marked first, then ends a life if you stand on it
{ const g = ready(8); for (const b of g.bots) b.t = 99; g.strikes.push({ x: g.player.x, y: g.player.y, t: .1 }); g.update(.2); assert.strictEqual(g.phase, 'dying'); }
// three lives
{ const g = ready(); for (let i = 0; i < 3; i++) { for (let k = 0; k < 200 && g.phase !== 'play' && g.status === 'playing'; k++) g.update(.05); if (g.status !== 'playing') break; g.die('bot'); } for (let k = 0; k < 60; k++) g.update(.05); assert.strictEqual(g.status, 'lost'); }

// whole runs with the pilot: with the hull locked it must clear all thirty mazes
function run(seed, god, level = 1) {
  const g = new Game({ seed, level }); g.god = god; g.start(); let t = 0; const seen = new Set(), at = {};
  while (g.status === 'playing' && t < 5400) { botPlay(g); g.update(1 / 30); t += 1 / 30; for (const e of g.events) { seen.add(e.type); if (e.type === 'clear') at[e.level] = e.score; } g.events.length = 0; }
  return { status: g.status, level: g.level, score: g.score, t: Math.round(t), seen, at };
}
for (const seed of [11, 12]) {
  const r = run(seed, true); assert.strictEqual(r.status, 'won', JSON.stringify({ ...r, seen: 0, at: 0 }));
  for (const e of ['dot', 'core', 'knock', 'home', 'pickup', 'bolt', 'freeze', 'warn', 'strike', 'clear', 'level', 'won']) assert.ok(r.seen.has(e), 'never happened: ' + e);
  console.log(`seed ${seed} hull locked: all 30 mazes in ${r.t}s, score ${r.score}; after maze 6/12/18/24/30: ${[6, 12, 18, 24, 30].map((l) => r.at[l]).join(' / ')}`);
}
const real = [21, 22, 23, 24, 25, 26].map((seed) => run(seed, false));
for (const r of real) assert.ok(['won', 'lost'].includes(r.status));
console.log('pilot with three lives reached mazes', real.map((r) => r.level).join(', '), 'scores', real.map((r) => r.score).join(', '));
console.log('rariman engine ok');
