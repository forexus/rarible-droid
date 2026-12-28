// Checks the rules of Trickmaster without a browser: node scripts/test-trickmaster-engine.mjs
import assert from "node:assert/strict";
const B = new URL("../public/games/trickmaster/source/js/", import.meta.url);
const { Sea } = await import(new URL("sea.js", B)); const { Ride, turnName, turnPts, GRAV } = await import(new URL("ride.js", B)); const { Course, STAGES, RUN } = await import(new URL("course.js", B)); const { SETS, TRICKS, SLOT } = await import(new URL("poses.js", B)); const { CHALLENGES, LESSONS } = await import(new URL("goals.js", B)); const { Pilot } = await import(new URL("pilot.js", B));
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }, eq = (a, b, m) => { n++; assert.equal(a, b, m); };
const rnd = Math.random; let sd = 7; Math.random = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
// the trick book is complete
eq(SETS.length, 4); eq(TRICKS.length, 40); eq(new Set(TRICKS.map((t) => t.id)).size, 40); eq(new Set(TRICKS.map((t) => t.name)).size, 40);
for (let i = 0; i < 4; i++) for (const k of ["gn", "gu", "gd", "gl", "gr", "sn", "su", "sd", "sl", "sr"]) ok(SLOT[i][k], `set ${i} ${k}`);
for (const t of TRICKS) { ok(t.pts >= 100 && t.pts <= 700, t.id); ok(t.d >= 0.2 && t.d <= 1.2, t.id); eq(t.h.length, 3); for (const f of [t.l, t.m]) ok(f.length >= 3 && f.every(Number.isFinite), t.id); }
// waves: the surface is steady, higher seas are higher, a rogue wave rises and goes
{ const s = new Sea(); let last = 0; for (const k of [0, 1, 2, 3]) { s.set(k); ok(s.height > last, "sea grows"); last = s.height; for (let i = 0; i < 200; i++) { s.t = i * 0.37; const y = s.at(i * 3.3, -i * 2.1); ok(Number.isFinite(y) && Math.abs(y) < 14); ok(Math.abs(s.at(i * 3.3 + 0.05, -i * 2.1) - y) < 0.4, "no cliffs"); } } s.set(1); s.callRogue(0, 0, 0, 8, 100); let top = 0; for (let i = 0; i < 60 * 30; i++) { s.step(1 / 60); top = Math.max(top, s.rog(0, 0)); } ok(top > 5, "rogue wave arrives"); eq(s.rogue.on, false); }
// names and points of turns
eq(turnName(1, 0, 0), "BACKFLIP"); eq(turnName(-2, 0, 0), "DOUBLE FRONTFLIP"); eq(turnName(0, 1, 2), "CORKSCREW 360"); eq(turnName(1, 0, 3), "RODEO 540"); eq(turnName(-1, 0, 2), "MISTY 360"); eq(turnName(0, 0, 1), "FLAT SPIN 180"); eq(turnName(0, 0, 0), ""); ok(turnPts(2, 0, 0) > 2 * turnPts(1, 0, 0)); ok(turnPts(1, 1, 0) > turnPts(1, 0, 0) + turnPts(0, 1, 0));
// one jump, done by hand on a calm sea
const fly = (vy, act, o = {}) => { const ev = []; const r = new Ride((e, d) => ev.push([e, d])); r.sea.set(0); r.reset(); r.set = o.set || 0; r.vz = 22; for (let i = 0; i < 20; i++) r.step(1 / 60, { x: 0, y: 0, spin: 0, gas: true }); r.launch(); r.vy = vy; for (let i = 0; i < 400; i++) { const c = act(r, i) || {}; r.step(1 / 60, { x: 0, y: 0, spin: 0, gas: true, ...c }); if (!r.air && i > 5) break; } return { r, ev, has: (n) => ev.some(([e]) => e === n), score: ev.filter(([e]) => e === "score").map(([, d]) => d) }; };
{ const j = fly(14, (r) => ({ y: Math.abs(r.fa) < 250 ? -1 : 0 })); eq(j.score[0]?.name.join(), "BACKFLIP"); eq(j.r.stat.flips, 1); ok(j.score[0].grade >= 2); }
{ const j = fly(14, (r) => ({ x: Math.abs(r.ra) < 250 ? 1 : 0 })); eq(j.score[0]?.name.join(), "BARREL ROLL"); }
{ const j = fly(14, (r) => ({ spin: Math.abs(r.sa) < 280 ? 1 : 0 })); eq(j.score[0]?.name.join(), "FLAT SPIN 360"); }
{ const j = fly(13, (r) => ({ spin: Math.abs(r.sa) < 110 ? 1 : 0 })); ok(j.has("revert"), "lands backwards and turns"); eq(j.r.down, 0); }
{ const j = fly(14, (r, i) => { if (i === 5) r.press("g", "n"); if (i === 60) r.release("g"); }, { set: 1 }); eq(j.score[0]?.name.join(), "SUPERMAN"); eq(j.r.stat.tricks.superman, 1); }
{ const j = fly(14, (r, i) => { if (i === 5) r.press("g", "n"); }, { set: 1 }); ok(j.has("wipe"), "holding on too long is a crash"); eq(j.score.length, 0); }
{ const j = fly(4, (r) => ({ y: Math.abs(r.fa) < 150 ? -1 : 0 })); ok(j.has("wipe") || j.score.length === 0, "half a flip does not count"); }
{ const j = fly(15, (r, i) => { if (i === 4) r.press("s", "u"); if (i === 62) r.release("s"); return { x: Math.abs(r.ra) < 250 ? 1 : 0 }; }); eq(j.score[0]?.name.join("+"), "HEELCLICKER+BARREL ROLL"); eq(j.score[0].items.length, 2); }
// W held at take-off is not a frontflip
{ const j = fly(13, () => ({ y: 0 })); ok(!j.score.length); const ev = [], r = new Ride((e, d) => ev.push([e, d])); r.sea.set(0); r.reset(); r.vz = 22; for (let i = 0; i < 20; i++) r.step(1 / 60, { x: 0, y: 1, spin: 0, gas: true }); r.launch(); r.vy = 13; for (let i = 0; i < 300 && (r.air || i < 5); i++) r.step(1 / 60, { x: 0, y: 1, spin: 0, gas: true }); eq(r.stat.flips, 0); eq(r.stat.crash, 0); }
// combos: bank, crash keeps the plain points, repeating pays less, a full chain banks itself
{ const r = new Ride(); r.reset(); r.add(1000, 1, "A"); eq(r.chain.mult, 1); r.add(1000, 2, "B"); eq(r.chain.mult, 2); eq(r.bank(), 4000); eq(r.score, 4000); r.add(1000, 1, "A"); r.add(1000, 1, "B"); r.wipe("tilt"); eq(r.score, 6000); eq(r.chain.pts, 0); r.remount(); for (let i = 0; i < 40 && r.chain.mult < 12; i++) { r.add(10, 2, "x"); if (!r.chain.pts) break; } eq(r.chain.pts, 0, "a full chain is banked"); }
{ const pts = []; const r = new Ride((e, d) => { if (e === "score") pts.push(d.pts); }); r.sea.set(0); r.reset(); for (let k = 0; k < 4; k++) { r.vz = 22; r.launch(); r.vy = 14; for (let i = 0; i < 300 && (r.air || i < 5); i++) r.step(1 / 60, { x: 0, y: Math.abs(r.fa) < 250 ? -1 : 0, spin: 0, gas: true }); } ok(pts.length === 4 && pts[3] < pts[0] * 0.6, "the same trick again and again pays less"); }
// special: double points, ends by itself
{ const r = new Ride(); r.reset(); eq(!!r.special(), false); r.sp = 1; eq(r.special(), true); for (let i = 0; i < 60 * 13; i++) r.step(1 / 60, { x: 0, y: 0, spin: 0, gas: true }); eq(r.spT, 0); ok(r.sp < 0.2); }
// whole runs by the test player: numbers stay sane, the board's limits hold
let best = 0; for (let k = 0; k < 24; k++) { const r = new Ride(), c = new Course(r, (e, o) => { if (e === "ring" && c.take(o) === 2) r.add(3000, 2, "TRICK"); }), p = new Pilot(r, c); c.clear(k + 1); r.reset(); r.set = k % 4; r.sea.set(1); const dt = [1 / 60, 1 / 90, 1 / 62][k % 3]; while (r.t < 125 || r.air) { r.step(dt, p.think(dt)); c.step(dt, { pieces: RUN, rogue: 38, stages: STAGES }); if (r.down > 1.9) r.remount(); if (!(Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.score)) || r.speed > 60 || Math.abs(r.y) > 45) assert.fail(`run ${k} at ${r.t}`); } r.bank(); ok(Number.isSafeInteger(r.score)); eq(r.score % 5, 0); ok(r.score / 125 < 16000 && r.score < 4_000_000, "inside the board's limits"); ok(r.stat.landed > 20); ok(r.stat.bestAir < 7); best = Math.max(best, r.score); }
ok(best > 200_000, "the test player scores");
// challenges and lessons
eq(CHALLENGES.length, 16); eq(new Set(CHALLENGES.map((c) => c.id)).size, 16); for (const c of CHALLENGES) { ok(c.m[0] < c.m[1] && c.m[1] < c.m[2], c.id); ok(c.text(c.m[0]).length > 5); const r = new Ride(); r.reset(); ok(Number.isFinite(c.of({ named: 0, ...r.stat, score: 0 })), c.id); } ok(LESSONS.length >= 10); for (const l of LESSONS) ok(l.h && l.k && l.t && l.ok);
eq(GRAV > 5, true); Math.random = rnd; console.log(`Trickmaster engine: ${n} checks passed, best run of the test player ${best.toLocaleString("en-US")}`);
