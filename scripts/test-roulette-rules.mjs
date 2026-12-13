// Checks the roulette table's own copy of the rules (used for drawing, naming bets and the practice
// wheel) against the bot server's rules, which are the ones that pay. Run: node scripts/test-roulette-rules.mjs
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { SPOTS, WIDE, TALL, covers, mult, BET, EURO, PracticeWheel } from '../public/games/droid-roulette/source/js/rules.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const py = `import json, rooms
print(json.dumps({"bet": rooms.BET, "euro": rooms.EURO, "spots": {s: [rooms._mult(s), [n for n in range(37) if rooms._covers(s, n)]] for s in sorted(rooms.SPOTS) if s != "yellow"}}))`;
const server = JSON.parse(execFileSync('python3', ['-c', py], { cwd: path.join(root, 'deploy/bot'), encoding: 'utf8' }));
const fail = (msg) => { console.error('FAIL', msg); process.exit(1); };
if (BET !== server.bet || BET !== 100) fail('the chip is not 100');
if (JSON.stringify(EURO) !== JSON.stringify(server.euro)) fail('wheel order differs');
const mine = Object.keys(SPOTS).sort(), theirs = Object.keys(server.spots);
if (JSON.stringify(mine) !== JSON.stringify(theirs)) fail('spot names differ');
for (const id of mine) {
  const nums = []; for (let n = 0; n <= 36; n++) if (covers(id, n)) nums.push(n);
  if (mult(id) !== server.spots[id][0] || JSON.stringify(nums) !== JSON.stringify(server.spots[id][1])) fail('rule differs for ' + id);
  if (mult(id) * nums.length > 37 || nums.length === 0) fail('odds wrong for ' + id);   // no bet may pay better than the wheel
}
// both printings of the layout: every spot's own centre must pick that spot, and no two spots share a place
for (const lay of [WIDE, TALL]) {
  const seen = new Map();
  for (const p of Object.values(lay.SPOTS)) {
    for (const reach of [0.02, 0.027]) if (lay.spotAt(p.x, p.z, reach) !== p.id) fail(`${lay.tall ? 'tall' : 'wide'} layout: the centre of ${p.id} picks ${lay.spotAt(p.x, p.z, reach)}`);
    const key = p.x.toFixed(4) + '|' + p.z.toFixed(4); if (seen.has(key)) fail(`${p.id} and ${seen.get(key)} share a place`); seen.set(key, p.id);
    if (Math.hypot(Math.abs(p.x - 0.83) > 0 ? Math.max(0, Math.abs(p.x) - 0.83) : 0, p.z) > 0.66) fail(p.id + ' is off the felt');
  }
  if (lay.spotAt(5, 5) !== null) fail('a point off the layout picked a spot');
}
// the practice wheel pays like the server
let t = 0; const w = new PracticeWheel(() => t);
for (const s of ['n8', 'sp-8-11', 'st-7', 'cr-7', 'sx-4', 'd1', 'c2', 'black', 'red', 'n9']) if (!w.act('bet', { spot: s, amount: 100 }).ok) fail('practice bet ' + s);
if (w.act('bet', { spot: 'n8', amount: 100 }).ok || w.act('bet', { spot: 'n10', amount: 50 }).ok) fail('practice wheel took a second chip or a wrong chip');
w.next = 8; t = 21; w.act('state'); t = 32; const v = w.act('state');
if (v.phase !== 'payout' || v.result.won !== 3500 + 1700 + 1100 + 800 + 500 + 200 + 200 + 100 || v.result.back !== 800 || v.points !== 5000 - 1000 + 800 + v.result.won) fail('practice payout ' + JSON.stringify(v.result));
console.log(`ok: ${mine.length} spots, odds and wheel match the server; both layouts pick every spot`);
