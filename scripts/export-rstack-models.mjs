/** Run from an installed platform checkout: node scripts/export-rstack-models.mjs
 *  Optional --three-root PATH points at a local Three.js package for asset tooling.
 *  Without it, the normal installed 'three' dependency supplies the exporter.
 *  Runtime models.js uses the vendored Three.js file and never requests a CDN.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as THREE from '../public/games/r-stack/vendor/three.module.js';
import {createBlockGeometry,createBlockMaterial,createBlockFaceGeometry,createBlockFaceMaterial,createCore,BLOCK_COLORS} from '../public/games/r-stack/models.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public/games/r-stack/assets/models');
fs.mkdirSync(output,{recursive:true});
if(!globalThis.FileReader)globalThis.FileReader=class FileReader{
  readAsArrayBuffer(blob){blob.arrayBuffer().then(value=>{this.result=value;this.onloadend?.({target:this});this.onload?.({target:this})}).catch(error=>this.onerror?.(error));}
  readAsDataURL(blob){blob.arrayBuffer().then(value=>{this.result='data:'+blob.type+';base64,'+Buffer.from(value).toString('base64');this.onloadend?.({target:this});this.onload?.({target:this})}).catch(error=>this.onerror?.(error));}
};
const args=process.argv.slice(2),threeArg=args.indexOf('--three-root');
if(threeArg>=0&&!args[threeArg+1])throw Error('--three-root requires the Three.js package directory.');
const threeRoot=threeArg>=0?path.resolve(args[threeArg+1]):process.env.RSTACK_THREE_ROOT;
const exporterPath=threeRoot
  ?pathToFileURL(path.join(threeRoot,'examples/jsm/exporters/GLTFExporter.js')).href
  :'three/addons/exporters/GLTFExporter.js';
const {GLTFExporter}=await import(exporterPath);
const shapes={
  I:[[0,1],[1,1],[2,1],[3,1]],O:[[1,0],[2,0],[1,1],[2,1]],
  T:[[1,0],[0,1],[1,1],[2,1]],S:[[1,0],[2,0],[0,1],[1,1]],
  Z:[[0,0],[1,0],[1,1],[2,1]],J:[[0,0],[0,1],[1,1],[2,1]],
  L:[[2,0],[0,1],[1,1],[2,1]],
};
const inventory=[];
async function save(name,object){
  const scene=new THREE.Scene();scene.name='RStack_Export';scene.add(object);
  const data=await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:true});
  const bytes=Buffer.from(data);if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid GLB: '+name);
  fs.writeFileSync(path.join(output,name),bytes);
  const jsonLength=bytes.readUInt32LE(12);const json=JSON.parse(bytes.toString('utf8',20,20+jsonLength).trim());
  if(!json.meshes?.length)throw Error('No meshes in '+name);
  inventory.push({file:name,bytes:bytes.length,meshes:json.meshes.length,format:'glTF 2.0 binary',original:true});
}
const wedge=new THREE.Group();wedge.name='Polished_Wedge_Cell';
const chassis=new THREE.Mesh(createBlockGeometry(),createBlockMaterial());chassis.name='Dark_Metal_Chassis';
const inset=new THREE.Mesh(createBlockFaceGeometry(),createBlockFaceMaterial());inset.name='Polished_Colored_Inset';
wedge.add(chassis,inset);
await save('modular-wedge.glb',wedge);
await save('reactor-core.glb',createCore());
for(const [name,cells]of Object.entries(shapes)){
  const group=new THREE.Group();group.name='RStack_'+name+'_Tetromino';
  const geometry=createBlockGeometry(),material=createBlockMaterial(BLOCK_COLORS[name]);
  const faceGeometry=createBlockFaceGeometry(),faceMaterial=createBlockFaceMaterial(BLOCK_COLORS[name]);
  cells.forEach(([column,row],i)=>{
    const cell=new THREE.Group();cell.name=name+'_Cell_'+i;
    const chassis=new THREE.Mesh(geometry,material);chassis.name=name+'_Chassis_'+i;
    const face=new THREE.Mesh(faceGeometry,faceMaterial);face.name=name+'_Inset_'+i;
    cell.add(chassis,face);cell.rotation.y=(column-1.5)*Math.PI/6;cell.position.y=(2-row)*.54;group.add(cell);
  });
  group.userData={piece:name,cells:4,layersPerCell:2,arrangement:'wrapped on 12-column cylinder',cellHeight:.54};
  await save('piece-'+name.toLowerCase()+'.glb',group);
}
fs.writeFileSync(path.join(output,'inventory.json'),JSON.stringify({generator:'Original procedural R-Stack geometry',coordinateSystem:'Y up; grid floor y=0; column 0 faces +Z',runtime:'models.js generates shared geometry directly; GLBs are editable exchange assets.',blockConstruction:'Dark metallic chassis plus smaller polished colored inset; no transmission.',assets:inventory},null,2)+'\n');
console.log('Exported and validated '+inventory.length+' original GLBs.');
for(const file of inventory)console.log(file.file+': '+file.bytes+' bytes / '+file.meshes+' meshes');
