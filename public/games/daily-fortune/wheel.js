export const PRIZES=[1,2,3,5,10,15,20,25,30,40,50,60,75,100,125,150,175,200,250,300,350,400,500,600,700,800,900,1000,1100,1200,1400,1600,1800,1900,2000,10000];
export const TAU=Math.PI*2,STEP=TAU/36;
export function randomInt(max){const limit=Math.floor(4294967296/max)*max,a=new Uint32Array(1);do{crypto.getRandomValues(a);}while(a[0]>=limit);return a[0]%max;}
export function shuffled(values=PRIZES,rand=randomInt){const a=values.slice();for(let i=a.length-1;i>0;i--){const j=rand(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
export function pointerIndex(angle){return ((Math.round(angle/STEP)%36)+36)%36;}
export function planStop(angle,index,turns=7,jitter=0){if(!Number.isInteger(index)||index<0||index>35)throw Error('Unknown prize position');const target=(Math.ceil(angle/TAU)+turns)*TAU+index*STEP+Math.max(-.2,Math.min(.2,jitter))*STEP;return target;}
export function easeOut(t){return 1-Math.pow(1-Math.max(0,Math.min(1,t)),5);}
export function countdown(ms){const s=Math.max(0,Math.ceil(ms/1000));return[String(Math.floor(s/3600)).padStart(2,'0'),String(Math.floor(s%3600/60)).padStart(2,'0'),String(s%60).padStart(2,'0')].join(':');}
