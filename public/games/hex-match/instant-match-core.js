/* Visual prediction only. No random refills, scores, moves, lives or rewards. */
(function(root){
  'use strict';
  const special=g=>g&&['h','v','w','p'].includes(g.s);
  const adjacent=(a,b)=>a>=0&&b>=0&&a<64&&b<64&&Math.abs((a>>3)-(b>>3))+Math.abs(a%8-b%8)===1;
  const area=(i,r=1)=>Array.from({length:64},(_,j)=>j).filter(j=>Math.abs((i>>3)-(j>>3))<=r&&Math.abs(i%8-j%8)<=r);
  function predict(state,a,b){
    if(!state||!adjacent(a,b)||[a,b].some(i=>state.stone[i]||state.chain[i]||state.ice[i]||!state.board[i]))return null;
    const board=state.board.map(g=>g?{...g}:null);
    [board[a],board[b]]=[board[b],board[a]];
    let hit=new Set(),protectedCells=new Set(),consumed=[];
    const x=board[a],y=board[b];
    if(x.s==='p'||y.s==='p'){
      const p=x.s==='p'?a:b,q=p===a?b:a,g=board[q];
      hit=new Set(g.s==='p'?Array.from({length:64},(_,i)=>i):board.flatMap((v,i)=>v&&v.c===g.c?[i]:[]));
      hit.add(p);hit.add(q);consumed.push(p);board[p]=null;
      if(['h','v','w'].includes(g.s))for(const i of hit)if(i!==p&&board[i]&&board[i].s!=='d')board[i].s=g.s==='w'?'w':i%2?'h':'v';
    }else if(special(x)&&special(y)){
      if(x.s==='w'&&y.s==='w'){hit=new Set(area(b,2));consumed.push(a,b);board[a]=board[b]=null;}
      else if(x.s==='w'||y.s==='w')hit=new Set(Array.from({length:64},(_,i)=>i).filter(i=>Math.abs((i>>3)-(b>>3))<=1||Math.abs(i%8-b%8)<=1));
      else hit=new Set(Array.from({length:64},(_,i)=>i).filter(i=>(i>>3)===(b>>3)||i%8===b%8));
    }else{
      const groups=[];
      for(const vertical of[false,true])for(let line=0;line<8;line++){
        let run=[];
        const finish=()=>{if(run.length>=3)groups.push({cells:run.slice(),vertical});run=[];};
        for(let j=0;j<=8;j++){
          const i=vertical?j*8+line:line*8+j,g=j<8?board[i]:null;
          const color=g&&!state.stone[i]&&!['p','d'].includes(g.s)?g.c:-1;
          if(color<0||run.length&&board[run[0]].c!==color)finish();
          if(color>=0)run.push(i);
        }
      }
      if(!groups.some(g=>g.cells.includes(a)||g.cells.includes(b)))return null;
      const merged=[];
      for(const g of groups){
        const touches=merged.filter(m=>g.cells.some(i=>m.cells.has(i)));
        const cells=new Set(g.cells),parts=[g];
        for(const t of touches){t.cells.forEach(i=>cells.add(i));parts.push(...t.parts);merged.splice(merged.indexOf(t),1);}
        merged.push({cells,parts});
      }
      for(const m of merged){
        m.cells.forEach(i=>hit.add(i));
        const longest=Math.max(...m.parts.map(g=>g.cells.length));
        if(longest>=4||new Set(m.parts.map(g=>g.vertical)).size>1&&m.cells.size>=5){
          const candidates=[...m.cells].filter(i=>board[i]&&!board[i].s&&!state.chain[i]&&!state.ice[i]);
          const anchor=[b,a].find(i=>candidates.includes(i))??candidates.sort((a,b)=>a-b)[Math.floor(candidates.length/2)];
          if(anchor!==undefined)protectedCells.add(anchor);
        }
      }
    }
    const queue=[...hit];hit=new Set();
    while(queue.length){
      const i=queue.pop();if(i<0||i>=64||hit.has(i))continue;hit.add(i);
      const g=board[i];if(!g||state.chain[i]||state.ice[i]||protectedCells.has(i))continue;
      if(g.s==='h')queue.push(...Array.from({length:8},(_,c)=>(i>>3)*8+c));
      if(g.s==='v')queue.push(...Array.from({length:8},(_,r)=>r*8+i%8));
      if(g.s==='w')queue.push(...area(i));
      if(g.s==='p'){
        const counts=new Map();for(const v of board)if(v&&v.c>=0)counts.set(v.c,(counts.get(v.c)||0)+1);
        const color=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];
        board.forEach((v,j)=>{if(v&&v.c===color)queue.push(j)});
      }
    }
    const visual=[...new Set([...consumed,...[...hit].filter(i=>board[i]&&board[i].s!=='d'&&!state.chain[i]&&!state.ice[i]&&!state.stone[i]&&!protectedCells.has(i))])];
    return {cells:[...hit].sort((a,b)=>a-b),visual};
  }
  root.HexMatchInstant={predict};
})(typeof globalThis==='object'?globalThis:this);
