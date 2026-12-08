import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {plan,apply} from '../scripts/apply-hex-display-speed.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const context={};vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root,'public/games/hex-match/instant-match-core.js'),'utf8'),context);
const fixtures=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/predictions.json'),'utf8'));
for(const f of fixtures){
  const before=JSON.stringify(f.state),result=context.HexMatchInstant.predict(f.state,f.a,f.b);
  assert(result,f.label);assert.deepEqual(Array.from(result.cells),f.cells,f.label);
  assert.equal(JSON.stringify(f.state),before,'visual prediction must never mutate saved state');
}
assert.equal(context.HexMatchInstant.predict(fixtures[0].state,0,63),null);

const artifacts=path.join(root,'artifacts');fs.mkdirSync(artifacts,{recursive:true});
const testRoot=fs.mkdtempSync(path.join(artifacts,'merge-test-'));
for(const folder of['src/routes/play','src/components','public/games/hex-match/assets'])fs.mkdirSync(path.join(testRoot,folder),{recursive:true});
fs.copyFileSync(path.join(root,'src/components/hex-match-presentation.tsx'),path.join(testRoot,'src/components/hex-match-presentation.tsx'));
for(const name of['instant-match-core.js','page-background.css','fast-feedback.css','assets/hex-page-background.webp','assets/hex-page-background-mobile.webp'])fs.copyFileSync(path.join(root,'public/games/hex-match',name),path.join(testRoot,'public/games/hex-match',name));
const route='// Existing Grok changes must survive.\nfunction Game(){return <iframe src="/games/hex-match/index.html?existing=1" />}\nfunction Page(){ return <Shell><p>Current content</p><NeedLink><Game /></NeedLink></Shell>; }';
fs.writeFileSync(path.join(testRoot,'src/routes/play/hex-match.tsx'),route);
const baseline=fs.readFileSync(path.join(root,'tests/fixtures/game-v11.txt'),'utf8');
fs.writeFileSync(path.join(testRoot,'public/games/hex-match/game.js'),baseline);
fs.copyFileSync(path.join(root,'tests/fixtures/index-v8.txt'),path.join(testRoot,'public/games/hex-match/index.html'));
const edits=plan(testRoot);assert.equal(edits.length,3);
const updated=edits.find(c=>c.relative.endsWith('game.js')).after;
for(const line of baseline.split(/\r?\n/)){
  if(!line||['function showSwap','function dropGem','async function perform'].some(x=>line.startsWith(x)))continue;
  assert(updated.includes(line),'Unrelated live behavior changed: '+line.slice(0,70));
}
assert(edits[0].after.includes('Existing Grok changes must survive.'));
assert(edits[0].after.includes('existing=1&display_speed=20261026'),'Preserve existing embed parameters and invalidate stale HTML');
new vm.Script(updated);
// A future source change fails validation before any source files are written.
const target=path.join(testRoot,'public/games/hex-match/game.js');
fs.writeFileSync(target,baseline.replace('let preview=null;','let futurePreview=null;'));
assert.throws(()=>plan(testRoot),/Nothing was written/);
assert.equal(fs.readFileSync(path.join(testRoot,'src/routes/play/hex-match.tsx'),'utf8'),route);
fs.writeFileSync(target,baseline);apply(testRoot);
assert.equal(plan(testRoot).length,0,'Reapplying must be a no-op');
assert(fs.existsSync(path.join(testRoot,'artifacts')),'Original source must be backed up');
console.log(`PASS: ${fixtures.length} authoritative prediction fixtures; non-mutating state, invalid move guard, syntax, preserved Grok behavior, safe merge failure, backups and idempotence.`);
