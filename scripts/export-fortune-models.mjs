/** Original Daily Fortune editable assets. Run in the installed platform checkout.
 * Optional --three-root /path/to/node_modules/three selects the exporter package.
 */
import fs from 'node:fs';import path from 'node:path';import{fileURLToPath,pathToFileURL}from'node:url';
import * as THREE from '../public/games/daily-fortune/vendor/three.module.js';
import{createWheelBase,createWheelRim,createPodium,createCoin}from'../public/games/daily-fortune/models.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'public/games/daily-fortune/assets/models');fs.mkdirSync(out,{recursive:true});
if(!globalThis.FileReader)globalThis.FileReader=class{readAsArrayBuffer(blob){blob.arrayBuffer().then(b=>{this.result=b;this.onloadend?.({target:this});this.onload?.({target:this})}).catch(e=>this.onerror?.(e))}readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:'+blob.type+';base64,'+Buffer.from(b).toString('base64');this.onloadend?.({target:this});this.onload?.({target:this})}).catch(e=>this.onerror?.(e))}};
const args=process.argv.slice(2),at=args.indexOf('--three-root');if(at>=0&&!args[at+1])throw Error('--three-root needs a directory');const uri=at>=0?pathToFileURL(path.join(path.resolve(args[at+1]),'examples/jsm/exporters/GLTFExporter.js')).href:'three/addons/exporters/GLTFExporter.js';const{GLTFExporter}=await import(uri),inventory=[];
for(const[name,make]of[['fixed-wheel-base.glb',createWheelBase],['wheel-rim.glb',createWheelRim],['obsidian-podium.glb',createPodium],['gold-point-token.glb',createCoin]]){
 const scene=new THREE.Scene();scene.name='DailyFortune_Original_Export';scene.add(make());const b=Buffer.from(await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:true}));if(b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||b.readUInt32LE(8)!==b.length)throw Error('Invalid GLB '+name);const json=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)).trim());if(!json.meshes?.length)throw Error('Empty model');fs.writeFileSync(path.join(out,name),b);inventory.push({file:name,bytes:b.length,meshes:json.meshes.length,original:true,format:'binary glTF 2.0'});
}
fs.writeFileSync(path.join(out,'inventory.json'),JSON.stringify({generator:'Original Daily Fortune procedural geometry',coordinateSystem:'Upright wheel in XY; front +Z. Disc radius4.24, disc z=.10. Pointer fixed at12oclock.',runtime:'models.js generates props; GLBs are editable exchange assets. Segment faces are intentionally absent: parent UI supplies labeled rotating texture.',assets:inventory},null,2)+'\n');console.log(inventory);
