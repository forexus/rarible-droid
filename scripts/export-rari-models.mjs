/** Regenerate original GLBs with the installed platform's Three.js exporter.
 * Optional: --three-root /path/to/node_modules/three
 * Runtime props use the bundled Three.js; GLBs are editable exchange assets.
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import * as THREE from '../public/games/r-ari/vendor/three.module.js';
import {createFrog,createSkull,createBallGeometry,createBallMaterial,createTempleProp,BALL_COLORS} from '../public/games/r-ari/models.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'public/games/r-ari/assets/models');fs.mkdirSync(out,{recursive:true});
if(!globalThis.FileReader)globalThis.FileReader=class{readAsArrayBuffer(blob){blob.arrayBuffer().then(b=>{this.result=b;this.onloadend?.({target:this});this.onload?.({target:this})}).catch(e=>this.onerror?.(e))}readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:'+blob.type+';base64,'+Buffer.from(b).toString('base64');this.onloadend?.({target:this});this.onload?.({target:this})}).catch(e=>this.onerror?.(e))}};
const args=process.argv.slice(2),at=args.indexOf('--three-root');if(at>=0&&!args[at+1])throw Error('--three-root needs a directory');
const exporter=at>=0?pathToFileURL(path.join(path.resolve(args[at+1]),'examples/jsm/exporters/GLTFExporter.js')).href:'three/addons/exporters/GLTFExporter.js';
const {GLTFExporter}=await import(exporter),inventory=[];
async function save(name,object){const scene=new THREE.Scene();scene.name='RAri_Original_Asset';scene.add(object);const result=await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:true}),b=Buffer.from(result);if(b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||b.readUInt32LE(8)!==b.length)throw Error('Invalid GLB '+name);const json=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)).trim());if(!json.meshes?.length)throw Error('Empty GLB '+name);fs.writeFileSync(path.join(out,name),b);inventory.push({file:name,bytes:b.length,meshes:json.meshes.length,format:'binary glTF 2.0',original:true});}
await save('yellow-stone-frog.glb',createFrog());await save('golden-skull-gate.glb',createSkull());await save('basalt-pillar.glb',createTempleProp());await save('basalt-obelisk.glb',createTempleProp('obelisk'));
for(let i=0;i<BALL_COLORS.length;i++){const m=new THREE.Mesh(createBallGeometry(),createBallMaterial(BALL_COLORS[i]));m.name=['Ruby','Emerald','Citrine','Sapphire','Amethyst','Moonstone'][i]+'_Marble';await save('marble-'+['red','green','yellow','blue','pink','gray'][i]+'.glb',m);}
fs.writeFileSync(path.join(out,'inventory.json'),JSON.stringify({generator:'Original procedural R-Ari geometry',coordinateSystem:'Y up; frog and skull face +Z; marble radius .32',runtime:'models.js builds shared batched geometry; GLBs are editable exports.',assets:inventory},null,2)+'\n');console.log('Exported '+inventory.length+' validated original GLBs.');for(const f of inventory)console.log(f.file+': '+f.bytes+' bytes / '+f.meshes+' material meshes');
