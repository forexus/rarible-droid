import {ReactorView} from './renderer.js';import {Engine,COLS,ROWS} from './engine.js';
const canvas=document.querySelector('#output'),c=canvas.getContext('2d'),e=new Engine(721431),view=new ReactorView(document.querySelector('#source'));
view.promo=true;view.centerStage=true;if(view.bloom)view.bloom.strength=.22;
const colors=[1,5,3,6,4,7,2];
for(let y=11;y<ROWS;y++)for(let x=0;x<COLS;x++)if((x+y*3)%5!==0)e.board[y*COLS+x]=colors[(x+y)%7];
e.active={id:1,r:0,x:6,y:6};
let epoch=performance.now(),last=epoch,oldCycle=0;
function paint(elapsed,dt){
  const cycle=Math.floor(elapsed/4);if(cycle!==oldCycle){oldCycle=cycle;view.event({type:'clear',rows:[18],count:1});}
  view.spinOverride=-0.55+elapsed*0.42;
  view.render(e,dt,true);const source=view.fallback?view.canvas:view.renderer.domElement;
  c.fillStyle='#070a0b';c.fillRect(0,0,1280,720);c.drawImage(source,210,-50,1480,860);
  const g=c.createLinearGradient(0,0,1280,0);g.addColorStop(0,'#070a0bf5');g.addColorStop(.4,'#070a0bd8');g.addColorStop(.64,'#070a0b00');c.fillStyle=g;c.fillRect(0,0,1280,720);
  c.fillStyle='#f3ff45';c.font='bold 12px Arial';c.fillText('R A R I B L E   D R O I D   /   O R I G I N A L S',72,148);
  c.fillStyle='#f2f3e9';c.font='900 90px Arial';c.fillText('R-STACK',66,265);c.fillStyle='#f3ff45';c.font='900 47px Arial';c.fillText('FULL CIRCLE.',71,337);c.fillText('PURE PLAY.',71,391);
  c.fillStyle='#b9c5b0';c.font='22px Arial';c.fillText('A new angle on falling blocks.',75,450);
  c.fillStyle='#f3ff45';c.fillRect(75,500,207,48);c.fillStyle='#172009';c.font='bold 12px Arial';c.fillText('ENTER THE ORBIT  ↗',95,529);
  c.fillStyle='#8e9b7e';c.font='10px monospace';c.fillText('ROTATE. DROP. REPEAT. / 360° BLOCK ARCADE',75,662);
}
function draw(now){
  const elapsed=(now-epoch)/1000,dt=Math.min(.05,(now-last)/1000);last=now;
  paint(elapsed,dt);
  requestAnimationFrame(draw);
}
window.paintPromo=(elapsed)=>paint(elapsed,1/24);
window.promoState=()=>({fallback:!!view.fallback,x:view.drum?.position.x,rings:(view.stageRings||[]).map(r=>r.position.x),w:view.width});
requestAnimationFrame(draw);document.querySelector('#export').disabled=false;document.querySelector('#status').textContent=view.fallback?'Compatibility renderer.':'Ready. The export takes eight seconds.';
function link(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.id=name.endsWith('jpg')?'poster':name.endsWith('mp4')?'mp4':'webm';a.textContent=name;document.querySelector('#downloads').append(a);}
async function normalize(blob){
  const b=await blob.arrayBuffer(),v=new DataView(b),u=new Uint8Array(b);let seconds=8;
  function walk(a,z,fn){for(let p=a;p+8<=z;){const n=v.getUint32(p),type=String.fromCharCode(...u.slice(p+4,p+8));if(n<8||p+n>z)break;fn(p,type);if(['moov','trak','mdia','minf','stbl','mvex'].includes(type))walk(p+8,p+n,fn);p+=n;}}
  walk(0,b.byteLength,(p,t)=>{if(t==='mvhd'&&v.getUint8(p+8)===1)seconds=Number(v.getBigUint64(p+32))/v.getUint32(p+28);});
  walk(0,b.byteLength,(p,t)=>{if(t==='mdhd'&&v.getUint8(p+8)===1)v.setBigUint64(p+32,BigInt(Math.round(seconds*v.getUint32(p+28))));});
  return new Blob([b],{type:blob.type});
}
document.querySelector('#export').onclick=async()=>{
  const button=document.querySelector('#export');button.disabled=true;epoch=performance.now();oldCycle=-1;
  await new Promise(r=>canvas.toBlob(b=>{link(b,'game-card.jpg');r();},'image/jpeg',.95));
  const stream=canvas.captureStream(30);try{
    const formats=['video/webm;codecs=vp9','video/mp4;codecs=avc1.42001f'].filter(t=>MediaRecorder.isTypeSupported(t));
    if(!formats.length)throw Error('This browser has no supported video recorder.');
    await Promise.all(formats.map(type=>new Promise((resolve,reject)=>{
      const recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:3600000}),chunks=[];
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=reject;
      recorder.onstop=async()=>{let blob=new Blob(chunks,{type});if(type.includes('mp4'))blob=await normalize(blob);link(blob,type.includes('mp4')?'R-Stack-promo.mp4':'R-Stack-promo.webm');resolve();};
      recorder.start();setTimeout(()=>recorder.stop(),8000);
    })));
    document.querySelector('#status').textContent='Complete. Promo videos and poster ready.';
  }catch(error){document.querySelector('#status').textContent='Export failed: '+error.message;}finally{stream.getTracks().forEach(t=>t.stop());button.disabled=false;}
};
