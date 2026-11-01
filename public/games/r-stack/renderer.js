import * as THREE from './vendor/three.module.js';
import {EffectComposer} from './vendor/addons/postprocessing/EffectComposer.js';
import {RenderPass} from './vendor/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from './vendor/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from './vendor/addons/postprocessing/OutputPass.js';
import {RoomEnvironment} from './vendor/addons/environments/RoomEnvironment.js';
import {createBlockGeometry,createBlockMaterial,createBlockFaceGeometry,createBlockFaceMaterial,createCore} from './models.js';
import {COLS,ROWS,COLORS} from './engine.js';

const TAU=Math.PI*2,H=.54;
export class ReactorView{
  constructor(host,{onFallback=()=>{}}={}){
    this.host=host;this.time=0;this.angle=-5.5*TAU/COLS;this.effects=true;this.high=false;this.shake=0;this.flashes=[];this.sparks=[];
    this.mobile=matchMedia('(max-width:700px)').matches;this.reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
    try{
      this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true});
      this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,this.mobile?1.25:1.65));
      this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.88;this.renderer.outputColorSpace=THREE.SRGBColorSpace;
      this.renderer.domElement.setAttribute('aria-label','Three-dimensional circular reactor playfield');
      this.renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();onFallback('Graphics paused. Reload to restore the 3D renderer.');});
      host.append(this.renderer.domElement);
      this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#07090c');this.scene.fog=new THREE.FogExp2('#07090c',.023);
      this.camera=new THREE.PerspectiveCamera(43,1,.1,100);
      const pmrem=new THREE.PMREMGenerator(this.renderer),room=new RoomEnvironment();this.env=pmrem.fromScene(room,.04).texture;this.scene.environment=this.env;this.scene.environmentIntensity=.55;room.dispose();pmrem.dispose();
      this.scene.add(new THREE.HemisphereLight(0xdbe9ff,0x20200d,1.1));
      const key=new THREE.DirectionalLight(0xfffae5,2.7);key.position.set(-5,12,8);this.scene.add(key);
      const rim=new THREE.DirectionalLight(0xc4d4ff,1.8);rim.position.set(6,8,-5);this.scene.add(rim);
      this.glow=new THREE.PointLight(0xf3ff45,5,18,2);this.glow.position.set(0,2,5);this.scene.add(this.glow);
      this.drum=new THREE.Group();this.scene.add(this.drum);this.drum.add(createCore());
      this.geometry=createBlockGeometry({angle:TAU/COLS,gap:.018});this.faceGeometry=createBlockFaceGeometry({angle:TAU/COLS-.05,gap:.014});this.instances=[];this.faces=[];
      for(let id=1;id<=7;id++){
        const mesh=new THREE.InstancedMesh(this.geometry,createBlockMaterial(COLORS[id]),COLS*ROWS);mesh.count=0;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;this.drum.add(mesh);this.instances[id]=mesh;
        const face=new THREE.InstancedMesh(this.faceGeometry,createBlockFaceMaterial(COLORS[id]),COLS*ROWS);face.count=0;face.instanceMatrix.setUsage(THREE.DynamicDrawUsage);face.frustumCulled=false;this.drum.add(face);this.faces[id]=face;
      }
      const material=createBlockMaterial('#ffffff');material.emissiveIntensity=.55;
      this.active=new THREE.InstancedMesh(this.geometry,material,4);this.active.count=0;this.active.frustumCulled=false;this.drum.add(this.active);
      this.activeFace=new THREE.InstancedMesh(this.faceGeometry,createBlockFaceMaterial('#ffffff'),4);this.activeFace.count=0;this.activeFace.frustumCulled=false;this.drum.add(this.activeFace);
      this.ghosts=[];const edges=new THREE.EdgesGeometry(this.geometry,30);
      for(let n=0;n<4;n++){const line=new THREE.LineSegments(edges,new THREE.LineBasicMaterial({color:0xeaff8c,transparent:true,opacity:.56}));this.drum.add(line);line.visible=false;this.ghosts.push(line);}
      this.guide=new THREE.Mesh(new THREE.CylinderGeometry(3.12,3.12,10.8,72,1,true,.01,TAU/COLS*3.95),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.018,side:THREE.DoubleSide,depthWrite:false}));
      this.guide.position.y=5.4;this.drum.add(this.guide);
      this.makeStage();
      this.composer=new EffectComposer(this.renderer);this.composer.addPass(new RenderPass(this.scene,this.camera));
      this.bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.48,.62,1.0);this.composer.addPass(this.bloom);this.composer.addPass(new OutputPass());
      this.bloom.enabled=!this.mobile&&!this.reduced;
      this.object=new THREE.Object3D();this.boardKey='';this.fastFrames=0;this.fallback=false;
    }catch(error){
      this.renderer?.dispose();host.replaceChildren();this.canvas=document.createElement('canvas');this.canvas.setAttribute('aria-label','Circular block playfield, compatibility renderer');host.append(this.canvas);this.context=this.canvas.getContext('2d');this.fallback=true;onFallback('Compatibility renderer active. All game controls remain available.');
    }
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(host);this.resize();
  }
  makeStage(){
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(160,160),new THREE.MeshStandardMaterial({color:0x111518,metalness:.72,roughness:.24}));floor.rotation.x=-Math.PI/2;floor.position.y=-.36;this.scene.add(floor);
    const grid=new THREE.GridHelper(100,70,0x505035,0x171c1d);grid.position.y=-.34;this.scene.add(grid);
    this.stageRings=[];
    for(const[r,y]of[[4.05,-.25],[5.2,-.31],[8.8,-.32]]){
      const ring=new THREE.Mesh(new THREE.TorusGeometry(r,.018,5,180),new THREE.MeshBasicMaterial({color:0xf3ff45,transparent:true,opacity:r>6?.18:.75}));ring.rotation.x=Math.PI/2;ring.position.y=y;this.scene.add(ring);this.stageRings.push(ring);
    }
    const posts=new THREE.Group();
    for(let n=0;n<24;n++){
      const a=n/24*TAU,r=11+(n%3)*3;const tall=1.5+(n%5)*1.2;
      const pillar=new THREE.Mesh(new THREE.BoxGeometry(.07,tall,.07),new THREE.MeshBasicMaterial({color:n%4?0x3d4541:0xe7f540}));pillar.position.set(Math.sin(a)*r,tall/2-.3,Math.cos(a)*r);posts.add(pillar);
    }this.scene.add(posts);
    const dustGeo=new THREE.BufferGeometry(),positions=new Float32Array(240*3);for(let i=0;i<240;i++){positions[i*3]=(Math.random()-.5)*38;positions[i*3+1]=Math.random()*22;positions[i*3+2]=(Math.random()-.5)*28;}
    dustGeo.setAttribute('position',new THREE.BufferAttribute(positions,3));this.dust=new THREE.Points(dustGeo,new THREE.PointsMaterial({color:0xd9e7a0,size:.028,transparent:true,opacity:.45,depthWrite:false}));this.scene.add(this.dust);
    const sparkGeometry=new THREE.BoxGeometry(.045,.075,.035),sparkMaterial=new THREE.MeshBasicMaterial({color:0xf3ff72});
    this.sparkMesh=new THREE.InstancedMesh(sparkGeometry,sparkMaterial,420);this.sparkMesh.count=0;this.sparkMesh.frustumCulled=false;this.scene.add(this.sparkMesh);
    this.clearMaterial=new THREE.MeshBasicMaterial({color:0xfbffaf,transparent:true,opacity:1,depthWrite:false});
  }
  resize(){
    const w=Math.max(1,this.host.clientWidth),h=Math.max(1,this.host.clientHeight);this.width=w;this.height=h;
    if(this.fallback){this.canvas.width=w*Math.min(devicePixelRatio||1,1.5);this.canvas.height=h*Math.min(devicePixelRatio||1,1.5);this.canvas.style.width=w+'px';this.canvas.style.height=h+'px';return;}
    this.renderer.setSize(w,h,false);this.composer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
  }
  setEffects(value){this.effects=!!value;if(!this.fallback)this.bloom.enabled=this.effects&&!this.reduced&&!this.mobile;}
  cellMatrix(x,y){this.object.position.set(0,(ROWS-y-.5)*H,0);this.object.rotation.set(0,x*TAU/COLS,0);this.object.scale.setScalar(1);this.object.updateMatrix();return this.object.matrix;}
  updateBoard(engine){
    const key=engine.board.join(',');if(key===this.boardKey)return;this.boardKey=key;
    const counts=Array(8).fill(0);for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){const id=engine.board[y*COLS+x];if(id){const n=counts[id]++,matrix=this.cellMatrix(x,y);this.instances[id].setMatrixAt(n,matrix);this.faces[id].setMatrixAt(n,matrix);}}
    for(let id=1;id<=7;id++){this.instances[id].count=this.faces[id].count=counts[id];this.instances[id].instanceMatrix.needsUpdate=true;this.faces[id].instanceMatrix.needsUpdate=true;}
  }
  event(event){
    if(this.fallback)return;
    if(event.type==='lock'||event.type==='drop')this.shake=this.effects&&!this.reduced?(event.type==='drop'?.04:.015):0;
    if(event.type==='clear'){
      for(const y of event.rows){
        const ring=new THREE.Mesh(new THREE.TorusGeometry(3.15,.055,7,128),this.clearMaterial.clone());ring.rotation.x=Math.PI/2;ring.position.set(this.drum.position.x,(ROWS-y-.5)*H,0);this.scene.add(ring);this.flashes.push({mesh:ring,life:.65});
        if(this.effects&&!this.reduced)for(let n=0;n<56;n++){
          const a=n/56*TAU+this.angle,r=3.0;
          this.sparks.push({x:this.drum.position.x+Math.sin(a)*r,y:ring.position.y,z:Math.cos(a)*r,vx:Math.sin(a)*(1+Math.random()*3),vy:(Math.random()-.25)*4,vz:Math.cos(a)*(1+Math.random()*3),life:.6+Math.random()*.7});
        }
      }this.sparks=this.sparks.slice(-420);this.glow.intensity=22;
    }
  }
  render(engine,dt,menu=false){
    this.time+=dt;const column=engine.active?.x??engine.column??4,target=-(column+1.5)*TAU/COLS;
    const delta=Math.atan2(Math.sin(target-this.angle),Math.cos(target-this.angle));this.angle+=delta*(1-Math.exp(-dt*18));
    if(this.fallback){this.render2D(engine,menu);return;}
    this.updateBoard(engine);this.drum.rotation.y=menu?(this.reduced?-.9:-.9+Math.sin(this.time*.18)*.22):this.angle;
    if(this.spinOverride!=null)this.drum.rotation.y=this.spinOverride;
    this.drum.position.x=menu&&this.width>760&&!this.centerStage?2.6:0;
    for(const ring of this.stageRings)ring.position.x=this.drum.position.x;
    this.glow.position.x=this.drum.position.x;
    this.active.count=this.activeFace.count=0;
    const piece=engine.active;
    if(piece){const cells=engine.cells(),color=new THREE.Color(COLORS[piece.id]);this.active.material.color.copy(color).multiplyScalar(.45);this.active.material.emissive.copy(color);this.active.material.emissiveIntensity=.1;
      this.activeFace.material.color.copy(color);this.activeFace.material.emissive.copy(color);this.activeFace.material.emissiveIntensity=.16+Math.sin(this.time*4)*.035;
      cells.forEach((c,n)=>{const matrix=this.cellMatrix(c.x,c.y);this.active.setMatrixAt(n,matrix);this.activeFace.setMatrixAt(n,matrix);});this.active.count=this.activeFace.count=4;this.active.instanceMatrix.needsUpdate=true;this.activeFace.instanceMatrix.needsUpdate=true;
      const ghost=engine.cells({...piece,y:engine.ghostY()});for(let n=0;n<4;n++){const line=this.ghosts[n];line.visible=!menu&&!engine.paused;line.matrix.copy(this.cellMatrix(ghost[n].x,ghost[n].y));line.matrixAutoUpdate=false;}
      this.guide.rotation.y=piece.x*TAU/COLS-TAU/COLS*.5;
    }else for(const line of this.ghosts)line.visible=false;
    this.guide.visible=!!piece&&!menu;
    const aspect=this.width/this.height,distance=Math.max(menu?(this.promo?14.4:19.5):22.2,7.6/(2*Math.tan(43*Math.PI/360)*aspect*.83));
    const high=this.high&&!menu;
    if(this.centerStage){this.camera.position.set(0,6.6,12.8);this.camera.lookAt(0,4.35,0);}
    else{this.camera.position.set(0,high?15.8:8.3,distance*(high?.82:1));this.camera.lookAt(0,menu?5.25:4.8,0);}if(this.shake>.001){this.camera.position.x+=(Math.random()-.5)*this.shake;this.shake*=.83;}
    this.dust.rotation.y=this.reduced?0:this.time*.008;this.glow.intensity+=(5-this.glow.intensity)*(1-Math.exp(-dt*7));
    for(const p of this.flashes){p.life-=dt;p.mesh.scale.setScalar(this.reduced||!this.effects?1:1+(.65-p.life)*1.6);p.mesh.material.opacity=Math.max(0,p.life/.65);}
    for(const p of this.flashes.filter(p=>p.life<=0)){this.scene.remove(p.mesh);p.mesh.geometry.dispose();p.mesh.material.dispose();}this.flashes=this.flashes.filter(p=>p.life>0);
    for(const p of this.sparks){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vy-=4*dt;}this.sparks=this.sparks.filter(p=>p.life>0);
    this.sparkMesh.count=this.sparks.length;this.sparks.forEach((p,n)=>{this.object.position.set(p.x,p.y,p.z);this.object.rotation.set(p.life*3,p.life,0);this.object.scale.setScalar(Math.min(1,p.life*2));this.object.updateMatrix();this.sparkMesh.setMatrixAt(n,this.object.matrix);});this.sparkMesh.instanceMatrix.needsUpdate=true;
    if(this.effects&&this.bloom.enabled)this.composer.render();else this.renderer.render(this.scene,this.camera);
  }
  render2D(engine,menu){
    const c=this.context,w=this.canvas.width,h=this.canvas.height,s=Math.min(w/9,h/14);c.clearRect(0,0,w,h);c.fillStyle='#090c0d';c.fillRect(0,0,w,h);
    const cy=h*.82,cx=w*.5;c.fillStyle='#181e20';c.fillRect(cx-2.5*s,cy-10.8*s,5*s,10.8*s);c.strokeStyle='#899443';c.lineWidth=2;c.strokeRect(cx-2.5*s,cy-10.8*s,5*s,10.8*s);
    const active=new Map(engine.cells().filter(p=>p.y>=0).map(p=>[p.y*COLS+p.x,p.id]));
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
      const a=x*TAU/COLS+this.angle;if(Math.cos(a)<0)continue;const id=active.get(y*COLS+x)||engine.board[y*COLS+x];
      const px=cx+Math.sin(a)*2.9*s,py=cy-(ROWS-y)*H*s,bw=Math.max(2,Math.cos(a)*0.7*s);
      c.fillStyle=id?COLORS[id]:'#242a2c';c.fillRect(px-bw/2,py,bw-2,H*s-3);c.fillStyle='#ffffff33';c.fillRect(px-bw/2,py,bw-2,2);
    }
    c.fillStyle='#efff4b';c.font=`${Math.max(9,Math.floor(s*.22))}px monospace`;c.textAlign='center';c.fillText('COMPATIBILITY RENDERER',cx,cy+s*.5);
  }
  dispose(){this.observer.disconnect();if(!this.fallback){this.composer.dispose();this.renderer.dispose();this.env.dispose();}}
}
