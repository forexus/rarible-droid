/** Original editable PCM exports; runtime uses the matching Web Audio score. */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dest=path.join(root,'public/games/r-ari/assets/audio'),rate=22050;fs.mkdirSync(dest,{recursive:true});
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
wav('chain-pull',.09,[[160,0,.07,.2,90]]);
wav('frog-shot',.16,[[370,0,.1,.23,680],[740,.025,.1,.12]]);
wav('marble-swap',.25,[[490,0,.16,.2],[655,.05,.18,.2]]);
wav('marble-impact',.23,[[90,0,.2,.4,35]],.08);
wav('bomb-burst',.3,[[740,0,.18,.2,90],[65,.1,.18,.35,30]],.12);
wav('crystal-clear',.8,[1,1.25,1.5,2,2.5,3].map((n,i)=>[220*n,i*.04,.48,.16]).concat([[70,0,.5,.38,32]]),.09);
wav('chain-cascade',1.1,[1,1.25,1.5,2,2.5,3,4].map((n,i)=>[220*n,i*.06,.6,.16]).concat([[70,0,.65,.4,28]]),.11);
wav('temple-clear',.8,[440,554,659,880,1108].map((n,i)=>[n,i*.075,.42,.2]));
wav('run-over',1.2,[440,330,220,110].map((n,i)=>[n,i*.14,.55,.2]));
const loop=[];for(let step=0;step<96;step++){const n=[130.81,196,164.81,196,130.81,220,196,164.81,146.83,196,164.81,261.63,220,196,164.81,196][step%16],t=step*.265;loop.push([n,t,.34,.07]);if(step%2===0)loop.push([n*4,t+.02,.28,.03]);if(step%4===0)loop.push([92,t,.17,.25,34]);}
wav('oracle-loop',25.44,loop);console.log('Exported 10 original WAV assets.');
