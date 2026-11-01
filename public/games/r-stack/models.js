import * as THREE from './vendor/three.module.js';

/**
 * Original annular cell geometry. It is centered vertically on y=0 and
 * oriented around the +Z radial axis; rotate about Y to select a column.
 * The requested height includes its polished top/bottom bevels.
 */
export function createBlockGeometry({inner=2.72,outer=3.08,height=.50,angle=Math.PI*2/24,gap=.018}={}) {
  const half=Math.max(.08,angle-gap)/2;
  const bevel=Math.min(.022,(outer-inner)*.12,height*.06);
  const depth=Math.max(.03,height-2*bevel);
  const shape=new THREE.Shape();
  shape.moveTo(inner*Math.sin(-half),inner*Math.cos(-half));
  shape.lineTo(outer*Math.sin(-half),outer*Math.cos(-half));
  shape.absarc(0,0,outer,Math.PI/2+half,Math.PI/2-half,true);
  shape.lineTo(inner*Math.sin(half),inner*Math.cos(half));
  shape.absarc(0,0,inner,Math.PI/2-half,Math.PI/2+half,false);
  shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{
    depth,steps:1,curveSegments:10,bevelEnabled:true,
    bevelThickness:bevel,bevelSize:bevel,bevelSegments:2,
  });
  geometry.rotateX(Math.PI/2);
  geometry.translate(0,depth/2,0);
  geometry.normalizeNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name='RStack_Polished_Annular_Cell';
  return geometry;
}

export const BLOCK_COLORS={I:0x8cebf2,O:0xf3ff45,T:0xb9a5ff,S:0x9ee99c,Z:0xff6c8a,J:0x7b9dff,L:0xffb35d};

export function createBlockMaterial(color=0xf3ff45) {
  return new THREE.MeshPhysicalMaterial({
    color:new THREE.Color(color).multiplyScalar(.45),metalness:.7,roughness:.3,
    clearcoat:.8,clearcoatRoughness:.17,
    reflectivity:.8,ior:1.5,emissive:color,emissiveIntensity:.025,
  });
}

/** Colored inset face sits slightly proud of the darker metallic chassis. */
export function createBlockFaceGeometry({inner=3.055,outer=3.10,height=.36,angle=Math.PI*2/24-.05,gap=.014}={}) {
  const geometry=createBlockGeometry({inner,outer,height,angle,gap});
  geometry.name='RStack_Inset_Polished_Crystal_Face';
  return geometry;
}

export function createBlockFaceMaterial(color=0xf3ff45) {
  return new THREE.MeshPhysicalMaterial({
    color,metalness:.18,roughness:.10,clearcoat:1,clearcoatRoughness:.06,
    reflectivity:.8,ior:1.5,emissive:color,emissiveIntensity:.04,
    transmission:0,
  });
}

