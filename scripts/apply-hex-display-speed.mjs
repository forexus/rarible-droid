import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const helpers = `
// HEX_FAST_FEEDBACK_20261026 — visual prediction; authoritative state stays on server.
function beginImmediateSwap(a,b){
  const prediction=globalThis.HexMatchInstant?.predict(state,a,b);
  if(!prediction)return null;
  const p={...prediction,painted:false};
  p.timer=setTimeout(()=>{
    clearTimeout(showSwap.timer);
    for(const i of[a,b])for(const n of gemNodes(board.children[i]))n.style.visibility='';
    clearFloats();
    document.documentElement.classList.toggle('hex-fast-no-motion',!fx);
    for(const i of p.visual)board.children[i]?.classList.add('hex-predicted-pop');
    lastHit=p.cells.slice();p.painted=p.visual.length>0;
    if(p.painted){A.fx('chain',1);burst(p.visual,1);$('note').textContent='Spell cast. Confirming your board…'}
  },fx?70:0);
  return p;
}
function endImmediateSwap(p){
  if(!p)return;
  clearTimeout(p.timer);
  for(const i of p.visual)board.children[i]?.classList.remove('hex-predicted-pop');
  document.documentElement.classList.remove('hex-fast-no-motion');
}
function sameImmediateBlast(p,f){
  return !!(p?.painted&&f?.kind==='blast'&&p.cells.length===(f.cells||[]).length&&p.cells.every(i=>f.cells.includes(i)));
}
`;

function once(value, needle, replacement, label){
  if(value.split(needle).length!==2)throw Error(`Cannot safely locate ${label}. Nothing was written. Merge this focused change into the newer function manually; do not replace it with an older game.js.`);
  return value.replace(needle,replacement);
}

export function plan(root){
  if(!fs.existsSync(path.join(root,'src/components/hex-match-presentation.tsx')))throw Error('Copy src/components/hex-match-presentation.tsx from the update ZIP first. Nothing was written.');
  const locations={route:'src/routes/play/hex-match.tsx',game:'public/games/hex-match/game.js',html:'public/games/hex-match/index.html'};
  const originals=Object.fromEntries(Object.entries(locations).map(([k,p])=>[k,fs.readFileSync(path.join(root,p),'utf8')]));
  const done=[originals.route.includes('<HexMatchPresentation'),originals.game.includes('HEX_FAST_FEEDBACK_20261026'),originals.html.includes('fast-feedback.css')];
  if(done.every(Boolean))return [];
  if(done.some(Boolean))throw Error('Partially applied patch detected. Review the backup/current diff before proceeding. Nothing was written.');
  for(const name of ['instant-match-core.js','fast-feedback.css','page-background.css','assets/hex-page-background.webp','assets/hex-page-background-mobile.webp']){
    if(!fs.existsSync(path.join(root,'public/games/hex-match',name)))throw Error('Copy the update ZIP files into the project first. Missing '+name);
  }
  let route=originals.route;
  route=once(route,'<Shell>','<Shell><HexMatchPresentation />','the Hex & Match Shell');
  const embeds=[...route.matchAll(/src=["'](\/games\/hex-match\/index\.html(?:\?[^"']*)?)["']/g)];
  if(embeds.length!==1)throw Error('The iframe source is no longer a single literal URL. Nothing was written. Merge the helper and bump the current embed URL manually.');
  const embed=new URL(embeds[0][1],'https://local.invalid');
  embed.searchParams.set('display_speed','20261026');
  route=route.replace(embeds[0][0],`src="${embed.pathname+embed.search}"`);
  route='import { HexMatchPresentation } from "@/components/hex-match-presentation";\n'+route;
  let game=originals.game;
  game=once(game,"let preview=null;if(action==='swap'){showSwap(payload.a,payload.b);preview=[payload.a,payload.b]}","let preview=null,instant=null;if(action==='swap'){showSwap(payload.a,payload.b);preview=[payload.a,payload.b];instant=beginImmediateSwap(payload.a,payload.b)}",'current optimistic drag preview');
  game=once(game,'const response=await rpc(action,payload);','const response=await rpc(action,payload);endImmediateSwap(instant);','the server reply');
  game=once(game,"if(frames[0]?.kind==='swap')frames=frames.slice(1)}","if(frames[0]?.kind==='swap')frames=frames.slice(1);if(sameImmediateBlast(instant,frames[0]))frames=frames.slice(1)}",'the existing first-frame deduplication');
  game=once(game,"catch(e){clearTimeout(showSwap.timer);clearFloats();if(state)drawBoard(state);","catch(e){endImmediateSwap(instant);clearTimeout(showSwap.timer);clearFloats();if(state)drawBoard(state);",'the visual rollback on errors');
  game=once(game,'finally{busy=false;hud()}','finally{endImmediateSwap(instant);busy=false;hud()}','the interaction cleanup');
  game=once(game,"!fx?12:f.kind==='blast'?110:f.kind==='fall'?220:60","!fx?0:f.kind==='blast'?45:f.kind==='fall'?110:0",'the cascade animation delays');
  game=once(game,"transform .15s cubic-bezier(.2,.75,.2,1)","transform .065s cubic-bezier(.2,.75,.2,1)",'the drag release animation');
  game=once(game,"clearFloats()},160)","clearFloats()},70)",'the drag float cleanup timer');
  game=once(game,"transform .2s cubic-bezier(.18,.8,.2,1)","transform .08s cubic-bezier(.18,.8,.2,1)",'the falling crystal animation');
  if(!game.trimEnd().endsWith('})();'))throw Error('Game wrapper changed. Nothing was written.');
  game=game.trimEnd().slice(0,-5)+helpers+'\n})();\n';
  new vm.Script(game,{filename:'patched-game.js'}); // Parse only. Never runs a game.
  const revision=crypto.createHash('sha256').update(game).digest('hex').slice(0,12);
  let html=originals.html;
  html=once(html,'</head>','<link rel="stylesheet" href="fast-feedback.css?v=20261026"><script>document.documentElement.classList.toggle("hex-embedded",window.parent!==window);</script></head>','the game head');
  const scripts=[...html.matchAll(/<script\b[^>]*src=["']game\.js(?:\?[^"']*)?["'][^>]*><\/script>/g)];
  if(scripts.length!==1)throw Error('Game entry script changed. Nothing was written.');
  const script=scripts[0][0].replace(/game\.js(?:\?[^"']*)?/,`game.js?v=fast-${revision}`);
  html=html.replace(scripts[0][0],'<script src="instant-match-core.js?v=20261026"></script>'+script);
  return Object.entries({route,game,html}).map(([key,value])=>({relative:locations[key],before:originals[key],after:value}));
}

export function apply(root){
  const changes=plan(root); // Validate EVERY source anchor before any source writes.
  if(!changes.length){console.log('Hex display/speed patch already applied.');return;}
  const backup=path.join(root,'artifacts','hex-before-display-speed-'+Date.now());
  for(const c of changes){const p=path.join(backup,c.relative);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,c.before);}
  for(const c of changes)fs.writeFileSync(path.join(root,c.relative),c.after);
  console.log('Applied focused changes to '+changes.map(c=>c.relative).join(', '));
  console.log('Original source backups: '+backup);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),i=args.indexOf('--root');
  const root=path.resolve(i>=0?args[i+1]:process.cwd());
  try{if(args.includes('--check'))console.log('Validated '+plan(root).length+' focused source edits; nothing written.');else apply(root);}
  catch(e){console.error(e.message);process.exitCode=1;}
}
