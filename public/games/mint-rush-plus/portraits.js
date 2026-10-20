/* User-supplied individual PNG cutouts. One source for cards, runner and promo. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else{const api=factory();root.MintPortraits=api;api.ready=api.load();}})(typeof window!=='undefined'?window:this,()=>{'use strict';
const files=['raccoon','magpie','dragon','fox','otter','raven','gecko','capibara'].map(name=>'assets/mascots/'+name+'.png');let sprites=[];
async function load(){sprites=await Promise.all(files.map(async src=>{const image=new Image();image.src=src;await image.decode();return image;}));return sprites;}
function draw(ctx,index,x,y,w,h){const sprite=sprites[index];if(!sprite)return;const scale=Math.min(w/sprite.naturalWidth,h/sprite.naturalHeight),sw=sprite.naturalWidth*scale,sh=sprite.naturalHeight*scale;ctx.drawImage(sprite,x+(w-sw)/2,y+(h-sh)/2,sw,sh);}
return{files,load,draw};});
