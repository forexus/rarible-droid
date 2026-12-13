// node scripts/test-rsnakes-engine.cjs — checks all thirty sectors and plays them with a simple bot.
const assert = require('assert');
// engine.js is a plain browser script; load it the way a page would, with a module object to export into
const holder = { exports: {} };
new Function('module', require('fs').readFileSync(require('path').join(__dirname, '../public/games/r-snakes/engine.js'), 'utf8'))(holder);
const { Game, STAGES, WORLDS, advance, key, same, DIRS } = holder.exports;
assert.strictEqual(STAGES.length, 30); assert.strictEqual(WORLDS.length, 5);
STAGES.forEach((s, i) => { assert.strictEqual(s.world, Math.floor(i / 6)); assert.ok(s.name && s.quota > 0 && s.time > 0); });
// world 1 is the original six sectors, unchanged
assert.deepStrictEqual(STAGES.slice(0, 6).map((s) => [s.type, s.n, s.quota, s.time, s.speed, s.obstacles, s.portals, s.vents, s.drones]),
  [['flat', 16, 8, 100, 3.5, 0, 0, 0, 0], ['flat', 18, 11, 105, 3.8, 1, 0, 0, 0], ['cube', 12, 12, 115, 3.7, 0, 0, 0, 0], ['loop', 14, 13, 115, 4, 0, 0, 0, 0], ['cube', 12, 15, 120, 4.1, 1, 0, 0, 0], ['cube', 14, 18, 130, 4.3, 2, 0, 0, 0]]);

function bot(g) {   // steer toward the nearest energy node, never into something deadly if there is a choice
  const deadly = (c) => { const k = key(c); if (g.obstacles.has(k)) return true; if (g.body.slice(0, -1).some((b) => same(b, c))) return true; const sp = g.special.get(k); if (sp && sp.kind === 'vent' && g.ventState(sp.vent) > 0) return true; return g.drones.some((d) => d.cells.some((x) => same(x, c))); };
  const look = (turn) => { const d = (g.dir + turn + 4) % 4, nx = advance(g.head, d, g.n, g.config.type); if (!nx) return null; let c = nx.cell; const sp = g.special.get(key(c)); if (sp && sp.kind === 'portal') c = sp.to; if (deadly(c)) return null;
    let exits = 0; for (let t = -1; t <= 1; t++) { const n2 = advance(c, (nx.dir + t + 4) % 4, g.n, g.config.type); if (n2 && !deadly(n2.cell)) exits++; } if (!exits) return null;
    const target = g.nearestItem(); const dist = target ? (target.f === c.f ? Math.abs(target.x - c.x) + Math.abs(target.y - c.y) : 40) : 0; return dist; };
  const options = [0, -1, 1].map((t) => [t, look(t)]).filter(([, d]) => d !== null).sort((a, b) => a[1] - b[1]);
  if (options.length && options[0][0] !== 0 && !g.turns.length) g.turn(options[0][0]);
}
let report = [];
for (let level = 0; level < 30; level++) {
  let wins = 0, built = { portals: 0, vents: 0, drones: 0 };
  for (let seed = 1; seed <= 12; seed++) {
    const g = new Game({ level, seed: seed * 7919 + level });
    const cfg = g.config;
    assert.strictEqual(g.portals.length, cfg.portals, `portals L${level + 1}`); assert.strictEqual(g.vents.length, cfg.vents, `vents L${level + 1}`); assert.ok(g.drones.length >= Math.min(1, cfg.drones), `drones L${level + 1}`);
    built.portals += g.portals.length; built.vents += g.vents.length; built.drones += g.drones.length;
    for (const item of g.items.values()) assert.ok(g.reach.has(key(item)) && !g.obstacles.has(key(item)) && !g.special.has(key(item)), 'item on a bad cell');
    assert.ok([...g.items.values()].filter((i) => i.type === 'pellet').length >= 8);
    // nothing is built in the starting lane
    for (let y = 0; y <= 10; y++) for (let dx = -1; dx <= 1; dx++) { const c = { f: 0, x: (g.n >> 1) + dx, y }; assert.ok(!g.obstacles.has(key(c)) && !g.special.has(key(c)) && !g.drones.some((d) => d.cells.some((x) => same(x, c)))); }
    for (const [a, b] of g.portals) { assert.ok(!same(a, b)); for (const c of [a, b]) for (const [dx, dy] of DIRS) assert.ok(!g.obstacles.has(key({ f: c.f, x: c.x + dx, y: c.y + dy })), 'portal next to a barrier'); }
    g.start();
    for (let step = 0; step < 60 * 400 && g.status === 'playing'; step++) { if (g.progress < 0.3) bot(g); g.update(1 / 60); g.events.length = 0; }
    assert.ok(['won', 'lost'].includes(g.status)); assert.ok(Number.isFinite(g.score) && g.score >= 0);
    if (g.status === 'won') wins++;
  }
  report.push(`${String(level + 1).padStart(2)} ${STAGES[level].name.padEnd(18)} ${STAGES[level].type.padEnd(4)} n${STAGES[level].n} q${STAGES[level].quota} v${STAGES[level].speed} | portals ${built.portals / 12} vents ${built.vents / 12} drones ${(built.drones / 12).toFixed(1)} | bot cleared ${wins}/12`);
}
console.log(report.join('\n'));
// a portal carries the head to its twin, and a shield absorbs a drone
{ const g = new Game({ level: 6, seed: 5 }); const [a, b] = g.portals[0]; g.body = [{ f: a.f, x: a.x, y: a.y - 1 }, { f: a.f, x: a.x, y: a.y - 2 }]; g.dir = 0; g.status = 'playing'; g.step(); assert.ok(same(g.head, b), 'portal'); assert.ok(g.events.some((e) => e.type === 'portal')); }
{ const g = new Game({ level: 18, seed: 5 }); const d = g.drones[0], c = d.cells[d.i]; g.shield = 5; g.status = 'playing'; const n = g.drones.length; g.body = [c, c]; assert.ok(g.danger('DRONE COLLISION', d)); assert.strictEqual(g.drones.length, n - 1); g.shield = 0; g.phase = 0; assert.ok(!g.danger('DRONE COLLISION', g.drones[0])); assert.strictEqual(g.status, 'lost'); }
{ const g = new Game({ level: 12, seed: 9 }); const v = g.vents[0]; g.elapsed = 0; const seen = new Set(); for (let t = 0; t < 4.2; t += 0.05) { g.elapsed = t; seen.add(g.ventState(v)); } assert.deepStrictEqual([...seen].sort(), [0, 1, 2]); }
{ const g = new Game({ level: 3, letters: 4, seed: 3 }); assert.strictEqual([...g.items.values()].find((i) => i.type === 'letter').letter, 'B'); }
console.log('engine ok');
