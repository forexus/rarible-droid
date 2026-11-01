import * as THREE from './vendor/three.module.js';
// Original Daily Fortune props. Upright wheel lies in XY; front faces +Z.
const TAU=Math.PI*2;
function materials(){
 const black=new THREE.MeshPhysicalMaterial({color:'#10191c',metalness:.82,roughness:.26,clearcoat:.7,clearcoatRoughness:.15});black.name='Obsidian_Metal';
 const gold=new THREE.MeshPhysicalMaterial({color:'#bf9a36',metalness:.88,roughness:.24,clearcoat:.7});gold.name='Brushed_Gold';
 const steel=new THREE.MeshStandardMaterial({color:'#4d5c60',metalness:.96,roughness:.26});steel.name='Titanium_Fittings';
 const light=new THREE.MeshStandardMaterial({color:'#f3ff45',emissive:'#f3ff45',emissiveIntensity:1.35,roughness:.25,metalness:.25});light.name='Electric_Yellow_Light';
 const dark=new THREE.MeshStandardMaterial({color:'#040807',metalness:.58,roughness:.38});dark.name='Deep_Recess';
 return {black,gold,steel,light,dark};
}
function kit(){const root=new THREE.Group();const add=(g,m,name,x=0,y=0,z=0)=>{const mesh=new THREE.Mesh(g,m);mesh.name=name;mesh.position.set(x,y,z);root.add(mesh);return mesh;};return {root,add};}
function bake(root){
 const batches=new Map();root.updateMatrixWorld(true);root.traverse(mesh=>{if(!mesh.isMesh)return;let g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);if(g.index)g=g.toNonIndexed();const list=batches.get(mesh.material)||[];list.push(g);batches.set(mesh.material,list)});root.clear();
 for(const [material,gs]of batches){const g=new THREE.BufferGeometry();for(const key of['position','normal','uv']){if(!gs.every(v=>v.attributes[key]))continue;const size=gs[0].attributes[key].itemSize,a=new Float32Array(gs.reduce((n,v)=>n+v.attributes[key].array.length,0));let p=0;for(const v of gs){a.set(v.attributes[key].array,p);p+=v.attributes[key].array.length}g.setAttribute(key,new THREE.BufferAttribute(a,size))}g.computeBoundingSphere();const mesh=new THREE.Mesh(g,material);mesh.name=material.name;root.add(mesh);gs.forEach(v=>v.dispose())}return root;
}
function disk(add,r,depth,m,name,x=0,y=0,z=0){const mesh=add(new THREE.CylinderGeometry(r,r,depth,96),m,name,x,y,z);mesh.rotation.x=Math.PI/2;return mesh;}
function ring(add,r,width,m,name,z){return add(new THREE.TorusGeometry(r,width,8,144),m,name,0,0,z)}
export function createWheelRim(){
 const {root,add}=kit(),m=materials();root.name='DailyFortune_36_Stationary_Rim';
 disk(add,4.59,.26,m.black,'Obsidian_Wheel_Housing',0,0,-.18);
 disk(add,4.40,.045,m.dark,'Recess_Behind_Rotating_Face',0,0,-.025);
 ring(add,4.51,.095,m.gold,'Outer_Brushed_Gold_Rim',.0);
 ring(add,4.62,.027,m.light,'Outer_Yellow_Halo',-.06);
 ring(add,4.34,.043,m.light,'Inner_Yellow_Rim',.085);
 ring(add,4.43,.018,m.steel,'Machined_Rim_Edge',.11);
 for(let n=0;n<36;n++){
  const a=n/36*TAU,x=Math.sin(a)*4.50,y=Math.cos(a)*4.50;
  const bolt=add(new THREE.CylinderGeometry(.042,.042,.035,8),m.steel,'Rim_Bolt_'+n,x,y,.10);bolt.rotation.x=Math.PI/2;
  const mark=add(new THREE.BoxGeometry(.022,.105,.025),n%3===0?m.light:m.gold,'Division_Tick_'+n,Math.sin(a)*4.23,Math.cos(a)*4.23,.13);mark.rotation.z=-a;
 }
 // Fixed pointer. Rotating the textured disc must never rotate this group.
 const pointer=new THREE.Shape();pointer.moveTo(-.28,4.89);pointer.lineTo(.28,4.89);pointer.lineTo(0,4.27);pointer.closePath();
 const arrow=add(new THREE.ExtrudeGeometry(pointer,{depth:.10,bevelEnabled:true,bevelSize:.035,bevelThickness:.025,bevelSegments:2,steps:1}),m.gold,'Fixed_Golden_Pointer',0,0,.18);
 const inset=new THREE.Shape();inset.moveTo(-.13,4.79);inset.lineTo(.13,4.79);inset.lineTo(0,4.46);inset.closePath();add(new THREE.ShapeGeometry(inset),m.light,'Pointer_Luminous_Inset',0,0,.32);
 disk(add,.53,.14,m.gold,'Hub_Gold_Collar',0,0,.13);disk(add,.43,.17,m.black,'Hub_Obsidian_Face',0,0,.22);ring(add,.39,.017,m.light,'Hub_Light_Ring',.315);
 bake(root);root.userData={originalAsset:true,orientation:'XY front +Z',discRadius:4.24,discZ:.10,segments:36,stationary:true,includesPointer:true,includesHub:true};return root;
}
export function createPodium(){
 const {root,add}=kit(),m=materials();root.name='DailyFortune_Obsidian_Podium';
 add(new THREE.BoxGeometry(3.8,.34,1.8),m.black,'Broad_Obsidian_Plinth',0,-5.31,-.10);
 add(new THREE.BoxGeometry(3.35,.09,1.50),m.gold,'Gold_Plinth_Step',0,-5.10,-.10);
 add(new THREE.BoxGeometry(3.10,.10,1.35),m.black,'Upper_Plinth',0,-5.0,-.10);
 add(new THREE.BoxGeometry(2.85,.025,.025),m.light,'Pedestal_Front_Light',0,-5.12,.66);
 add(new THREE.CylinderGeometry(.58,.86,1.5,8),m.black,'Faceted_Support',0,-4.36,-.37);
 add(new THREE.CylinderGeometry(.65,.65,.10,8),m.gold,'Support_Gold_Band',0,-4.79,-.37);
 for(const s of[-1,1]){const brace=add(new THREE.BoxGeometry(.19,1.75,.36),m.gold,'Slanted_Gold_Brace',s*.83,-4.27,-.41);brace.rotation.z=-s*.31;}
 bake(root);root.userData={originalAsset:true};return root;
}
export function createWheelBase(){const root=new THREE.Group();root.name='DailyFortune_Complete_Fixed_Base';root.add(createWheelRim(),createPodium());bake(root);root.userData={originalAsset:true,orientation:'XY front +Z',discRadius:4.24,discZ:.10,segments:36,stationary:true,includesPointer:true,includesHub:true,materialBatches:root.children.length};return root;}
export function createCoin(){
 const {root,add}=kit(),m=materials();root.name='DailyFortune_Gold_Point_Token';
 disk(add,.48,.12,m.gold,'Gold_Point_Token');ring(add,.405,.016,m.light,'Token_Inlay',.07);ring(add,.46,.014,m.steel,'Token_Edge',.065);
 for(let i=0;i<32;i++){const a=i/32*TAU;const reed=add(new THREE.BoxGeometry(.025,.042,.13),m.gold,'Reeded_Edge',Math.sin(a)*.46,Math.cos(a)*.46);reed.rotation.z=-a;}
 // Abstract four-point sparkle embossed on the token; no currency symbol.
 const star=new THREE.Shape();for(let n=0;n<8;n++){const a=n/8*TAU,r=n%2?.075:.26;const x=Math.sin(a)*r,y=Math.cos(a)*r;if(n===0)star.moveTo(x,y);else star.lineTo(x,y)}star.closePath();add(new THREE.ExtrudeGeometry(star,{depth:.016,bevelEnabled:true,bevelThickness:.008,bevelSize:.008,bevelSegments:1}),m.black,'Abstract_Point_Spark',0,0,.065);
 bake(root);root.userData={originalAsset:true,radius:.48,noCurrencySymbol:true};return root;
}
