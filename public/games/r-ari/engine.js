export const SPACING=.68,RADIUS=.32;
export const COLORS=['#ed3e58','#24cc7f','#f1d82b','#279eea','#bd6be9','#a5b5c6'];
export const POWERS=['bomb','slow','reverse','aim','rainbow'];
export const WORLDS=[
 {name:'THE GOLDEN WAKE',subtitle:'A quiet temple. A very hungry gate.',colors:4,speed:.68,target:30,turns:1.55,rotation:-.8},
 {name:'NEON CANOPY',subtitle:'The forest remembers every shot.',colors:4,speed:.80,target:38,turns:1.7,rotation:.2},
 {name:'VIOLET VAULT',subtitle:'Pink joins the procession.',colors:5,speed:.87,target:44,turns:1.75,rotation:1.2},
 {name:'THE SUNKEN CIRCUIT',subtitle:'Keep your head above the chain.',colors:5,speed:.99,target:50,turns:1.8,rotation:2.3},
 {name:'ASH & AURUM',subtitle:'Six colors. No time for second thoughts.',colors:6,speed:1.06,target:56,turns:1.85,rotation:3.2},
 {name:'THE LAST ORACLE',subtitle:'One frog. One final orbit.',colors:6,speed:1.16,target:64,turns:1.9,rotation:4.1},
];
export class Track{
 constructor(level=0){this.world=WORLDS[level%6];this.points=[];this.length=0;for(let i=0;i<=1200;i++){const t=i/1200,a=this.world.rotation+t*Math.PI*2*this.world.turns,r=8.7-5.45*t,warp=1+Math.sin(a*3+level)*.035;const p={x:Math.cos(a)*r*warp,z:Math.sin(a)*r*.73};if(i){const q=this.points.at(-1);this.length+=Math.hypot(p.x-q.x,p.z-q.z);}this.points.push({...p,s:this.length});}}
 point(s){s=Math.max(0,Math.min(this.length,s));let lo=0,hi=this.points.length-1;while(lo+1<hi){const m=(lo+hi)>>1;if(this.points[m].s<s)lo=m;else hi=m;}const a=this.points[lo],b=this.points[hi],t=(s-a.s)/(b.s-a.s||1);return{x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};}
 tangent(s){const a=this.point(s-.05),b=this.point(s+.05),n=Math.hypot(b.x-a.x,b.z-a.z)||1;return{x:(b.x-a.x)/n,z:(b.z-a.z)/n};}
}
export function segmentHit(a,b,c,r){const dx=b.x-a.x,dz=b.z-a.z,l=dx*dx+dz*dz;if(!l)return Math.hypot(a.x-c.x,a.z-c.z)<=r?0:null;const px=a.x-c.x,pz=a.z-c.z,B=2*(px*dx+pz*dz),C=px*px+pz*pz-r*r;if(C<=0)return 0;const d=B*B-4*l*C;if(d<0)return null;const t=(-B-Math.sqrt(d))/(2*l);return t>=0&&t<=1?t:null;}
export class Engine{
 constructor(seed=1234){this.seed=seed>>>0||1234;this.nextId=1;this.phase='menu';this.paused=false;this.lives=3;this.score=0;this.extraAt=50000;this.level=0;this.events=[];this.angle=0;this.cooldown=0;this.elapsed=0;this.combo=0;this.bestCombo=0;this.projectiles=[];this.effects={slow:0,reverse:0,aim:0};this.wildcards=0;this.runCleared=0;this.loadLevel(0);this.phase='menu';}
 random(){let x=this.seed;x^=x<<13;x^=x>>>17;x^=x<<5;this.seed=x>>>0;return this.seed/4294967296;}
 pick(a){return a[Math.floor(this.random()*a.length)];}
 loadLevel(level){this.level=level;this.world=WORLDS[level%6];this.track=new Track(level);this.balls=[];this.projectiles=[];this.effects={slow:0,reverse:0,aim:0};this.meter=0;this.charged=false;this.combo=0;this.cooldown=0;this.spawnCount=0;this.colorRun=0;this.spawnColor=0;this.phase='playing';this.paused=false;this.grace=1.2;for(let n=0;n<22;n++){this.balls.push(this.makeBall((21-n)*SPACING));}this.loaded={color:this.chooseColor(),power:null};this.next={color:this.chooseColor(),power:null};this.events.push({type:'level',level,name:this.world.name});}
 start(){this.lives=3;this.score=0;this.extraAt=50000;this.elapsed=0;this.bestCombo=0;this.runCleared=0;this.wildcards=0;this.loadLevel(0);}
 makeBall(s){if(this.colorRun<=0){this.spawnColor=Math.floor(this.random()*this.world.colors);this.colorRun=2+Math.floor(this.random()*2);}this.colorRun--;const power=++this.spawnCount%11===0?this.pick(POWERS):null;return{id:this.nextId++,color:this.spawnColor,s,power};}
 pool(){return [...new Set(this.balls.map(b=>b.color))];}
 chooseColor(){const p=this.pool();return this.pick(p.length?p:Array.from({length:this.world.colors},(_,i)=>i));}
 playable(){return this.phase==='playing'&&!this.paused;}
 aim(x,z){if(Number.isFinite(x)&&Number.isFinite(z)&&Math.hypot(x,z)>.1)this.angle=Math.atan2(x,z);}
 rotate(delta){if(Number.isFinite(delta))this.angle+=delta;}
 swap(){if(!this.playable())return false;[this.loaded,this.next]=[this.next,this.loaded];this.events.push({type:'swap'});return true;}
 wildcard(){if(!this.playable()||this.wildcards<1||this.loaded.power)return false;this.wildcards--;this.loaded.power='rainbow';this.events.push({type:'power',power:'rainbow'});return true;}
 fire(){if(!this.playable()||this.cooldown>0)return false;const x=Math.sin(this.angle),z=Math.cos(this.angle);this.projectiles.push({id:this.nextId++,x:x*1.13,z:z*1.13,vx:x*19,vz:z*19,...this.loaded,age:0});this.loaded=this.next;this.next={color:this.chooseColor(),power:null};this.cooldown=.22;this.events.push({type:'shot'});return true;}
 addScore(points){this.score+=points;while(this.score>=this.extraAt){this.extraAt+=50000;this.lives++;this.events.push({type:'life',lives:this.lives});}}
 insert(index,after,shot){if(!this.balls[index])return;const hit=this.balls[index],at=index+(after?1:0),s=hit.s+(after?-.5:.5)*SPACING;
  const ball={id:this.nextId++,s,color:shot.power==='rainbow'?hit.color:shot.color,power:shot.power==='rainbow'?null:shot.power};this.balls.splice(at,0,ball);
  for(let i=this.balls.length-2;i>=0;i--)this.balls[i].s=Math.max(this.balls[i].s,this.balls[i+1].s+SPACING);
  const p=this.track.point(ball.s);this.events.push({type:'impact',...p,color:ball.color});
  if(shot.power==='bomb'){this.clearIndices(new Set(Array.from({length:5},(_,k)=>at+k-2).filter(k=>k>=0&&k<this.balls.length)),false);return;}
  if(!this.match(at,false))this.combo=0;
 }
 match(index,cascade=false){const ball=this.balls[index];if(!ball)return false;let a=index,b=index;while(a>0&&this.balls[a-1].color===ball.color&&this.balls[a-1].s-this.balls[a].s<SPACING+.045)a--;while(b<this.balls.length-1&&this.balls[b+1].color===ball.color&&this.balls[b].s-this.balls[b+1].s<SPACING+.045)b++;if(b-a+1<3)return false;this.clearIndices(new Set(Array.from({length:b-a+1},(_,k)=>a+k)),cascade);return true;}
 clearIndices(indices,cascade){if(!indices.size)return;const powers=[];for(const i of [...indices]){const b=this.balls[i];if(b?.power==='bomb')for(let j=Math.max(0,i-2);j<=Math.min(this.balls.length-1,i+2);j++)indices.add(j);}
  const removed=[...indices].sort((a,b)=>a-b).map(i=>this.balls[i]).filter(Boolean);if(!removed.length)return;
  for(const b of removed)if(b.power)powers.push(b.power);
  this.combo=cascade?this.combo+1:1;this.bestCombo=Math.max(this.bestCombo,this.combo);const points=removed.length*100*this.combo*(1+Math.floor(this.level/6)*.25);this.addScore(Math.round(points));this.meter+=removed.length;this.runCleared+=removed.length;
  const pos=removed.map(b=>({...this.track.point(b.s),color:b.color}));this.balls=this.balls.filter((b,i)=>!indices.has(i));this.events.push({type:'clear',positions:pos,count:removed.length,combo:this.combo,points});
  for(const power of powers)this.activate(power);
  if(this.combo>=3&&this.combo%3===0){this.wildcards=Math.min(3,this.wildcards+1);this.events.push({type:'reward',power:'rainbow'});}
  if(!this.charged&&this.meter>=this.world.target){this.charged=true;this.effects.reverse=Math.max(4,this.effects.reverse);this.events.push({type:'charged'});}
  // Any now-absent launcher color is replaced from the live chain's color pool.
  const pool=this.pool();for(const slot of [this.loaded,this.next])if(slot&&pool.length&&!pool.includes(slot.color))slot.color=this.pick(pool);
 }
 activate(power){if(power==='bomb'){this.events.push({type:'power',power});return;}if(power==='rainbow'){this.wildcards=Math.min(3,this.wildcards+1);}else this.effects[power]=Math.max(this.effects[power]||0,power==='slow'?6:power==='reverse'?3.5:9);this.events.push({type:'power',power});}
 lose(){if(this.phase!=='playing')return;this.lives--;this.projectiles=[];this.phase=this.lives>0?'lost':'over';this.events.push({type:'lost',lives:this.lives,score:this.score});}
 retry(){if(this.phase!=='lost')return false;this.loadLevel(this.level);return true;}
 advance(){if(this.phase!=='won')return false;this.loadLevel(this.level+1);return true;}
 pause(v=!this.paused){if(this.phase!=='playing')return false;this.paused=!!v;return true;}
 tick(seconds){if(!this.playable())return;const dt=Math.max(0,Math.min(.05,seconds));this.elapsed+=dt;this.cooldown=Math.max(0,this.cooldown-dt);this.grace=Math.max(0,this.grace-dt);for(const k of Object.keys(this.effects))this.effects[k]=Math.max(0,this.effects[k]-dt);
  const reverse=this.effects.reverse>0,v=this.world.speed*(1+Math.floor(this.level/6)*.12)*(this.effects.slow>0?.38:1)*(reverse?-2.1:1),shift=v*dt;
  // Reversing can queue trailing marbles behind the entrance; they reappear
  // when forward travel resumes. No new marbles spawn into that queue.
  const delta=shift;
  for(const b of this.balls)b.s+=this.grace?0:delta;
  for(let i=1;i<this.balls.length;i++){const front=this.balls[i-1],back=this.balls[i],gap=front.s-back.s-SPACING;if(gap>.025&&!this.grace){const same=front.color===back.color,pull=Math.min(gap,dt*(same?9:Math.max(.3,v)));for(let j=0;j<i;j++)this.balls[j].s-=pull;this.events.push(...(same&&gap>.15&&gap<.6?[{type:'pull'}]:[]));if(same&&gap-pull<.025){this.match(i,true);break;}}}
  if(!this.charged&&!reverse&&!this.grace&&(this.balls.length===0||this.balls.at(-1).s>=SPACING))this.balls.push(this.makeBall(0));
  const alive=[];for(const shot of this.projectiles){const a={x:shot.x,z:shot.z},b={x:shot.x+shot.vx*dt,z:shot.z+shot.vz*dt};let nearest=2,index=-1;for(let i=0;i<this.balls.length;i++){if(this.balls[i].s<0)continue;const p=this.track.point(this.balls[i].s),t=segmentHit(a,b,p,RADIUS*.97+.21);if(t!==null&&t<nearest){nearest=t;index=i;}}
   shot.age+=dt;if(index>=0){const target=this.balls[index],p=this.track.point(target.s),tangent=this.track.tangent(target.s),q={x:a.x+(b.x-a.x)*nearest,z:a.z+(b.z-a.z)*nearest};this.insert(index,(q.x-p.x)*tangent.x+(q.z-p.z)*tangent.z<0,shot);}else if(shot.age<1.5&&Math.hypot(b.x,b.z)<13){shot.x=b.x;shot.z=b.z;alive.push(shot);}else this.events.push({type:'miss'});
  }this.projectiles=alive;
  if(this.balls[0]?.s>=this.track.length){this.lose();return;}
  if(this.charged&&!this.balls.length&&!this.projectiles.length){this.phase='won';const bonus=1500*(this.level+1);this.addScore(bonus);this.events.push({type:'won',bonus,level:this.level});}
 }
 danger(){return Math.max(0,Math.min(1,(this.balls[0]?.s??0)/this.track.length));}
 drain(){const e=this.events;this.events=[];return e;}
}
