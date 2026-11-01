import * as THREE from './vendor/three.module.js';

// Original R-Ari procedural props. Y is up; the frog's muzzle points toward +Z.
const TAU=Math.PI*2;
export const BALL_RADIUS=.32;
export const BALL_COLORS=['#ed3e58','#24cc7f','#f1d82b','#279eea','#bd6be9','#a5b5c6'];
export function createBallGeometry(){const g=new THREE.SphereGeometry(BALL_RADIUS,28,20);g.name='RAri_Polished_Marble';return g;}
export function createBallMaterial(color='#f3ff45'){
 return new THREE.MeshPhysicalMaterial({color:new THREE.Color(color).multiplyScalar(.7),metalness:.22,roughness:.12,clearcoat:1,clearcoatRoughness:.06,emissive:color,emissiveIntensity:.075,reflectivity:.9,ior:1.52});
}
function kit(){
 const root=new THREE.Group();
 const add=(geometry,material,name,x=0,y=0,z=0,sx=1,sy=1,sz=1)=>{const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);root.add(mesh);return mesh;};
 const orb=(mat,name,x,y,z,sx,sy,sz)=>add(new THREE.SphereGeometry(1,30,18),mat,name,x,y,z,sx,sy,sz);
 const tube=(points,r,mat,name)=>add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),20,r,6,false),mat,name);
 return {root,add,orb,tube};
}
function batch(root){
 // Keep editable material groups while reducing each detailed prop to a few draws.
 const groups=new Map();
 for(const mesh of root.children){mesh.updateMatrix();let g=mesh.geometry.clone().applyMatrix4(mesh.matrix);if(g.index)g=g.toNonIndexed();const list=groups.get(mesh.material)||[];list.push(g);groups.set(mesh.material,list);}
 root.clear();
 for(const [material,geometries] of groups){const merged=new THREE.BufferGeometry();for(const key of ['position','normal','uv']){if(!geometries.every(g=>g.attributes[key]))continue;const width=geometries[0].attributes[key].itemSize,array=new Float32Array(geometries.reduce((sum,g)=>sum+g.attributes[key].array.length,0));let at=0;for(const g of geometries){array.set(g.attributes[key].array,at);at+=g.attributes[key].array.length;}merged.setAttribute(key,new THREE.BufferAttribute(array,width));}merged.computeBoundingSphere();const mesh=new THREE.Mesh(merged,material);mesh.name=material.name||'RAri_Material_Batch';root.add(mesh);for(const g of geometries)g.dispose();}
 return root;
}
function stone(color,name,metalness=.35,roughness=.38){const m=new THREE.MeshPhysicalMaterial({color,metalness,roughness,clearcoat:.35,clearcoatRoughness:.22});m.name=name;return m;}
export function createFrog(){
 const {root,add,orb,tube}=kit();root.name='RAri_Yellow_Stone_Frog';
 const yellow=stone('#e6be23','Yellow_Jade_Stone',.38,.34),pale=stone('#fff17b','Polished_Jade_Highlights',.30,.23),gold=stone('#8f6115','Carved_Gold_Recesses',.76,.26),black=stone('#0b1515','Obsidian_Eyes_and_Muzzle',.65,.14),glow=stone('#f3ff45','Electric_Yellow_Inlays',.20,.24);
 glow.emissive=new THREE.Color('#f3ff45');glow.emissiveIntensity=.48;
 const base=add(new THREE.CylinderGeometry(1.12,1.27,.20,48),gold,'Stone_Frog_Base',0,.05,0);base.rotation.y=Math.PI/12;
 const ring=add(new THREE.TorusGeometry(1.09,.027,8,64),glow,'Base_Circuit',0,.16,0);ring.rotation.x=Math.PI/2;
 orb(yellow,'Heavy_Jade_Body',0,.65,-.17,.87,.53,.96);
 orb(yellow,'Broad_Frog_Head',0,.96,.43,.96,.39,.62);
 orb(pale,'Lower_Jaw',0,.72,.77,.65,.19,.43);
 // Raised eye turrets and glossy pupils remain legible from an overhead gameplay camera.
 for(const side of [-1,1]){
  orb(yellow,'Eye_Turret',side*.54,1.20,.56,.36,.39,.33);
  orb(gold,'Eye_Recess',side*.54,1.27,.76,.245,.255,.13);
  orb(black,'Obsidian_Eye',side*.54,1.30,.83,.185,.20,.12);
  orb(pale,'Eye_Catchlight',side*.49,1.37,.92,.045,.052,.018);
  tube([[side*.27,1.38,.55],[side*.48,1.52,.52],[side*.76,1.35,.54]],.048,pale,'Chiselled_Brow');
  // Haunches, forearms and sculpted toes.
  orb(yellow,'Rear_Haunch',side*.86,.48,-.55,.43,.34,.49);
  orb(pale,'Rear_Knee_Ridge',side*.98,.60,-.58,.22,.17,.33);
  orb(yellow,'Front_Arm',side*.88,.42,.45,.20,.24,.43);
  orb(yellow,'Front_Palm',side*.86,.23,.81,.27,.11,.31);
  orb(yellow,'Rear_Foot',side*.95,.20,-.91,.32,.10,.34);
  for(let toe=0;toe<3;toe++){
   const x=side*(.68+toe*.17);
   tube([[x,.25,.81],[x+side*.06,.20,1.01],[x+side*.10,.18,1.12]],.065,yellow,'Front_Toe');
   orb(gold,'Front_Toe_Tip',x+side*.10,.18,1.12,.060,.035,.045);
   tube([[x,.21,-.91],[x+side*.06,.18,-1.11],[x+side*.11,.16,-1.22]],.060,yellow,'Rear_Toe');
  }
  tube([[side*.76,.83,-.63],[side*.87,.90,-.18],[side*.78,.99,.16]],.023,gold,'Flank_Engraving');
  tube([[side*.29,1.13,-.74],[side*.47,1.20,-.36],[side*.43,1.20,-.02]],.023,gold,'Back_Engraving');
  orb(black,'Nostril',side*.25,1.12,.98,.056,.032,.025);
 }
 // Polished muzzle ring with an open black barrel. A loaded marble sits outside at z=1.22.
 const rim=add(new THREE.TorusGeometry(.245,.060,10,48),pale,'Round_Marble_Muzzle',0,.92,1.015);rim.rotation.x=.02;
 const barrel=add(new THREE.CylinderGeometry(.215,.215,.20,40,1,true),black,'Open_Muzzle_Barrel',0,.92,.94);barrel.rotation.x=Math.PI/2;
 add(new THREE.CircleGeometry(.215,40),black,'Muzzle_Dark_Interior',0,.92,.84);
 // Crown-like etched geometry on the back, not a third-party logo.
 tube([[-.22,1.15,-.55],[-.15,1.24,-.40],[0,1.17,-.47],[.15,1.24,-.40],[.22,1.15,-.55]],.032,glow,'Back_Rune');
 for(let n=0;n<9;n++){const a=n/9*TAU;orb(gold,'Carved_Spine_Speck',Math.sin(a)*.39,1.075+Math.cos(a)*.04,-.30+Math.cos(a)*.36,.045,.020,.045);}
 batch(root);root.userData={originalAsset:true,facing:'+Z',muzzle:[0,.92,1.22],model:'Yellow carved jade frog',materialBatches:root.children.length};return root;
}
export function createSkull(){
 const {root,add,orb,tube}=kit();root.name='RAri_Golden_Skull_Gate';
 const gold=stone('#c59528','Weathered_Gold_Skull',.75,.31),edge=stone('#f9dc62','Polished_Gold_Edges',.7,.2),black=stone('#080e0c','Deep_Skull_Sockets',.12,.62),glow=stone('#f3ff45','Skull_Rune_Light',.3,.2);glow.emissive=new THREE.Color('#f3ff45');glow.emissiveIntensity=.75;
 add(new THREE.CylinderGeometry(.85,.97,.19,32),gold,'Skull_Platform',0,.04,0);
 orb(gold,'Forehead',0,.87,0,.68,.71,.50);
 orb(gold,'Cheek_Left',-.51,.52,.17,.23,.30,.28);orb(gold,'Cheek_Right',.51,.52,.17,.23,.30,.28);
 for(const side of [-1,1]){
  orb(black,'Deep_Eye_Socket',side*.28,.92,.46,.22,.25,.10);
  tube([[side*.09,1.12,.50],[side*.32,1.23,.43],[side*.49,1.10,.38]],.054,edge,'Hard_Brow_Ridge');
  orb(glow,'Socket_Ember',side*.28,.92,.554,.055,.068,.018);
 }
 const nose=add(new THREE.ConeGeometry(.145,.23,3),black,'Triangle_Nose',0,.64,.50);nose.rotation.x=Math.PI/2;nose.rotation.z=Math.PI;
 orb(black,'Open_Devouring_Mouth',0,.35,.48,.41,.25,.11);
 tube([[-.47,.35,.48],[-.40,.10,.51],[0,.065,.55],[.40,.10,.51],[.47,.35,.48]],.095,gold,'Lower_Jaw');
 for(let i=0;i<6;i++){const x=(i-2.5)*.125;add(new THREE.BoxGeometry(.10,.17,.13),edge,'Upper_Tooth',x,.49,.57);add(new THREE.BoxGeometry(.10,.10,.13),edge,'Lower_Tooth',x,.17,.59);}
 for(let i=0;i<3;i++)tube([[0,1.44,-.04],[.15*(i-1),1.52,.17],[.20*(i-1),1.39,.32]],.027,glow,'Forehead_Seal');
 batch(root);root.userData={originalAsset:true,facing:'+Z',mouth:[0,.35,.60],materialBatches:root.children.length};return root;
}
export function createTempleProp(kind='pillar'){
 const {root,add}=kit();root.name='RAri_Basalt_'+kind;
 const basalt=stone('#202729','Basalt_Stone',.45,.56),gold=stone('#9e761d','Temple_Gold_Trim',.7,.35),light=stone('#f3ff45','Temple_Circuit_Light',.2,.3);light.emissive=new THREE.Color('#f3ff45');light.emissiveIntensity=.7;
 const h=kind==='obelisk'?2.8:2.15;
 add(new THREE.CylinderGeometry(.48,.60,.22,8),basalt,'Stepped_Plinth',0,.11);
 add(new THREE.CylinderGeometry(.34,.40,h,8),basalt,'Basalt_Column',0,h/2+.20);
 add(new THREE.CylinderGeometry(.43,.43,.12,8),gold,'Lower_Band',0,.39);
 add(new THREE.CylinderGeometry(.43,.43,.12,8),gold,'Upper_Band',0,h+.13);
 add(new THREE.CylinderGeometry(.52,.46,.19,8),basalt,'Temple_Capital',0,h+.28);
 for(let i=0;i<4;i++){const a=i*Math.PI/2;const rune=add(new THREE.BoxGeometry(.035,h*.54,.024),light,'Vertical_Circuit',Math.sin(a)*.38,h*.55+.2,Math.cos(a)*.38);rune.rotation.y=a;}
 if(kind==='obelisk')add(new THREE.ConeGeometry(.42,.52,4),gold,'Obelisk_Tip',0,h+.62);
 batch(root);root.userData={originalAsset:true,materialBatches:root.children.length};return root;
}