/** Original reactor prop; all positions use the same y=0 floor as the board. */
export function createCore() {
  const core=new THREE.Group();core.name='RStack_Industrial_Reactor';
  const dark=new THREE.MeshStandardMaterial({color:0x11181b,metalness:.93,roughness:.31});
  const darkRib=new THREE.MeshStandardMaterial({color:0x293336,metalness:.83,roughness:.34});
  const steel=new THREE.MeshStandardMaterial({color:0x67716d,metalness:.97,roughness:.21});
  const black=new THREE.MeshStandardMaterial({color:0x080b0c,metalness:.72,roughness:.37});
  const yellow=new THREE.MeshStandardMaterial({color:0xf3ff45,emissive:0xf3ff45,emissiveIntensity:1.35,metalness:.2,roughness:.3});
  const add=(geometry,material,name,x=0,y=0,z=0)=>{
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;
    mesh.position.set(x,y,z);core.add(mesh);return mesh;
  };
  add(new THREE.CylinderGeometry(2.65,2.65,10.8,96),dark,'Smoked_Titanium_Core',0,5.4);
  for(let row=0;row<=20;row++){
    const ring=add(new THREE.TorusGeometry(2.663,.009,5,96),darkRib,'Horizontal_Cell_Seam_'+row,0,row*.54);
    ring.rotation.x=Math.PI/2;
  }
  for(let col=0;col<24;col++){
    const a=col*Math.PI/12+Math.PI/24;
    const rail=add(new THREE.BoxGeometry(.023,10.8,.026),darkRib,'Vertical_Cell_Seam_'+col,2.659*Math.sin(a),5.4,2.659*Math.cos(a));
    rail.rotation.y=a;
    const trim=add(new THREE.BoxGeometry(.055,.11,.09),steel,'Upper_Fastener_'+col,2.67*Math.sin(a),10.83,2.67*Math.cos(a));
    trim.rotation.y=a;
  }
  add(new THREE.CylinderGeometry(3.47,3.65,.26,96),black,'Reactor_Foundation',0,-.23);
  add(new THREE.CylinderGeometry(3.19,3.37,.17,96),dark,'Raised_Platform',0,-.035);
  for(const [radius,y,material,name] of[[3.40,-.08,yellow,'Base_Energy_Ring'],[2.82,.06,steel,'Lower_Collar'],[2.73,10.91,steel,'Upper_Collar'],[2.78,11.015,yellow,'Upper_Energy_Ring']]){
    const ring=add(new THREE.TorusGeometry(radius,.027,8,96),material,name,0,y);ring.rotation.x=Math.PI/2;
  }
  add(new THREE.CylinderGeometry(2.76,2.76,.17,96),black,'Top_Pressure_Plate',0,10.92);
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    const vent=add(new THREE.BoxGeometry(.07,.11,.20),i%3===0?yellow:steel,'Base_Vent_'+i,3.24*Math.sin(a),-.04,3.24*Math.cos(a));
    vent.rotation.y=a;
  }
  // A small geometric status strip rather than a baked-in brand or UI label.
  for(let i=0;i<5;i++)add(new THREE.BoxGeometry(.065,.018,.014),i<3?yellow:darkRib,'Status_LED_'+i,(i-2)*.105,10.965,2.79);
  // Bake static transforms and batch the prop by material: five draw calls
  // instead of a separate call for every ring, rib, fastener and LED.
  const batches=new Map();
  for(const mesh of core.children){
    mesh.updateMatrix();
    const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrix);
    if(!geometry.index)geometry.setIndex(Array.from({length:geometry.attributes.position.count},(_,i)=>i));
    const list=batches.get(mesh.material)||[];list.push(geometry);batches.set(mesh.material,list);
  }
  core.clear();
  const names=new Map([[dark,'Titanium_Panels'],[darkRib,'Cell_Grid'],[steel,'Steel_Hardware'],[black,'Pressure_Plates'],[yellow,'Energy_Accents']]);
  for(const [material,geometries]of batches){
    const geometry=new THREE.BufferGeometry();
    for(const key of['position','normal','uv']){
      const size=geometries[0].attributes[key].itemSize;
      const values=new Float32Array(geometries.reduce((sum,g)=>sum+g.attributes[key].array.length,0));
      let offset=0;for(const g of geometries){values.set(g.attributes[key].array,offset);offset+=g.attributes[key].array.length;}
      geometry.setAttribute(key,new THREE.BufferAttribute(values,size));
    }
    const indices=new Uint32Array(geometries.reduce((sum,g)=>sum+g.index.count,0));
    let vertexOffset=0,indexOffset=0;
    for(const g of geometries){for(let i=0;i<g.index.count;i++)indices[indexOffset++]=g.index.array[i]+vertexOffset;vertexOffset+=g.attributes.position.count;}
    geometry.setIndex(new THREE.BufferAttribute(indices,1));
    geometry.computeBoundingSphere();geometry.normalizeNormals();
    const mesh=new THREE.Mesh(geometry,material);mesh.name=names.get(material);core.add(mesh);
    for(const g of geometries)g.dispose();
  }
  core.userData={originalAsset:true,columns:24,rows:20,cellHeight:.54,gridRadius:2.7,staticMaterialBatches:5};
  return core;
}
