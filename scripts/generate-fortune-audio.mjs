/** Original editable PCM exports; runtime uses the matching Web Audio score. */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dest=path.join(root,'public/games/daily-fortune/assets/audio'),rate=22050;fs.mkdirSync(dest,{recursive:true});
let seed=721431;const noise=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/2147483648-1;};
function wav(name,duration,notes=[],noiseLevel=0){
  const samples=new Float32Array(Math.ceil(duration*rate));
  for(const[f,start,length,gain,end=f]of notes){for(let i=Math.max(0,Math.floor(start*rate));i<Math.min(samples.length,Math.floor((start+length)*rate));i++){
    const t=i/rate-start,u=t/length,envelope=Math.min(1,t/.008)*Math.pow(1-u,2),phase=2*Math.PI*(f*t+(end-f)*t*t/(2*length));samples[i]+=gain*envelope*(Math.sin(phase)+.18*Math.sin(phase*2));
  }}
  if(noiseLevel)for(let i=0;i<samples.length;i++)samples[i]+=noise()*noiseLevel*Math.pow(1-i/samples.length,3);
  const b=Buffer.alloc(44+samples.length*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples.length*2,40);
  for(let i=0;i<samples.length;i++)b.writeInt16LE(Math.round(Math.max(-.95,Math.min(.95,samples[i]))*32767),44+i*2);
  fs.writeFileSync(path.join(dest,name+'.wav'),b);
}
wav('wheel-tick',.10,[[185,0,.07,.19,95]]);
wav('spin-launch',.7,[[120,0,.45,.27,700],[65,.05,.5,.3,35]],.04);
wav('fortune-win',1.5,[330,440,554,659,880,1108].map((f,i)=>[f,i*.1,.65,.17]));
wav('grand-fortune',2.2,[220,330,440,554,659,880,1108,1320].map((f,i)=>[f,i*.12,1,.18]),.04);
wav('ready-chime',.8,[440,554,880].map((f,i)=>[f,i*.09,.45,.17]));
const notes=[];for(let i=0;i<64;i++){const n=[110,164.81,146.83,130.81,110,196,164.81,130.81][i%8],t=i*.28;notes.push([n,t,.38,.055]);if(i%2===0)notes.push([n*4,t+.03,.35,.02]);if(i%4===0)notes.push([80,t,.2,.18,32]);}wav('fortune-vault-loop',17.92,notes);console.log('Exported six original Daily Fortune WAV assets.');
