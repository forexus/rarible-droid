// Everything you see: the galaxy, the arena and cannon (modelled in Blender), the glass balls,
// the shatter effects and the picture effects on top. The rules live in engine.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ROW_H, WALL, TOP, key } from './engine.js';

export const BALL_COLORS = [0xfbf000, 0x22d3ff, 0xb76bff, 0x3dff8a, 0xff8a1f, 0xff3355];
const STONE = new THREE.Color(0x3a4252);
/* One look per zone: the accent of the arena lights and the colours of the galaxy behind it. */
export const ZONE_LOOK = [
  { accent: 0x22d3ff, c0: [.004, .008, .03], c1: [.016, .035, .12], c2: [.05, .085, .26], nebA: [.1, .42, .95], nebB: [.95, .62, .16], seed: 3.1 },
  { accent: 0xb76bff, c0: [.016, .005, .045], c1: [.07, .022, .16], c2: [.2, .065, .36], nebA: [.9, .22, .85], nebB: [.3, .36, 1], seed: 11.7 },
  { accent: 0xff8a1f, c0: [.02, .004, .003], c1: [.12, .022, .012], c2: [.4, .11, .025], nebA: [1, .4, .07], nebB: [.9, .1, .07], seed: 23.3 },
  { accent: 0x8fe9ff, c0: [.002, .012, .03], c1: [.01, .07, .15], c2: [.04, .24, .38], nebA: [.25, .85, 1], nebB: [.2, .42, 1], seed: 37.9 },
  { accent: 0x3dff8a, c0: [0, .005, .004], c1: [.005, .04, .027], c2: [.02, .16, .09], nebA: [.12, 1, .45], nebB: [.62, 1, .2], seed: 51.3 },
];
const SKY_FRAG = `varying vec3 vDir;uniform vec3 c0,c1,c2,nebA,nebB;uniform float seed;
float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float ns(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*ns(p);p*=2.03;a*=.5;}return s;}
void main(){vec3 d=normalize(vDir);float h=d.y*.5+.5;vec3 col=mix(c2,c1,smoothstep(0.,.55,h))*.6;col=mix(col,c0,smoothstep(.45,1.,h));
 vec3 p=d*2.1+seed,w=vec3(fbm(p+1.7),fbm(p+5.2),fbm(p+9.1))-.5;float n1=fbm(p*1.25+w*2.2),n2=fbm(p*1.9-w*1.8+13.);
 col+=nebA*pow(smoothstep(.46,.88,n1),1.6)*.55+nebB*pow(smoothstep(.5,.9,n2),1.7)*.5;
 float bd=dot(d,normalize(vec3(.3,.9,.3))),band=exp(-bd*bd*13.),dust=fbm(d*7.+seed*3.+w*1.5);col+=mix(nebA,vec3(1.),.4)*band*(.03+dust*dust*.45);
 gl_FragColor=vec4(col,1.);}`;
