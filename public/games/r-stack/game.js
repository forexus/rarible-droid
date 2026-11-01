import {Engine,COLS,ROWS,COLORS,SHAPES,NAMES,wrap} from './engine.js';
import {ReactorView} from './renderer.js';
import {Sound} from './audio.js';
const $=id=>document.getElementById(id),embedded=window.parent!==window;
const sound=new Sound();let engine=new Engine(),mode='marathon',view,previous=performance.now(),hudAt=0,queueKey='',feedbackTimer,toastTimer,dialogType='',returnPaused=false,frameSlow=0,runId=0,sentPoints=-1;
let effects=!matchMedia('(prefers-reduced-motion:reduce)').matches,muted=false;const held=new Map();
try{muted=localStorage.getItem('r-stack-muted')==='1';effects=localStorage.getItem('r-stack-effects')==='0'?false:effects;}catch{}
const demo=new Engine(847212);for(let y=14;y<ROWS;y++)for(let x=0;x<COLS;x++){if((x*3+y*5)%7<4&&(y>16||x%4<2))demo.board[y*COLS+x]=1+(x+y)%7;}demo.active={id:3,r:0,x:4,y:7};demo.column=4;
function toast(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3600);}
view=new ReactorView($('scene'),{onFallback:message=>{toast(message);if(['playing','clearing'].includes(engine.phase)&&!engine.paused){pause(true);$('dialog-copy').textContent=message;}}});view.setEffects(effects);
$('quality-label').textContent=view.fallback?'COMPATIBILITY VIEW':'REAL-TIME 3D';$('effects').textContent=effects?'FX / FULL':'FX / LITE';$('effects').setAttribute('aria-pressed',String(effects));
function best(){try{return Number(localStorage.getItem('r-stack-best-'+mode))||0;}catch{return 0;}}
function saveBest(){const previousBest=best();if(engine.score>previousBest)try{localStorage.setItem('r-stack-best-'+mode,String(engine.score));}catch{}return engine.score>previousBest;}
function post(message){if(embedded)parent.postMessage(message,location.origin);}
function publishScore(final=false){
  const score=engine.score|0,points=Math.min(400,Math.floor(score/100));
  if(!final&&points===sentPoints)return;
  sentPoints=points;
  post({channel:'r-stack-score',version:1,run:runId,score,points,rings:engine.rings|0,level:engine.level|0,mode,final});
}
function status(){post({channel:'r-stack-status',phase:engine.phase,paused:engine.paused,active:['playing','clearing'].includes(engine.phase)});}
function clearInputs(){held.clear();engine.soft=false;for(const b of document.querySelectorAll('[data-command]'))b.classList.remove('pressed');}
function command(name,pressed=true){
  if(!pressed){held.delete(name);if(name==='soft')engine.soft=false;return;}
  if(!engine.playable()||!$('dialog').hidden)return;
  if(name==='left'||name==='right'){if(held.has(name))return;engine.turn(name==='left'?-1:1);held.set(name,{at:performance.now()+150});}
  else if(name==='soft'){engine.soft=true;}
  else if(name==='rotate')engine.rotate(1);
  else if(name==='rotate-ccw')engine.rotate(-1);
  else if(name==='drop')engine.hardDrop();
  else if(name==='hold')engine.hold();
  updateHud();
}
function closeDialog(){dialogType='';$('dialog').hidden=true;}
function showDialog(type){
  dialogType=type;clearInputs();$('dialog').hidden=false;$('end-stats').innerHTML='';$('dialog-secondary').hidden=false;
  if(type==='pause'){$('dialog-kicker').textContent='REACTOR STANDBY';$('dialog-title').textContent='Take a breath.';$('dialog-copy').textContent='Your drum is waiting. Come back when the next move feels right.';$('dialog-main').textContent='BACK TO THE LOOP ↗';$('dialog-secondary').textContent='END RUN';}
  if(type==='help'){
    $('dialog-kicker').textContent='THE R-STACK PLAYBOOK';$('dialog-title').textContent='Think in circles.';$('dialog-copy').textContent='Rotate the cylinder beneath the falling shape. Complete an unbroken ring of 24 cells to clear it. The seam connects both sides.';
    $('end-stats').innerHTML='<img class="help-art" src="assets/key-art.webp" alt="Illustrated circular reactor with blocks wrapping around its surface"><div class="help-lines"><b>← / → or swipe:</b> turn the drum.<br><b>↑ / X:</b> rotate the block. <b>Z:</b> rotate back.<br><b>↓:</b> soft drop. <b>Space:</b> hard drop.<br><b>C / Shift:</b> hold a shape once per drop.<br><b>P / Escape:</b> pause. <b>360° Map:</b> see the back.<br><br>Clear multiple rings for bigger scores. Keep a chain going for combo bonuses. Ten rings raise the speed. Pieces may wrap across the map seam.</div>';
    $('dialog-main').textContent='GOT IT ↗';$('dialog-secondary').hidden=true;
  }
  if(type==='end'){
    const won=engine.phase==='won',record=saveBest();$('dialog-kicker').textContent=won?'20 RINGS. ONE CLEAN REACTOR.':record?'NEW PERSONAL BEST':'RUN COMPLETE';$('dialog-title').textContent=won?'Full circle.':'One more orbit?';$('dialog-copy').textContent=won?'The sprint is yours. Find a faster line around the drum.':'A new bag of shapes. A fresh angle. Your next run starts here.';
    $('end-stats').innerHTML=`<div class="end-grid"><div><label>SCORE</label><b>${engine.score.toLocaleString()}</b></div><div><label>RINGS</label><b>${engine.rings}</b></div><div><label>TIME</label><b>${time(engine.elapsed)}</b></div></div>`;
    $('dialog-main').textContent='PLAY AGAIN ↗';$('dialog-secondary').textContent='CHOOSE MODE';
  }
  $('dialog-main').focus({preventScroll:true});
}
function pause(value=!engine.paused){if(!engine.pause(value))return;clearInputs();if(value){sound.suspend();showDialog('pause');}else{closeDialog();sound.resume();}status();}
function start(){
  mode=document.querySelector('[data-mode].chosen')?.dataset.mode||mode;
  const seed=crypto.getRandomValues?crypto.getRandomValues(new Uint32Array(1))[0]:Date.now();
  engine=new Engine(seed,mode);engine.start();runId++;sentPoints=-1;queueKey='';closeDialog();clearInputs();clearTimeout(feedbackTimer);$('feedback').classList.remove('show');$('accessible-state').textContent='New '+mode+' run started.';document.body.dataset.phase='playing';$('menu').hidden=true;
  $('map-panel').classList.remove('open');$('map-toggle').setAttribute('aria-expanded','false');
  if(!muted)sound.enable(true).then(on=>{$('sound').textContent=on?'SOUND ON':'SOUND OFF';$('sound').setAttribute('aria-pressed',String(on));}).catch(()=>toast('Tap Sound to enable audio.'));
  sound.resume();$('pause').disabled=false;updateHud();status();
}
function title(){clearInputs();engine=new Engine();queueKey='';closeDialog();document.body.dataset.phase='ready';$('menu').hidden=false;$('pause').disabled=true;status();$('start').focus({preventScroll:true});}
function time(ms){const s=Math.floor(ms/1000);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
function drawPiece(canvas,id){
  const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;c.clearRect(0,0,w,h);if(!id)return;
  const cells=SHAPES[id][0],xs=cells.map(p=>p[0]),ys=cells.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),bw=Math.max(...xs)-minX+1,bh=Math.max(...ys)-minY+1,s=Math.min(22,(w-16)/bw,(h-8)/bh),ox=(w-bw*s)/2,oy=(h-bh*s)/2;
  for(const[x,y]of cells){const px=ox+(x-minX)*s+1,py=oy+(y-minY)*s+1;c.fillStyle=COLORS[id];c.fillRect(px,py,s-3,s-3);c.fillStyle='#ffffff77';c.fillRect(px+1,py+1,s-5,2);c.fillStyle='#00000044';c.fillRect(px+1,py+s-7,s-5,3);}
}
function updateHud(){
  $('score').textContent=String(engine.score).padStart(6,'0');$('rings').textContent=String(engine.rings).padStart(2,'0');$('level').textContent=String(engine.level).padStart(2,'0');$('best').textContent=Math.max(best(),engine.score).toLocaleString();$('clock').textContent=time(engine.elapsed);
  $('mode-label').textContent=mode==='sprint'?`${Math.min(20,engine.rings)}/20 SPRINT`:mode==='relaxed'?'RELAXED':'MARATHON';
  $('sector').textContent=engine.paused?'REACTOR ON HOLD':engine.phase==='over'?'REACTOR FULL':engine.phase==='won'?'SPRINT COMPLETE':'REACTOR ONLINE';
  const key=engine.queue.join(',')+'|'+engine.holdId;if(key!==queueKey){queueKey=key;$('queue').replaceChildren();for(const id of engine.queue){const canvas=document.createElement('canvas');canvas.width=120;canvas.height=48;canvas.setAttribute('aria-label','Next '+NAMES[id]+' block');drawPiece(canvas,id);$('queue').append(canvas);}drawPiece($('hold-preview'),engine.holdId);}
  $('hold').disabled=engine.held||!engine.playable();$('hold-note').textContent=engine.held?'NEXT DROP TO RECHARGE':'SAVE A SHAPE';
  for(const b of document.querySelectorAll('[data-command]'))b.disabled=!engine.playable();
  $('pause').textContent=engine.paused?'▶':'Ⅱ';
  $('pause').disabled=!['playing','clearing'].includes(engine.phase);
}
function map(){
  const canvas=$('map'),c=canvas.getContext('2d'),cw=canvas.width/COLS,ch=canvas.height/ROWS;c.clearRect(0,0,canvas.width,canvas.height);c.fillStyle='#080d0b';c.fillRect(0,0,canvas.width,canvas.height);
  for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){const id=engine.board[y*COLS+x];c.fillStyle=id?COLORS[id]:'#283024';c.globalAlpha=id?.85:.4;c.fillRect(x*cw+1,y*ch+1,cw-2,ch-2);}c.globalAlpha=1;
  if(engine.active){for(const p of engine.cells({...engine.active,y:engine.ghostY()})){if(p.y<0)continue;c.strokeStyle='#dfff8488';c.lineWidth=1;c.strokeRect(p.x*cw+2,p.y*ch+2,cw-4,ch-4);}for(const p of engine.cells()){if(p.y<0)continue;c.fillStyle=COLORS[p.id];c.fillRect(p.x*cw+1,p.y*ch+1,cw-2,ch-2);c.strokeStyle='#ffffff';c.strokeRect(p.x*cw+2,p.y*ch+2,cw-4,ch-4);}}
  for(let n=0;n<3;n++){c.fillStyle='#f3ff45';c.fillRect(wrap(engine.column+n)*cw,0,cw-1,2);}
}
function feedback(main,sub=''){$('feedback').replaceChildren(document.createTextNode(main));if(sub){const small=document.createElement('small');small.textContent=sub;$('feedback').append(small);}$('feedback').classList.add('show');clearTimeout(feedbackTimer);feedbackTimer=setTimeout(()=>$('feedback').classList.remove('show'),1400);}
function handleEvents(){
  for(const event of engine.drain()){
    view.event(event);sound.fx(event.type,event);
    if(event.type==='clear'){
      const label=event.spin?'SPIRAL SPIN':event.count===4?'ORBITAL FOUR':event.count===3?'TRIPLE RING':event.count===2?'DOUBLE RING':'RING CLEAR';
      feedback(label,`+${event.award.toLocaleString()}${event.b2b?' · BACK TO BACK':event.combo>0?' · CHAIN '+(event.combo+1):''}`);
      if(effects&&!matchMedia('(prefers-reduced-motion:reduce)').matches){$('impact').classList.remove('flash');void $('impact').offsetWidth;$('impact').classList.add('flash');}
      if(event.levelUp){sound.fx('level');toast('LEVEL '+event.level+' · THE REACTOR IS PICKING UP.');}
    }
    if(event.type==='lock')$('accessible-state').textContent=`Piece locked. Score ${engine.score}. ${engine.rings} rings. Level ${engine.level}.`;
    if(event.type==='end'){
      if(event.won)sound.fx('win');showDialog('end');document.body.dataset.phase=engine.phase;clearInputs();
      post({channel:'r-stack-run-end',version:1,run:runId,...event});
      publishScore(true);
    }
  }
}
function frame(now){
  const dt=Math.min(100,now-previous);previous=now;
  for(const[name,data]of held){if(now>=data.at){if(engine.playable())engine.turn(name==='left'?-1:1);data.at=now+55;}}
  engine.tick(dt);handleEvents();view.render(engine.phase==='ready'?demo:engine,dt/1000,engine.phase==='ready');
  if(now-hudAt>100){updateHud();map();hudAt=now;status();if(['playing','clearing','over','won'].includes(engine.phase))publishScore(engine.phase==='over'||engine.phase==='won');}
  if(dt>38&&engine.phase==='playing'&&!view.fallback){frameSlow++;if(frameSlow===100&&view.bloom.enabled){view.bloom.enabled=false;$('quality-label').textContent='BALANCED 3D';}}else frameSlow=Math.max(0,frameSlow-1);
  requestAnimationFrame(frame);
}
$('start').onclick=start;$('pause').onclick=()=>pause();$('hold').onclick=()=>command('hold');
$('how').onclick=()=>{returnPaused=engine.paused;engine.pause(true);clearInputs();sound.suspend();showDialog('help');status();};
$('dialog-main').onclick=()=>{const type=dialogType;if(type==='end')start();else if(type==='pause')pause(false);else{closeDialog();if(!returnPaused){engine.pause(false);sound.resume();}status();}};
$('dialog-secondary').onclick=()=>{if(dialogType==='pause'){engine.finish('over');engine.paused=false;handleEvents();status();}else title();};
$('sound').onclick=async()=>{muted=!muted;try{const on=await sound.enable(!muted);$('sound').textContent=on?'SOUND ON':'SOUND OFF';$('sound').setAttribute('aria-pressed',String(on));localStorage.setItem('r-stack-muted',muted?'1':'0');}catch{toast('Sound is unavailable in this browser session.');}};
$('effects').onclick=()=>{effects=!effects;view.setEffects(effects);$('effects').textContent=effects?'FX / FULL':'FX / LITE';$('effects').setAttribute('aria-pressed',String(effects));try{localStorage.setItem('r-stack-effects',effects?'1':'0');}catch{}};
$('camera').onclick=()=>{view.high=!view.high;$('camera').textContent=view.high?'VIEW ◈':'VIEW ◇';};
$('map-toggle').onclick=()=>{const open=$('map-panel').classList.toggle('open');$('map-toggle').setAttribute('aria-expanded',String(open));};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;for(const el of document.querySelectorAll('[data-mode]')){el.classList.toggle('chosen',el===b);el.setAttribute('aria-pressed',String(el===b));}$('mode-copy').textContent={marathon:'Endless rings. Rising speed. Find your rhythm.',sprint:'Clear 20 rings. Race the clock. Own the orbit.',relaxed:'A slower drum. More room to think. Same good shapes.'}[mode];};
for(const b of document.querySelectorAll('[data-command]')){
  const name=b.dataset.command;
  b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture?.(e.pointerId);b.classList.add('pressed');command(name,true);};
  const release=()=>{b.classList.remove('pressed');command(name,false);};b.onpointerup=release;b.onpointercancel=release;b.onlostpointercapture=release;b.onclick=e=>{if(e.detail===0){command(name,true);command(name,false);}};
}
const keys={ArrowLeft:'left',a:'left',A:'left',ArrowRight:'right',d:'right',D:'right',ArrowDown:'soft',s:'soft',S:'soft',ArrowUp:'rotate',x:'rotate',X:'rotate',z:'rotate-ccw',Z:'rotate-ccw',' ':'drop',c:'hold',C:'hold',Shift:'hold'};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'||e.key==='p'||e.key==='P'){e.preventDefault();if(dialogType==='help')$('dialog-main').click();else if(dialogType==='pause')pause(false);else if(!dialogType)pause(true);return;}
  if(e.key==='Tab'&&!$('dialog').hidden){const first=$('dialog-main'),last=$('dialog-secondary').hidden?first:$('dialog-secondary');if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}return;}
  if(keys[e.key]&&engine.playable()&&!dialogType){e.preventDefault();if(!e.repeat)command(keys[e.key],true);}
});
document.addEventListener('keyup',e=>{if(keys[e.key]){if(engine.playable())e.preventDefault();command(keys[e.key],false);}});
let drag=null;const scene=$('scene');scene.onpointerdown=e=>{if(engine.playable()){drag={x:e.clientX,y:e.clientY,last:e.clientX,moved:0};scene.setPointerCapture?.(e.pointerId);}};
scene.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag.last;if(Math.abs(e.clientY-drag.y)>Math.abs(e.clientX-drag.x)+12)return;if(Math.abs(dx)>24){engine.turn(dx<0?-1:1);drag.last=e.clientX;drag.moved++;}};
scene.onpointerup=e=>{if(drag&&!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<10)command('rotate');drag=null;};scene.onpointercancel=()=>{drag=null;};
scene.addEventListener('contextmenu',e=>e.preventDefault());
window.addEventListener('message',e=>{if(!embedded||e.origin!==location.origin||e.source!==parent||e.data?.channel!=='r-stack-control')return;const name=e.data.command;if(['left','right','soft','rotate','rotate-ccw','drop','hold'].includes(name))command(name,e.data.pressed!==false);else if(name==='pause')pause();});
window.addEventListener('blur',()=>{clearInputs();if(!embedded&&['playing','clearing'].includes(engine.phase)&&!engine.paused)pause(true);});
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearInputs();if(['playing','clearing'].includes(engine.phase)&&!engine.paused)pause(true);sound.suspend();}});
$('pause').disabled=true;updateHud();status();requestAnimationFrame(frame);
