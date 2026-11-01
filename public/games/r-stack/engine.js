export const COLS=24, ROWS=20;
export const NAMES=['','I','O','T','S','Z','J','L'];
export const COLORS=['#000000','#8cebf2','#f3ff45','#b9a5ff','#9ee99c','#ff6c8a','#7b9dff','#ffb35d'];
const BASE=[[],[[0,1],[1,1],[2,1],[3,1]],[[1,0],[2,0],[1,1],[2,1]],[[1,0],[0,1],[1,1],[2,1]],[[1,0],[2,0],[0,1],[1,1]],[[0,0],[1,0],[1,1],[2,1]],[[0,0],[0,1],[1,1],[2,1]],[[2,0],[0,1],[1,1],[2,1]]];
export const SHAPES=BASE.map((shape,id)=>Array.from({length:4},(_,r)=>{
  let cells=shape.map(p=>p.slice());
  if(id!==2)for(let n=0;n<r;n++)cells=cells.map(([x,y])=>[(id===1?3:2)-y,x]);
  return cells;
}));
export const wrap=x=>((x%COLS)+COLS)%COLS;
const K={
  '01':[[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],'10':[[0,0],[1,0],[1,1],[0,-2],[1,-2]],
  '12':[[0,0],[1,0],[1,1],[0,-2],[1,-2]],'21':[[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],
  '23':[[0,0],[1,0],[1,-1],[0,2],[1,2]],'32':[[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],
  '30':[[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],'03':[[0,0],[1,0],[1,-1],[0,2],[1,2]],
};
const IK={
  '01':[[0,0],[-2,0],[1,0],[-2,1],[1,-2]],'10':[[0,0],[2,0],[-1,0],[2,-1],[-1,2]],
  '12':[[0,0],[-1,0],[2,0],[-1,-2],[2,1]],'21':[[0,0],[1,0],[-2,0],[1,2],[-2,-1]],
  '23':[[0,0],[2,0],[-1,0],[2,-1],[-1,2]],'32':[[0,0],[-2,0],[1,0],[-2,1],[1,-2]],
  '30':[[0,0],[1,0],[-2,0],[1,2],[-2,-1]],'03':[[0,0],[-1,0],[2,0],[-1,-2],[2,1]],
};

export class Engine{
  constructor(seed=123456,mode='marathon'){
    this.board=new Uint8Array(COLS*ROWS);this.seed=seed>>>0||123456;this.rng=this.seed;
    this.mode=mode;this.bag=[];this.queue=[];this.active=null;this.holdId=0;this.held=false;this.column=4;
    this.score=0;this.rings=0;this.level=1;this.pieces=0;this.combo=-1;this.backToBack=false;
    this.phase='ready';this.paused=false;this.elapsed=0;this.gravityClock=0;this.lockClock=0;this.lockResets=0;
    this.soft=false;this.lastRotation=false;this.clearing=[];this.clearClock=0;this.events=[];
    while(this.queue.length<5)this.queue.push(this.nextId());
  }
  random(n){let x=this.rng;x^=x<<13;x^=x>>>17;x^=x<<5;this.rng=x>>>0;return this.rng%n;}
  nextId(){if(!this.bag.length){this.bag=[1,2,3,4,5,6,7];for(let j=6;j>0;j--){const k=this.random(j+1);[this.bag[j],this.bag[k]]=[this.bag[k],this.bag[j]];}}return this.bag.pop();}
  emit(type,data={}){this.events.push({type,...data});if(this.events.length>80)this.events.shift();}
  drain(){const events=this.events;this.events=[];return events;}
  start(){if(this.phase!=='ready')return false;this.phase='playing';this.spawn();return true;}
  spawn(id){
    if(!id){id=this.queue.shift();this.queue.push(this.nextId());}
    this.active={id,r:0,x:this.column,y:-1};this.gravityClock=this.lockClock=this.lockResets=0;this.lastRotation=false;
    if(!this.fits(this.active)){this.finish('over');return;}
    this.emit('spawn',{id});
  }
  cells(piece=this.active){return piece?SHAPES[piece.id][piece.r].map(([x,y])=>({x:wrap(piece.x+x),y:piece.y+y,id:piece.id})):[];}
  fits(piece){return this.cells(piece).every(({x,y})=>y<ROWS&&(y<0||!this.board[y*COLS+x]));}
  playable(){return this.phase==='playing'&&!this.paused&&!!this.active;}
  grounded(){return !!this.active&&!this.fits({...this.active,y:this.active.y+1});}
  lockReset(wasGrounded){if(wasGrounded&&this.lockResets<15){this.lockClock=0;this.lockResets++;}}
  /** A left drum turn brings the next column under the fixed falling piece. */
  turn(direction){return this.shift(-Math.sign(direction));}
  shift(dx){
    if(!this.playable()||!dx)return false;const grounded=this.grounded(),next={...this.active,x:wrap(this.active.x+Math.sign(dx))};
    if(!this.fits(next))return false;this.active=next;this.column=next.x;this.lastRotation=false;this.lockReset(grounded);this.emit('turn',{direction:-Math.sign(dx)});return true;
  }
  rotate(direction=1){
    if(!this.playable())return false;if(this.active.id===2){this.emit('rotate');return true;}
    const before=this.active.r,after=(before+(direction<0?3:1))%4,wasGrounded=this.grounded();
    for(const[dx,dy]of(this.active.id===1?IK:K)[''+before+after]){
      const p={...this.active,r:after,x:wrap(this.active.x+dx),y:this.active.y+dy};
      if(this.fits(p)){this.active=p;this.column=p.x;this.lastRotation=true;this.lockReset(wasGrounded);this.emit('rotate');return true;}
    }return false;
  }
  hold(){
    if(!this.playable()||this.held)return false;const id=this.active.id,old=this.holdId;this.holdId=id;this.held=true;this.spawn(old||undefined);this.emit('hold');return true;
  }
  ghostY(){if(!this.active)return -1;let p={...this.active};while(this.fits({...p,y:p.y+1}))p.y++;return p.y;}
  hardDrop(){
    if(!this.playable())return false;const y=this.ghostY(),distance=y-this.active.y;this.active.y=y;this.score+=distance*2;
    this.emit('drop',{distance,cells:this.cells()});this.lock();return true;
  }
  spin(){
    if(!this.lastRotation||this.active?.id!==3)return false;
    const x=wrap(this.active.x+1),y=this.active.y+1;
    return [[-1,-1],[1,-1],[-1,1],[1,1]].filter(([dx,dy])=>y+dy>=ROWS||y+dy>=0&&!!this.board[(y+dy)*COLS+wrap(x+dx)]).length>=3;
  }
  lock(){
    if(!this.playable())return;const cells=this.cells(),spin=this.spin();
    if(cells.some(p=>p.y<0)){this.finish('over');return;}
    for(const c of cells)this.board[c.y*COLS+c.x]=c.id;
    this.pieces++;this.held=false;this.emit('lock',{cells});this.active=null;
    const rows=[];for(let y=0;y<ROWS;y++)if(this.board.subarray(y*COLS,(y+1)*COLS).every(Boolean))rows.push(y);
    if(rows.length){
      const count=rows.length,difficult=count===4||spin;this.combo++;
      let award=(spin?[400,800,1200,1600][Math.min(3,count)]:[0,100,300,500,800][count])*this.level;
      const b2b=difficult&&this.backToBack;if(b2b)award=Math.floor(award*1.5);
      award+=Math.max(0,this.combo)*50*this.level;this.score+=award;this.rings+=count;
      this.backToBack=difficult;this.clearing=rows;this.clearClock=180;this.phase='clearing';
      const nextLevel=this.mode==='relaxed'?1:Math.min(30,1+Math.floor(this.rings/10));
      const levelUp=nextLevel>this.level;this.level=nextLevel;
      this.emit('clear',{rows,count,award,combo:this.combo,b2b,spin,levelUp,level:this.level});
    }else{this.combo=-1;if(spin){this.score+=400*this.level;this.emit('spin');}this.spawn();}
  }
  collapse(){
    const rows=new Set(this.clearing),next=new Uint8Array(COLS*ROWS);let target=ROWS-1;
    for(let y=ROWS-1;y>=0;y--)if(!rows.has(y)){next.set(this.board.subarray(y*COLS,(y+1)*COLS),target*COLS);target--;}
    this.board=next;this.clearing=[];
    if(this.mode==='sprint'&&this.rings>=20){this.finish('won');return;}
    this.phase='playing';this.spawn();
  }
  tick(milliseconds){
    if(this.paused||!['playing','clearing'].includes(this.phase))return;
    const dt=Math.max(0,Math.min(100,Number(milliseconds)||0));this.elapsed+=dt;
    if(this.phase==='clearing'){this.clearClock-=dt;if(this.clearClock<=0)this.collapse();return;}
    const normal=this.mode==='relaxed'?1100:Math.max(60,850*Math.pow(.79,this.level-1));
    const interval=this.soft?Math.min(35,normal):normal;this.gravityClock+=dt;
    while(this.gravityClock>=interval){
      this.gravityClock-=interval;const p={...this.active,y:this.active.y+1};
      if(!this.fits(p)){this.gravityClock=0;break;}
      this.active=p;this.lockClock=0;this.lastRotation=false;if(this.soft)this.score++;
    }
    if(this.grounded()){this.lockClock+=dt;if(this.lockClock>=500)this.lock();}else this.lockClock=0;
  }
  pause(value=!this.paused){if(!['playing','clearing'].includes(this.phase))return false;this.paused=!!value;this.soft=false;this.emit('pause',{paused:this.paused});return true;}
  finish(phase){this.phase=phase;this.active=null;this.soft=false;this.emit('end',{won:phase==='won',score:this.score,rings:this.rings,level:this.level,pieces:this.pieces,elapsed:this.elapsed,mode:this.mode});}
}
