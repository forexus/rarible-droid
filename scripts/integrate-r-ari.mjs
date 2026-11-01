import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function integrate(root,{dry=false}={}){
  const target=path.join(root,'src/routes/play/index.tsx');
  const source=fs.readFileSync(target,'utf8');
  if(/href\s*:\s*["']\/play\/r-ari["']/.test(source)){console.log('R-Ari catalog card already exists.');return false;}
  const matches=[...source.matchAll(/const\s+originals\s*=\s*\[/g)];
  if(matches.length!==1)throw Error('Cannot identify the current Rarible Originals array safely. Nothing changed. Add the supplied card to the current Originals section manually.');
  const card='\n  { href: "/play/r-ari", title: "R-Ari", copy: "Aim true. Break the chain. A golden frog guards the marble temple.", poster: "/games/r-ari/assets/game-card.jpg", video: "/games/r-ari/assets/R-Ari-promo.mp4", webm: "/games/r-ari/assets/R-Ari-promo.webm" },';
  const at=matches[0].index+matches[0][0].length,next=source.slice(0,at)+card+source.slice(at);
  if(dry){console.log('Validated one catalog insertion. No existing files changed.');return true;}
  const backup=path.join(root,'artifacts','r-ari-before-'+Date.now());fs.mkdirSync(backup,{recursive:true});fs.writeFileSync(path.join(backup,'play-index.tsx'),source);fs.writeFileSync(target,next);
  console.log('Added R-Ari under Rarible Originals. Backup: '+backup);return true;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),n=args.indexOf('--root'),root=path.resolve(n>=0?args[n+1]:process.cwd());
  try{integrate(root,{dry:args.includes('--check')});}catch(e){console.error(e.message);process.exitCode=1;}
}