const FINAL_PASS = {
  uniforms: { tDiffuse: { value: null }, uAb: { value: 0 }, uWave: { value: new THREE.Vector4(.5, .5, 0, 0) }, uAspect: { value: 1 }, uTint: { value: new THREE.Vector3(0, 0, 0) }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 vUv;uniform sampler2D tDiffuse;uniform float uAb,uAspect,uTime;uniform vec4 uWave;uniform vec3 uTint;
  void main(){vec2 uv=vUv,c=uv-.5;
   vec2 dw=(uv-uWave.xy)*vec2(uAspect,1.);float dl=length(dw),ring=exp(-pow((dl-uWave.z)*9.,2.))*uWave.w;uv+=normalize(dw+1e-5)/vec2(uAspect,1.)*ring*.035;
   float ab=uAb*.012+dot(c,c)*.006;vec3 col=vec3(texture2D(tDiffuse,uv+c*ab).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-c*ab).b);
   col+=ring*.25;col*=1.-dot(c,c)*.55;col+=uTint*(.25+dot(c,c)*1.6);
   col+=(fract(sin(dot(uv*vec2(913.,517.)+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;gl_FragColor=vec4(col,1.);}`,
};
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

export class View {
  constructor(canvas, glb) {
    this.canvas = canvas; this.glb = glb;
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.quality = coarse ? 1 : 2;       // 0 plain, 1 phone, 2 desktop
    this.fx = true; this.guide = true; this.pin = /[?&]capture/.test(location.search);   // filming keeps the quality fixed
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance', preserveDrawingBuffer: /[?&]capture/.test(location.search) });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
    this.time = 0; this.shake = 0; this.aim = Math.PI / 2; this.recoil = 0; this.pressAnim = 0; this.ab = 0; this.slow = 1;
    this.wave = { t: 9, x: .5, y: .5 }; this.tint = new THREE.Vector3(); this.fpsT = 0; this.fpsN = 0;
    this.grid = new Map();     // cell key -> ball on the field
    this.loose = [];           // balls that are falling or flying apart
    this.pending = [];         // pops waiting for their turn
    this.popups = [];          // score texts for the page to show
    this.game = null; this.zone = -1;
    this.dummy = new THREE.Object3D(); this.color = new THREE.Color();
    this.buildSky(); this.buildLights(); this.buildModels(); this.buildBalls(); this.buildEffects(); this.buildPost();
    this.resize();
  }

  /* ---------- building the scene ---------- */
  buildSky() {
    this.skyUniforms = { c0: { value: new THREE.Vector3() }, c1: { value: new THREE.Vector3() }, c2: { value: new THREE.Vector3() }, nebA: { value: new THREE.Vector3() }, nebB: { value: new THREE.Vector3() }, seed: { value: 0 } };
    this.skyScene = new THREE.Scene();
    this.skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: this.skyUniforms, vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: SKY_FRAG })));
    // light cards: only the reflections see them. They are what makes the glass look like glass.
    this.cards = new THREE.Group();
    const card = (w, h, pos, color, power) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); this.cards.add(m); return m; };
    card(26, 9, [0, 30, 18], 0xffffff, 5); card(8, 34, [-30, 4, 14], 0xffffff, 2); this.cardA = card(8, 34, [30, 4, 14], 0xffffff, 5); this.cardB = card(30, 6, [0, -26, 16], 0xffffff, 3); card(5, 5, [14, 16, 30], 0xffffff, 10);
    this.skyScene.add(this.cards);
    this.bgTarget = new THREE.WebGLCubeRenderTarget(this.quality > 1 ? 1024 : 512);
    this.envTarget = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    this.bgCam = new THREE.CubeCamera(1, 100, this.bgTarget); this.envCam = new THREE.CubeCamera(1, 100, this.envTarget);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.background = this.bgTarget.texture;
    const n = 1400, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(150); pos.set([v.x, v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfeaff, size: this.quality > 1 ? 2.2 : 1.8, sizeAttenuation: false, transparent: true, opacity: .9, depthWrite: false, toneMapped: false }));
    this.scene.add(this.stars);
  }
  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x10131f, 0.45));
    const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-6, 14, 16); this.scene.add(key);
    this.zoneLight = new THREE.PointLight(0x22d3ff, 60, 30, 1.6); this.zoneLight.position.set(0, 1.5, 5); this.scene.add(this.zoneLight);
    this.flash = new THREE.PointLight(0xffffff, 0, 16, 1.4); this.flash.position.set(0, 6, 3); this.scene.add(this.flash);
  }
  buildModels() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x10141f, metalness: .92, roughness: .34, envMapIntensity: 1.3 });
    const light = new THREE.MeshStandardMaterial({ color: 0x59657d, metalness: .95, roughness: .22, envMapIntensity: 1.4 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ff, toneMapped: false });
    this.warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfbf000).multiplyScalar(1.6), toneMapped: false });
    const mats = { Metal: metal, MetalLight: light, Glow: this.glowMat, GlowWarm: this.warmMat };
    this.parts = {}; this.geo = {};
    const glb = this.glb;
    this.ready = new Promise((resolve, reject) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', (gltf) => {
      gltf.scene.traverse((o) => { if (o.isMesh && mats[o.material.name]) o.material = mats[o.material.name]; });
      for (const name of ['Frame', 'FrameGlow', 'CannonBase', 'CannonBaseGlow', 'CannonBarrel', 'CannonBarrelGlow', 'Press', 'PressGlow', 'Gem', 'Shard']) this.parts[name] = gltf.scene.getObjectByName(name);
      const mesh = (o) => (o.isMesh ? o : o.children.find((c) => c.isMesh));
      this.geo.gem = mesh(this.parts.Gem).geometry; this.geo.shard = mesh(this.parts.Shard).geometry;
      this.arena = new THREE.Group(); this.barrel = new THREE.Group(); this.press = new THREE.Group();
      this.arena.add(this.parts.Frame, this.parts.FrameGlow, this.parts.CannonBase, this.parts.CannonBaseGlow);
      this.barrel.add(this.parts.CannonBarrel, this.parts.CannonBarrelGlow); this.press.add(this.parts.Press, this.parts.PressGlow);
      this.scene.add(this.arena, this.barrel, this.press);
      this.finishBalls(); resolve();
    }, reject));
    this.makeWall(WALL * 2, 15.4, 5.9);
  }
  /* A dark glass wall behind the field, so the balls read clearly against the galaxy. */
  makeWall(width, height, y) {
    this.wallMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(0x22d3ff) }, uTime: { value: 0 }, uLine: { value: 0 }, uHot: { value: 0 }, uHalf: { value: width / 2 } },
      vertexShader: 'varying vec2 vP;void main(){vP=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vP;uniform vec3 uColor;uniform float uTime,uLine,uHot,uHalf;
      float hex(vec2 p){p.x*=1.1547;p.y+=mod(floor(p.x),2.)*.5;p=abs(fract(p)-.5);return abs(max(p.x*1.5+p.y,p.y*2.)-1.);}
      void main(){vec2 p=vP;float g=smoothstep(.06,.0,hex(p*.8));float scan=.5+.5*sin(p.y*1.4-uTime*1.2);
       vec3 col=vec3(.012,.016,.035)+uColor*(g*.1*(.4+.6*scan));float edge=smoothstep(uHalf-.4,uHalf,abs(p.x));col+=uColor*edge*.12;
       float line=exp(-abs(p.y-uLine)*7.);col+=vec3(1.,.12,.2)*line*(.35+uHot*.9*(.6+.4*sin(uTime*9.)));
       gl_FragColor=vec4(col,.62+g*.1+line*.2);}` });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.wallMat); wall.position.set(0, y, -0.85); this.wall = wall; this.scene.add(wall);
  }
  buildBalls() {
    this.MAX = this.constructor.MAX || 170;   // another game built on this view can ask for more
    const shellMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: .04, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.5, transparent: true, depthWrite: false });
    shellMat.onBeforeCompile = (s) => {   // clear in the middle, bright and coloured at the rim, like blown glass
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float rimF=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),2.6);
      outgoingLight=outgoingLight*.8+vColor*rimF*.6;gl_FragColor=vec4(outgoingLight,clamp(.1+rimF*.9+dot(outgoingLight,vec3(.3)),0.,1.));`);
    };
    this.shells = new THREE.InstancedMesh(new THREE.SphereGeometry(0.488, this.quality ? 28 : 18, this.quality ? 20 : 12), shellMat, this.MAX);
    this.shells.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.MAX * 3).fill(1), 3);
    this.shells.renderOrder = 3; this.shells.frustumCulled = false; this.shells.count = 0; this.scene.add(this.shells);
  }
  finishBalls() {
    const gemMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .18, metalness: .1, flatShading: true, envMapIntensity: 1.2 });
    gemMat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor*.42;'); };
    this.gems = new THREE.InstancedMesh(this.geo.gem, gemMat, this.MAX);
    this.gems.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.MAX * 3).fill(1), 3);
    this.gems.frustumCulled = false; this.gems.count = 0; this.scene.add(this.gems);
    const shardMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .1, metalness: .2, envMapIntensity: 2.2, flatShading: true });
    shardMat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor*.75;'); };
    this.SHARDS = this.quality ? 420 : 160; this.shardList = [];
    this.shards = new THREE.InstancedMesh(this.geo.shard, shardMat, this.SHARDS);
    this.shards.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.SHARDS * 3).fill(1), 3);
    this.shards.frustumCulled = false; this.shards.count = 0; this.scene.add(this.shards);
    this.rings = new THREE.InstancedMesh(new THREE.TorusGeometry(.4, .035, 8, 28), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 12);
    this.rings.frustumCulled = false; this.rings.count = 0; this.scene.add(this.rings);
  }
  buildEffects() {
    // sparks: points that add their light to the picture
    this.SPARKS = this.quality ? 700 : 260; this.sparkList = [];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.SPARKS * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.SPARKS * 3), 3)); g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(this.SPARKS), 1));
    this.sparks = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScale: { value: 1 } },
      vertexShader: 'attribute float size;attribute vec3 color;varying vec3 vC;uniform float uScale;void main(){vC=color;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=size*uScale/-mv.z;gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'varying vec3 vC;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vC*smoothstep(.5,.0,d)*1.6,1.);}' }));
    this.sparks.frustumCulled = false; this.scene.add(this.sparks);
    // shock rings on the field
    this.waves = [];
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })); m.visible = false; m.position.z = .4; this.scene.add(m); this.waves.push({ m, t: 9, life: .5, size: 3 }); }
    // the aim line and the ring that shows where the ball will sit
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: .9 }), 48);
    this.dots.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(48 * 3).fill(1), 3); this.dots.frustumCulled = false; this.dots.count = 0; this.scene.add(this.dots);
    this.ghost = new THREE.Mesh(new THREE.TorusGeometry(.46, .03, 8, 36), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: .8 })); this.ghost.visible = false; this.scene.add(this.ghost);
    this.muzzle = new THREE.Mesh(new THREE.SphereGeometry(.5, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); this.scene.add(this.muzzle);
  }
  buildPost() {
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .6, .5, .96); this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FINAL_PASS); this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());
  }

  /* ---------- size and camera ---------- */
  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, dpr = Math.min(devicePixelRatio || 1, [1, 1.5, 2][this.quality]);
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
    this.bloom.resolution.set(w * dpr * .5, h * dpr * .5);
    const aspect = w / h, t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const B = this.bounds || { w: 11.6, low: -2.5, lowTall: -4.1, high: 15.4 }, needW = B.w, low = aspect < .8 ? B.lowTall : B.low, high = B.high;   // phones keep the cannon clear of the bottom HUD row
    // tall screens: fit the width and keep the cannon at the bottom; wide screens: fit the height
    const dist = Math.max((high - low) / 2 / t, needW / 2 / (t * aspect)) + 1;
    const seen = 2 * dist * t, cy = aspect < .8 ? low + seen / 2 - Math.min(1.5, (seen - (high - low)) * .25) : (low + high) / 2;
    this.camera.aspect = aspect; this.camera.position.set(0, cy - dist * .07, dist); this.camera.lookAt(0, cy, 0); this.camera.updateProjectionMatrix();
    this.home = this.camera.position.clone(); this.lookY = cy;
    this.final.uniforms.uAspect.value = aspect; this.sparks.material.uniforms.uScale.value = h * dpr * .9;
  }
  /* Where a point of the field is on the page, in CSS pixels. */
  project(x, y) { const v = new THREE.Vector3(x, y, 0).project(this.camera); return { x: (v.x * .5 + .5) * this.w, y: (.5 - v.y * .5) * this.h }; }
  /* The cannon angle that points at a spot on the page. */
  angleAt(clientX, clientY) { const hit = this.pointAt(clientX, clientY); return hit ? Math.atan2(Math.max(.05, hit[1]), hit[0]) : null; }
  /* The spot on the field under a spot on the page. */
  pointAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect(), ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit) ? [hit.x, hit.y] : null;
  }

  /* ---------- a new sector ---------- */
  setZone(z) {
    if (this.zone === z) return; this.zone = z;
    const look = ZONE_LOOK[z], u = this.skyUniforms, accent = new THREE.Color(look.accent);
    for (const k of ['c0', 'c1', 'c2', 'nebA', 'nebB']) u[k].value.set(...look[k]); u.seed.value = look.seed;
    this.cardA.material.color.copy(accent).multiplyScalar(6); this.cardB.material.color.copy(accent).multiplyScalar(4);
    this.cards.visible = false; this.bgCam.update(this.renderer, this.skyScene);
    this.cards.visible = true; this.envCam.update(this.renderer, this.skyScene);
    if (this.envMap) this.envMap.dispose();
    this.envMap = this.pmrem.fromCubemap(this.envTarget.texture).texture; this.scene.environment = this.envMap;
    this.glowMat.color.copy(accent).multiplyScalar(1.05 / Math.max(.45, accent.r * .3 + accent.g * .6 + accent.b * .1)); this.wallMat.uniforms.uColor.value.copy(accent); this.zoneLight.color.copy(accent);
    this.accent = accent;
  }
  load(game) {
    this.game = game; this.setZone(game.cfg.zone);
    this.grid.clear(); this.loose = []; this.pending = []; this.pressAnim = 0; this.shotBall = null;
    let i = 0;
    for (const b of game.cells.values()) this.grid.set(key(b.r, b.c), { r: b.r, c: b.c, color: b.color, kind: b.kind, ox: 0, oy: 0, vx: 0, vy: 0, scale: 0, grow: -0.012 * (i++) - b.r * .03, spin: rnd(6.28) });
    this.wallMat.uniforms.uLine.value = game.line() - 5.9;
  }

  /* ---------- what just happened in the game ---------- */
  handle(e) {
    const g = this.game;
    if (e.type === 'fire') { this.recoil = 1; this.shotBall = { color: e.color, power: e.power, spin: 0 }; this.muzzle.material.opacity = .9; this.muzzle.material.color.set(e.power === 'none' ? BALL_COLORS[e.color] : 0xffffff); this.burst(...this.tip(1.9), e.power === 'none' ? BALL_COLORS[e.color] : 0xffffff, 10, 4, .35); }
    else if (e.type === 'bounce') { this.burst(e.x + Math.sign(e.x) * .45, e.y, this.accent.getHex(), 8, 3.5, .3); this.ring(e.x, e.y, this.accent.getHex(), 1.3, .3); }
    else if (e.type === 'stick') {
      const p = g.pos(e.r, e.c);
      this.grid.set(key(e.r, e.c), { r: e.r, c: e.c, color: e.color, kind: 'n', ox: 0, oy: 0, vx: 0, vy: 0, scale: 1, grow: 1, spin: rnd(6.28), bump: 1 });
      for (const b of this.grid.values()) { const q = g.pos(b.r, b.c), dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy); if (d > .1 && d < 2.3) { const f = (2.3 - d) * 1.6; b.vx += (dx / d) * f; b.vy += (dy / d) * f; } }
      this.shotBall = null;
    } else if (e.type === 'pop') {
      const big = e.cells.length >= 7 || e.kind !== 'pop';
      e.cells.forEach((c) => { const b = this.grid.get(key(c.r, c.c)); if (!b) return; this.grid.delete(key(c.r, c.c)); this.pending.push({ b, x: c.x, y: c.y, at: this.time + Math.hypot(c.x - e.x, c.y - e.y) * .045, order: this.pending.length }); });
      this.popups.push({ text: '+' + e.gain, x: e.x, y: e.y, kind: e.combo > 1 ? 'combo' : '' }); if (e.combo > 1) this.popups.push({ text: '×' + e.combo + ' CHAIN', x: e.x, y: e.y + .9, kind: 'chain' });
      this.shake = Math.max(this.shake, big ? .5 : .16); this.ab = Math.max(this.ab, big ? 1 : .35); this.flash.intensity = big ? 26 : 11; this.flash.position.set(e.x, e.y, 3);
      if (big) this.shock(e.x, e.y); this.shotBall = null;
    } else if (e.type === 'fall') {
      for (const c of e.cells) { const b = this.grid.get(key(c.r, c.c)); if (!b) continue; this.grid.delete(key(c.r, c.c)); this.loose.push({ ...b, x: c.x, y: c.y, vx: rnd(-1.6, 1.6), vy: rnd(0, 2.5), wait: rnd(.02, .22), spinV: rnd(-6, 6), falling: true }); }
      this.shake = Math.max(this.shake, Math.min(.7, .15 + e.cells.length * .04));
    } else if (e.type === 'power') {
      this.shotBall = null; this.shock(e.x, e.y); this.shake = .8; this.ab = 1.4; this.tint.set(.12, .12, .16);
      if (e.power === 'bolt') for (let x = -WALL; x <= WALL; x += .35) this.burst(x, e.y, 0xffffff, 3, 5, .5);
      else this.burst(e.x, e.y, 0xffffff, 60, 9, .7);
    } else if (e.type === 'bomb') { const p = g.pos(e.r, e.c); this.ring(p[0], p[1], 0xffffff, 4.2, .45); this.burst(p[0], p[1], 0xffe9a0, 30, 8, .6); this.shake = Math.max(this.shake, .6); }
    else if (e.type === 'press') { this.pressAnim = ROW_H; this.shake = Math.max(this.shake, .45); const y = g.ceiling(); for (const sx of [-1, 1]) for (let i = 0; i < 14; i++) this.burst(sx * (WALL + .1), y + rnd(-.3, 1.2), 0xfbf000, 1, 3, .5); }
    else if (e.type === 'won') { this.shock(0, 6.5); this.slow = .35; this.ab = 1.2; for (let i = 0; i < 6; i++) this.burst(rnd(-4, 4), rnd(3, 11), BALL_COLORS[i % 6], 14, 9, 1.1); }
    else if (e.type === 'lost') { this.tint.set(.5, .02, .05); this.shake = 1; this.ab = 1.5; for (const [k, b] of this.grid) { const p = g.pos(b.r, b.c); this.loose.push({ ...b, x: p[0], y: p[1], vx: rnd(-2, 2), vy: rnd(0, 3), wait: rnd(0, .5), spinV: rnd(-6, 6), falling: true, dead: true }); this.grid.delete(k); } }
  }
  tip(d) { return [Math.cos(this.aim) * d, Math.sin(this.aim) * d]; }
  burst(x, y, hex, count, speed, life) {
    if (!this.fx) count = Math.ceil(count / 4);
    this.color.set(hex);
    for (let i = 0; i < count; i++) { if (this.sparkList.length >= this.SPARKS) this.sparkList.shift(); const a = rnd(6.283), v = rnd(.3, 1) * speed; this.sparkList.push({ x, y, z: (this.fxZ || 0) + rnd(-.2, .4), vx: Math.cos(a) * v, vy: Math.sin(a) * v + 1, vz: rnd(-1, 2), life: life * rnd(.6, 1.2), max: life, r: this.color.r, g: this.color.g, b: this.color.b, size: rnd(.5, 1.4) }); }
  }
  ring(x, y, hex, size, life) { const w = this.waves.find((o) => o.t >= o.life) || this.waves[0]; w.t = 0; w.life = life; w.size = size; w.m.position.set(x, y, .4 + (this.fxZ || 0)); w.m.material.color.set(hex); w.m.visible = true; }
  shock(x, y) { const p = this.project(x, y); this.wave = { t: 0, x: p.x / this.w, y: 1 - p.y / this.h }; this.ring(x, y, 0xffffff, 6, .5); }
  shatter(x, y, color, kind, hard) {
    const hex = kind === 'stone' ? 0x9aa4b8 : BALL_COLORS[color], n = this.fx ? (hard ? 9 : 6) : 3;
    this.color.set(hex);
    for (let i = 0; i < n; i++) { if (this.shardList.length >= this.SHARDS) this.shardList.shift(); const a = rnd(6.283), v = rnd(2, 7); this.shardList.push({ x, y, z: (this.fxZ || 0) + rnd(-.2, .3), vx: Math.cos(a) * v, vy: Math.sin(a) * v + 2, vz: rnd(-1, 4), rx: rnd(6), ry: rnd(6), sx: rnd(-12, 12), sy: rnd(-12, 12), life: rnd(.5, 1), max: 1, s: rnd(.9, 2.1), r: this.color.r, g: this.color.g, b: this.color.b }); }
    this.burst(x, y, hex, hard ? 14 : 9, 6, .5); this.ring(x, y, hex, 1.7, .32);
  }

  /* ---------- every frame ---------- */
  /* Quality check, size, slow motion. Returns the time step to animate with. */
  beginFrame(dtReal, state) {
    this.fpsT += dtReal; this.fpsN++;
    if (this.fpsT > 3) { if (!this.pin && this.fpsN / this.fpsT < 32 && this.quality > 0 && state === 'playing') { this.quality--; this.w = 0; } this.fpsT = 0; this.fpsN = 0; }
    this.resize();
    this.slow += (1 - this.slow) * Math.min(1, dtReal * 1.6);
    const dt = dtReal * this.slow; this.time += dt; return dt;
  }
  update(dtReal, state) {
    if (!this.arena) return;
    const dt = this.beginFrame(dtReal, state), g = this.game;
    const D = this.dummy, col = this.color; let n = 0, rings = 0;
    const put = (x, y, z, scale, color, kind, spin, glow = 1) => {
      if (n >= this.MAX) return;
      D.position.set(x, y, z); D.rotation.set(0, 0, 0); D.scale.setScalar(scale); D.updateMatrix(); this.shells.setMatrixAt(n, D.matrix);
      if (kind === 'stone') col.copy(STONE); else col.set(BALL_COLORS[color] ?? 0xffffff);
      this.shells.instanceColor.setXYZ(n, col.r, col.g, col.b);
      D.rotation.set(spin * .7, spin, spin * .4); D.scale.setScalar(scale * (kind === 'stone' ? 1.5 : kind === 'bomb' ? 1.05 + .12 * Math.sin(this.time * 7) : 1.18)); D.updateMatrix(); this.gems.setMatrixAt(n, D.matrix);
      if (kind === 'stone') col.multiplyScalar(.25); else col.multiplyScalar(glow);
      this.gems.instanceColor.setXYZ(n, col.r, col.g, col.b); n++;
      if (kind === 'bomb' && rings < 12) { D.rotation.set(Math.PI / 2 + Math.sin(this.time * 2 + x) * .5, this.time * 2.4 + x, 0); D.scale.setScalar(scale); D.updateMatrix(); this.rings.setMatrixAt(rings++, D.matrix); }
    };
    // the field
    this.pressAnim = Math.max(0, this.pressAnim - dt * 2.4);
    const ease = this.pressAnim * this.pressAnim / ROW_H;
    let lowest = 99;
    if (g) for (const b of this.grid.values()) {
      const p = g.pos(b.r, b.c);
      b.vx += (-b.ox * 90 - b.vx * 9) * dt; b.vy += (-b.oy * 90 - b.vy * 9) * dt; b.ox += b.vx * dt; b.oy += b.vy * dt;
      b.grow = Math.min(1, b.grow + dt * 3.2); b.scale = b.grow <= 0 ? 0 : 1 + Math.sin(b.grow * Math.PI) * .18 * (b.grow < 1 ? 1 : 0);
      if (b.grow > 0 && b.grow < 1) b.scale = b.grow * (1 + (1 - b.grow) * .4);
      if (b.bump) { b.bump = Math.max(0, b.bump - dt * 6); b.scale = 1 + Math.sin(b.bump * Math.PI) * .12; }
      b.spin += dt * .5; lowest = Math.min(lowest, p[1]);
      if (b.scale > 0) put(p[0] + b.ox * .12, p[1] + b.oy * .12 + ease, 0, b.scale, b.color, b.kind, b.spin, 1);
    }
    // pops, one after the other
    this.pending = this.pending.filter((p) => { if (this.time < p.at) { const q = 1 + (1 - Math.max(0, p.at - this.time) / .3) * .12; put(p.x, p.y, 0, q, p.b.color, p.b.kind, p.b.spin, 1.35); return true; } this.shatter(p.x, p.y, p.b.color, p.b.kind, false); this.onPop && this.onPop(p.order); return false; });
    // balls coming down
    this.loose = this.loose.filter((b) => {
      if (b.wait > 0) { b.wait -= dt; put(b.x, b.y, 0, 1, b.color, b.kind, b.spin, 1); return true; }
      b.vy -= 26 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.spin += b.spinV * dt;
      if (Math.abs(b.x) > WALL - .5) { b.x = Math.sign(b.x) * (WALL - .5); b.vx *= -.6; }
      if (b.y < -1.0) { this.shatter(b.x, -1.0, b.color, b.kind, true); this.onDrop && this.onDrop(); return false; }
      put(b.x, b.y, .15, 1, b.dead ? -1 : b.color, b.dead ? 'stone' : b.kind, b.spin, 1.3); return true;
    });
    // the cannon, the loaded ball, the next ball and the ball in flight
    this.recoil = Math.max(0, this.recoil - dt * 5);
    const ax = Math.cos(this.aim), ay = Math.sin(this.aim), back = -Math.sin(this.recoil * Math.PI) * .32;
    this.barrel.rotation.z = this.aim - Math.PI / 2; this.barrel.position.set(ax * back, ay * back, 0);
    this.muzzle.material.opacity = Math.max(0, this.muzzle.material.opacity - dt * 5); this.muzzle.position.set(ax * 2, ay * 2, 0); this.muzzle.scale.setScalar(1 + (1 - this.muzzle.material.opacity) * 1.2);
    if (g) {
      const playing = state !== 'dead';
      if (g.ball && this.shotBall) { this.shotBall.spin += dt * 9; put(g.ball.x, g.ball.y, 0, 1, g.ball.power === 'none' ? g.ball.color : -1, g.ball.power === 'none' ? 'n' : 'power', this.shotBall.spin, 2); if (this.fx && Math.random() < .7) this.burst(g.ball.x, g.ball.y, g.ball.power === 'none' ? BALL_COLORS[g.ball.color] : 0xffffff, 1, 1.2, .35); }
      if (playing && !g.ball && this.recoil < .25) put(ax * 1.72, ay * 1.72, 0, .92 + .04 * Math.sin(this.time * 5), g.power === 'none' ? g.current : -1, g.power === 'none' ? 'n' : 'power', this.time * 1.5, 1.5);
      if (playing) put(-2.55, -.72, .5, .78, g.next, 'n', this.time * .8, 1);
      // the aim line
      let dots = 0; this.ghost.visible = false;
      if (this.guide && state === 'playing' && !g.ball) {
        const path = g.trace(this.aim), flow = (this.time * 2.2) % 1; col.set(g.power === 'none' ? BALL_COLORS[g.current] : 0xffffff);
        let travelled = 2.3 - flow * .55;
        for (let i = 1; i < path.points.length && dots < 48; i++) {
          const a = path.points[i - 1], z = path.points[i], len = Math.hypot(z[0] - a[0], z[1] - a[1]);
          for (; travelled < len && dots < 48; travelled += .55) { const t = travelled / len; D.position.set(a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t, .1); D.rotation.set(0, 0, 0); D.scale.setScalar(1 - dots * .012); D.updateMatrix(); this.dots.setMatrixAt(dots, D.matrix); this.dots.instanceColor.setXYZ(dots, col.r, col.g, col.b); dots++; }
          travelled -= len;
        }
        if (path.cell) { const p = g.pos(path.cell.r, path.cell.c); this.ghost.position.set(p[0], p[1], .1); this.ghost.material.color.copy(col); this.ghost.scale.setScalar(1 + .06 * Math.sin(this.time * 8)); this.ghost.visible = true; }
      }
      this.dots.count = dots; this.dots.instanceMatrix.needsUpdate = true; this.dots.instanceColor.needsUpdate = true;
      this.press.position.y = g.ceiling() + ease;
      const danger = THREE.MathUtils.clamp(1 - (lowest - (g.line() + .5)) / (ROW_H * 3), 0, 1);
      this.wallMat.uniforms.uHot.value += ((lowest < 90 ? danger : 0) - this.wallMat.uniforms.uHot.value) * Math.min(1, dt * 4); this.danger = danger;
    }
    this.shells.count = n; this.gems.count = n; this.rings.count = rings;
    for (const m of [this.shells, this.gems, this.rings]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.finishFrame(dt, dtReal);
  }
  /* Shards, sparks, rings, camera shake and the picture effects; then draw. */
  finishFrame(dt, dtReal) {
    const D = this.dummy;
    let s = 0;
    this.shardList = this.shardList.filter((p) => { p.life -= dt; if (p.life <= 0) return false; p.vy -= 18 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.sx * dt; p.ry += p.sy * dt; D.position.set(p.x, p.y, p.z); D.rotation.set(p.rx, p.ry, 0); D.scale.setScalar(p.s * Math.min(1, p.life * 3)); D.updateMatrix(); this.shards.setMatrixAt(s, D.matrix); this.shards.instanceColor.setXYZ(s, p.r, p.g, p.b); s++; return true; });
    this.shards.count = s; this.shards.instanceMatrix.needsUpdate = true; this.shards.instanceColor.needsUpdate = true;
    // sparks
    const sp = this.sparks.geometry.attributes; let k = 0;
    this.sparkList = this.sparkList.filter((p) => { p.life -= dt; if (p.life <= 0) return false; p.vy -= 7 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const f = Math.min(1, p.life / p.max * 1.6); sp.position.setXYZ(k, p.x, p.y, p.z); sp.color.setXYZ(k, p.r * f, p.g * f, p.b * f); sp.size.setX(k, p.size * (.5 + f)); k++; return true; });
    this.sparks.geometry.setDrawRange(0, k); sp.position.needsUpdate = sp.color.needsUpdate = sp.size.needsUpdate = true;
    for (const w of this.waves) { if (w.t >= w.life) { w.m.visible = false; continue; } w.t += dt; const q = w.t / w.life; w.m.scale.setScalar(.2 + q * w.size); w.m.material.opacity = (1 - q) * .9; }
    // light, camera shake and the picture effects
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 70);
    this.shake = Math.max(0, this.shake - dt * 2.2); this.ab = Math.max(0, this.ab - dt * 2.6); this.tint.multiplyScalar(Math.max(0, 1 - dt * 2.2));
    const sh = this.fx ? this.shake * this.shake * .5 : 0;
    this.camera.position.set(this.home.x + rnd(-sh, sh) + Math.sin(this.time * .23) * .12, this.home.y + rnd(-sh, sh) + Math.cos(this.time * .19) * .08, this.home.z); this.camera.lookAt(0, this.lookY, 0);
    this.stars.rotation.y = this.time * .004; this.wallMat.uniforms.uTime.value = this.time;
    this.warmMat.color.setHex(0xfbf000).multiplyScalar(1.3 + .5 * Math.sin(this.time * 3) + (this.danger || 0) * 1.2 * (.5 + .5 * Math.sin(this.time * 10)));
    this.wave.t += dtReal; const fu = this.final.uniforms;
    fu.uAb.value = this.fx ? this.ab : 0; fu.uTint.value.copy(this.tint); fu.uTime.value = this.time % 10; fu.uWave.value.set(this.wave.x, this.wave.y, this.wave.t * 1.3, this.fx ? Math.max(0, 1 - this.wave.t * 1.6) : 0);
    this.bloom.enabled = this.fx && this.quality > 0; this.bloom.strength = (this.quality > 1 ? .6 : .42) + this.ab * .25;
    if (this.fx || this.tint.lengthSq() > 1e-4) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
  destroy() { this.renderer.dispose(); this.pmrem.dispose(); this.bgTarget.dispose(); this.envTarget.dispose(); }
}
