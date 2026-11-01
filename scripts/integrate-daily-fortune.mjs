import fs from 'node:fs';import path from 'node:path';import{fileURLToPath}from'node:url';
export function integrate(root,{dry=false}={}){
 const edits=[];function edit(relative,fn){const file=path.join(root,relative);if(!fs.existsSync(file))throw Error('Required current file missing: '+relative+'. Nothing changed. Use README manual integration.');const old=fs.readFileSync(file,'utf8'),next=fn(old);if(next!==old)edits.push({file,relative,old,next});}
 const card='{ href: "/play/daily-fortune", title: "Daily Fortune", copy: "One free spin every 24 hours. 36 prizes. A 10,000-point grand fortune.", poster: "/games/daily-fortune/assets/game-card.jpg", video: "/games/daily-fortune/assets/Daily-Fortune-promo.mp4", webm: "/games/daily-fortune/assets/Daily-Fortune-promo.webm" },';
 edit('src/routes/play/index.tsx',s=>{if(/href\s*:\s*["']\/play\/daily-fortune["']/.test(s))return s;
  const group='<Group title="Rarible Originals" items={originals} />';if(s.split(group).length!==2)throw Error('Cannot safely identify the Originals group. Nothing changed.');
  if(/const\s+dailyQuests\s*=\s*\[/.test(s)){s=s.replace(/(const\s+dailyQuests\s*=\s*\[)/,'$1\n  '+card);if(!s.includes('items={dailyQuests}'))s=s.replace(group,'<Group title="daily quests" items={dailyQuests} />\n          '+group);return s;}
  if(/daily quests/i.test(s))throw Error('An existing Daily Quests section needs manual merging. Nothing changed.');
  if(s.split('const originals = [').length!==2)throw Error('Cannot safely identify catalog arrays. Nothing changed.');
  return s.replace('const originals = [','const dailyQuests = [\n  '+card+'\n] as const;\n\nconst originals = [').replace(group,'<Group title="daily quests" items={dailyQuests} />\n          '+group);
 });
 edit('src/lib/bot-proxy.server.ts',s=>{if(s.includes('POST /v1/games/daily-fortune'))return s;const anchor='const ROUTES = new Set([';if(s.split(anchor).length!==2)throw Error('Unknown current bot-proxy layout. Nothing changed.');return s.replace(anchor,anchor+'\n  "POST /v1/games/daily-fortune",');});
 edit('deploy/bot/rarible_droid.py',s=>{if(s.includes('daily_fortune_http.register('))return s;const matches=[...s.matchAll(/^(\s*)runner = web\.AppRunner\(app\)/gm)];if(matches.length!==1)throw Error('Unknown bot startup layout. Nothing changed.');const m=matches[0],indent=m[1];return s.slice(0,m.index)+indent+'import daily_fortune_http\n'+indent+'daily_fortune_http.register(app, signature_ok, profile_row, supabase)\n'+s.slice(m.index);});
 if(dry){console.log('Validated '+edits.length+' guarded current-file edits. No files changed.');return edits.length;}
 if(!edits.length){console.log('Daily Fortune is already integrated.');return 0;}
 const backup=path.join(root,'artifacts','daily-fortune-before-'+Date.now());for(const e of edits){const b=path.join(backup,e.relative);fs.mkdirSync(path.dirname(b),{recursive:true});fs.writeFileSync(b,e.old);}
 // All guards passed before any existing file is written.
 for(const e of edits)fs.writeFileSync(e.file,e.next);
 console.log('Integrated '+edits.length+' current files. Backup: '+backup);console.log('Apply deploy/supabase/daily-fortune.sql to the bot Supabase project and redeploy the bot before enabling rewards.');return edits.length;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2),i=args.indexOf('--root');try{integrate(path.resolve(i>=0?args[i+1]:process.cwd()),{dry:args.includes('--check')});}catch(e){console.error(e.message);process.exitCode=1;}}
