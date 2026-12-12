// Everything drawn in 3D: the Blender-built table and room, cards, chips, droids, lights and effects.
// It is told what the table looks like (sync) and what just happened (the fx calls); it decides nothing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import glbBytes from '../models.glb';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FELT_Y = 0.7604, TRACK_Y = 0.766, HALF = 0.65;
const A = 27.7 * Math.PI / 180, S = Math.sin(A), C = Math.cos(A);
// Eight places round the table, clockwise seen from above, starting at the middle of the near long side.
const FRAMES = [
  [0, 0, 0, 1], [-HALF, 0, -S, C], [-HALF, 0, -1, 0], [-HALF, 0, -S, -C],
  [0, 0, 0, -1], [HALF, 0, S, -C], [HALF, 0, 1, 0], [HALF, 0, S, C],
].map(([cx, cz, nx, nz]) => ({ c: V(cx, 0, cz), n: V(nx, 0, nz), t: V(nz, 0, -nx) }));
const DENOMS = [[25000, '#38e8ff', '#0b1230'], [5000, '#fbf000', '#111111'], [1000, '#d9a520', '#111111'], [500, '#7a3ff0', '#ffffff'], [100, '#17181f', '#ffffff'], [25, '#1e9e4a', '#ffffff']];
const CHIP_H = 0.0052;
const ease = (x) => 1 - Math.pow(1 - x, 3);
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// ---------- textures painted in code ----------
function suitPath(g, s, x, y, r) {
  g.beginPath();
  if (s === 1) { g.moveTo(x, y + r * 0.9); g.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.7, y - r * 1.1, x, y - r * 0.35); g.bezierCurveTo(x + r * 0.7, y - r * 1.1, x + r * 1.5, y - r * 0.1, x, y + r * 0.9); }
  else if (s === 2) { g.moveTo(x, y - r); g.lineTo(x + r * 0.75, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.75, y); g.closePath(); }
  else if (s === 0) { g.moveTo(x, y - r); g.bezierCurveTo(x + r * 0.5, y - r * 0.4, x + r * 1.3, y + r * 0.1, x + r * 0.55, y + r * 0.6); g.bezierCurveTo(x + r * 0.3, y + r * 0.75, x + r * 0.1, y + r * 0.6, x + r * 0.08, y + r * 0.45); g.lineTo(x + r * 0.3, y + r); g.lineTo(x - r * 0.3, y + r); g.lineTo(x - r * 0.08, y + r * 0.45); g.bezierCurveTo(x - r * 0.1, y + r * 0.6, x - r * 0.3, y + r * 0.75, x - r * 0.55, y + r * 0.6); g.bezierCurveTo(x - r * 1.3, y + r * 0.1, x - r * 0.5, y - r * 0.4, x, y - r); }
  else { g.arc(x, y - r * 0.45, r * 0.42, 0, 7); g.moveTo(x - r * 0.05, y + r * 0.2); g.arc(x - r * 0.47, y + r * 0.2, r * 0.42, 0, 7); g.moveTo(x + r * 0.89, y + r * 0.2); g.arc(x + r * 0.47, y + r * 0.2, r * 0.42, 0, 7); g.moveTo(x + r * 0.1, y + r * 0.1); g.lineTo(x + r * 0.3, y + r); g.lineTo(x - r * 0.3, y + r); g.lineTo(x - r * 0.1, y + r * 0.1); }
  g.fill();
}
function cardAtlas() {
  const W = 168, H = 235, cv = document.createElement('canvas'); cv.width = W * 13; cv.height = H * 4;
  const g = cv.getContext('2d'); const cols = ['#101216', '#e0162b', '#1466e0', '#0c9a3c'];
  for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) {
    const x = r * W, y = s * H;
    const bg = g.createLinearGradient(x, y, x, y + H); bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#e9ecf2'); g.fillStyle = bg; g.fillRect(x, y, W, H);
    g.fillStyle = cols[s]; g.textAlign = 'center'; g.textBaseline = 'middle';
    const label = '23456789TJQKA'[r] === 'T' ? '10' : '23456789TJQKA'[r];
    g.font = `800 ${label === '10' ? 84 : 96}px "Arial Black", Arial, sans-serif`;
    g.fillText(label, x + 52, y + 62);
    suitPath(g, s, x + 52, y + 150, 30);
    g.globalAlpha = 0.92; suitPath(g, s, x + 116, y + 150, 52); g.globalAlpha = 1;
    if (r >= 9 && r <= 11) { g.globalAlpha = 0.12; g.fillRect(x + 84, y + 14, 70, 70); g.globalAlpha = 1; g.font = '800 54px "Arial Black", Arial'; g.fillText('JQK'[r - 9], x + 119, y + 51); }
    if (r === 12) { g.globalAlpha = 0.9; suitPath(g, s, x + 122, y + 52, 26); g.globalAlpha = 1; }
  }
  return cv;
}
function cardBack() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 358; const g = cv.getContext('2d');
  g.fillStyle = '#0b1230'; g.fillRect(0, 0, 256, 358);
  g.strokeStyle = '#fbf000'; g.lineWidth = 7; g.strokeRect(16, 16, 224, 326);
  g.save(); g.beginPath(); g.rect(26, 26, 204, 306); g.clip(); g.strokeStyle = '#23408a'; g.lineWidth = 2;
  for (let i = -400; i < 700; i += 18) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 358, 358); g.stroke(); g.beginPath(); g.moveTo(i, 358); g.lineTo(i + 358, 0); g.stroke(); }
  g.restore();
  g.fillStyle = '#0b1230'; g.beginPath(); g.arc(128, 179, 52, 0, 7); g.fill(); g.strokeStyle = '#fbf000'; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#fbf000'; g.font = '900 64px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('R', 128, 183);
  return cv;
}
function feltCanvas() {
  const W = 2048, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const rg = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 900); rg.addColorStop(0, '#16407a'); rg.addColorStop(0.55, '#0d2a55'); rg.addColorStop(1, '#06142c');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;   // felt grain
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const stadium = (r) => { g.beginPath(); g.moveTo(W / 2 - 520, H / 2 - r); g.lineTo(W / 2 + 520, H / 2 - r); g.arc(W / 2 + 520, H / 2, r, -Math.PI / 2, Math.PI / 2); g.lineTo(W / 2 - 520, H / 2 + r); g.arc(W / 2 - 520, H / 2, r, Math.PI / 2, 1.5 * Math.PI); g.closePath(); };
  g.shadowColor = '#fbf000'; g.shadowBlur = 18; g.strokeStyle = 'rgba(251,240,0,.75)'; g.lineWidth = 5; stadium(300); g.stroke();
  g.shadowBlur = 0; g.strokeStyle = 'rgba(56,232,255,.28)'; g.lineWidth = 2; stadium(318); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.10)';
  g.font = '900 120px "Arial Black", Arial'; g.fillText('RARIBLE DROID', W / 2, H / 2 - 6);
  g.font = '700 30px Arial'; g.fillStyle = 'rgba(251,240,0,.38)'; g.fillText("NO-LIMIT TEXAS HOLD'EM", W / 2, H / 2 + 92);
  return cv;
}
function buttonCanvas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#fbf000'; g.lineWidth = 10; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
  g.fillStyle = '#0b1230'; g.font = '900 70px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D', 64, 68);
  return cv;
}
const tex = (cv, aniso = 8) => { const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAb: { value: 0.0008 }, uVig: { value: 1.05 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAb, uVig; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){ vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec3 c = vec3(texture2D(tDiffuse, vUv + d * uAb * (1.0 + r2 * 6.0)).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - d * uAb * (1.0 + r2 * 6.0)).b);
      c *= 1.0 - smoothstep(0.18, 0.95, r2 * uVig * 1.6) * 0.78;
      c += (h(vUv * 800.0) - 0.5) * 0.022;
      gl_FragColor = vec4(c, 1.0); }`,
};

export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas; this.tweens = []; this.cards = new Map(); this.sig = new Map(); this.flyers = []; this.rings = [];
    this.mySeat = -1; this.viewSlot = 0; this.mode = 'menu'; this.time = 0; this.punch = 0; this.shake = 0; this.active = -1; this.activeFrac = 1;
    this.seatState = []; this.lastHand = -1;
  }
  slot(seat) { return this.mySeat >= 0 ? (seat - this.mySeat + this.viewSlot + 8) % 8 : seat; }
  at(seat, r, y = FELT_Y, side = 0) { const f = FRAMES[this.slot(seat)]; return V(f.c.x + f.n.x * r + f.t.x * side, y, f.c.z + f.n.z * r + f.t.z * side); }
  frameOf(seat) { return FRAMES[this.slot(seat)]; }
  get me() { return FRAMES[this.viewSlot]; }
  get portrait() { return this.viewSlot === 2; }
  boardPos(i) { const m = this.me, off = this.portrait ? 0.30 : 0; return V(m.n.x * off + m.t.x * (i - 2) * 0.178, FELT_Y, m.n.z * off + m.t.z * (i - 2) * 0.178); }
  potPos() { return this.portrait ? V(0.12, FELT_Y, 0) : V(-0.64, FELT_Y, 0); }
  deckPos() { return this.portrait ? V(0.5, FELT_Y + 0.02, 0) : V(0.64, FELT_Y + 0.02, 0); }

  async init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.mobile = matchMedia('(pointer: coarse)').matches;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x020308); sc.fog = new THREE.FogExp2(0x020308, 0.045);
    const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);

    const loader = new GLTFLoader();
    const buf = glbBytes.buffer.slice(glbBytes.byteOffset, glbBytes.byteOffset + glbBytes.byteLength);
    const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
    const node = (n) => gltf.scene.children.find((c) => c.name === n);
    const prep = (o, cast = true, recv = true) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = recv; m.material.envMapIntensity = 0.22; } }); return o; };
    const byMat = (o, name) => { let hit = null; o.traverse((m) => { if (m.isMesh && m.material.name === name) hit = m; }); return hit; };

    // room + table
    const room = prep(node('Room'), false, true); sc.add(room);
    const table = this.table = prep(node('Table')); sc.add(table);
    const felt = byMat(table, 'Felt'); felt.material.map = tex(feltCanvas(), r.capabilities.getMaxAnisotropy()); felt.material.color.set(0xffffff); felt.material.roughness = 0.96; felt.material.envMapIntensity = 0.05; felt.castShadow = false;
    this.leds = []; sc.traverse((m) => { if (m.isMesh && /^Led|SeatGlow|LampGlow/.test(m.material.name)) this.leds.push(m.material); });

    // lights
    sc.add(new THREE.HemisphereLight(0x8fa6ff, 0x05060a, 0.16));
    const key = this.key = new THREE.SpotLight(0xfff1d6, 13, 9, 0.9, 0.75, 1.4); key.position.set(0, 3.1, 0); key.target.position.set(0, 0.7, 0);
    key.castShadow = true; key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048); key.shadow.bias = -0.0004; key.shadow.radius = 5; key.shadow.camera.near = 0.5; key.shadow.camera.far = 5;
    sc.add(key, key.target);
    const rimA = new THREE.PointLight(0x38e8ff, 5, 12); rimA.position.set(-4.5, 2.2, -3); const rimB = new THREE.PointLight(0xfbf000, 3.5, 12); rimB.position.set(4.5, 2.0, 3.2); sc.add(rimA, rimB);
    const under = new THREE.PointLight(0xfbf000, 0.8, 3.5); under.position.set(0, 0.25, 0); sc.add(under);
    const act = this.actLight = new THREE.SpotLight(0xffffff, 0, 6, 0.24, 0.55, 1.2); act.position.set(0, 2.6, 0); sc.add(act, act.target);

    // seats: chair + droid, one set per seat with its own colour
    const chair = node('Chair'), body = node('DroidBody'), head = node('DroidHead');
    this.seatG = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group(), mats = {};
      const own = (o) => { const c = o.clone(); c.traverse((m) => { if (m.isMesh && ['Suit', 'Eye', 'SeatGlow'].includes(m.material.name)) { mats[m.material.name] = mats[m.material.name] || m.material.clone(); m.material = mats[m.material.name]; } }); return prep(c); };
      const ch = own(chair), bd = own(body), hd = own(head); hd.position.set(0, 1.07, -0.02);
      const droid = new THREE.Group(); droid.add(bd, hd); g.add(ch, droid);
      g.visible = false; sc.add(g);
      this.seatG.push({ g, droid, head: hd, mats, look: new THREE.Quaternion(), bounce: 0, droop: 0 });
    }

    // cards
    const cardNode = node('Card');
    this.atlas = tex(cardAtlas(), r.capabilities.getMaxAnisotropy());
    this.backMat = new THREE.MeshStandardMaterial({ map: tex(cardBack()), roughness: 0.45 });
    this.edgeMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.6 });
    this.cardGeo = { front: byMat(cardNode, 'CardFront').geometry, back: byMat(cardNode, 'CardBack').geometry, edge: byMat(cardNode, 'CardEdge').geometry };
    this.glowGeo = new THREE.PlaneGeometry(0.108, 0.146).rotateX(-Math.PI / 2);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });

    // dealer button
    const btn = this.button = prep(node('Button')); byMat(btn, 'ButtonTop').material.map = tex(buttonCanvas()); btn.visible = false; sc.add(btn);

    // chips: one instanced mesh per value, colours baked into the vertices
    const chipNode = node('Chip'); this.chips = [];
    for (const [value, base, stripe] of DENOMS) {
      const parts = []; chipNode.traverse((m) => {
        if (!m.isMesh) return; const gq = m.geometry.clone(); const n = gq.attributes.position.count, col = new Float32Array(n * 3);
        const c = new THREE.Color(m.material.name === 'ChipBase' ? base : m.material.name === 'ChipStripe' ? stripe : base).convertSRGBToLinear();
        if (m.material.name === 'ChipInlay') c.lerp(new THREE.Color(stripe).convertSRGBToLinear(), 0.18);
        for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
        gq.setAttribute('color', new THREE.BufferAttribute(col, 3)); gq.deleteAttribute('uv'); parts.push(gq);
      });
      const geo = mergeGeometries(parts, false);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.25 });
      const im = new THREE.InstancedMesh(geo, mat, 420); im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false; sc.add(im);
      this.chips.push({ value, im, geo, mat });
    }
    for (let i = 0; i < 36; i++) { const m = new THREE.Mesh(this.chips[1].geo, this.chips[1].mat); m.visible = false; m.castShadow = true; sc.add(m); this.flyers.push({ m, t: 1 }); }

    // turn timer: a glowing arc on the felt round the player's cards
    this.ringGeo = new THREE.RingGeometry(0.155, 0.172, 72, 1, Math.PI / 2, Math.PI * 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(this.ringGeo, this.ringMat); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; sc.add(this.ring);
    this.ringBg = new THREE.Mesh(new THREE.RingGeometry(0.155, 0.172, 72), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false })); this.ringBg.rotation.x = -Math.PI / 2; this.ringBg.visible = false; sc.add(this.ringBg);
    // shockwaves and the winner's beam
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; sc.add(m); this.rings.push({ m, t: 1 }); }
    const beamGeo = new THREE.CylinderGeometry(0.05, 0.42, 2.6, 32, 1, true); beamGeo.translate(0, 1.3, 0);
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.beam.visible = false; sc.add(this.beam);

    // particles
    const N = this.pN = 700; this.pPos = new Float32Array(N * 3); this.pCol = new Float32Array(N * 3); this.pVel = new Float32Array(N * 3); this.pLife = new Float32Array(N); this.pNext = 0;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    const dot = document.createElement('canvas'); dot.width = dot.height = 64; const dg = dot.getContext('2d'); const grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, 'rgba(255,255,255,.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); dg.fillStyle = grd; dg.fillRect(0, 0, 64, 64);
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.points.frustumCulled = false; sc.add(this.points);
    for (let i = 0; i < N; i++) this.pPos[i * 3 + 1] = -50;
    // dust in the lamp light
    const dn = 260, dp = new Float32Array(dn * 3); for (let i = 0; i < dn; i++) { dp[i * 3] = (Math.random() - 0.5) * 5; dp[i * 3 + 1] = 0.8 + Math.random() * 2.2; dp[i * 3 + 2] = (Math.random() - 0.5) * 4; }
    const dgeo = new THREE.BufferGeometry(); dgeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dgeo, new THREE.PointsMaterial({ size: 0.012, color: 0xfff3c8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); sc.add(this.dust);

    // post-processing: bloom, then lens (vignette, grain, a touch of colour fringing)
    const comp = this.composer = new EffectComposer(r);
    comp.addPass(new RenderPass(sc, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.7, 1.0); comp.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader); comp.addPass(this.final);
    comp.addPass(new OutputPass());
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    this.camPos = V(3.6, 2.2, 3.6); this.camTgt = V(0, 0.8, 0);
    this.setQuality(/[?&]low/.test(location.search) ? 0 : 3);
    this.resize(); this.layout();
  }
  // 3 = everything, 2 = lighter shadows and resolution, 1 = no shadows, 0 = no post effects either
  setQuality(q) {
    this.quality = q; const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q >= 3 ? (this.mobile ? 1.5 : 2) : q === 2 ? 1.25 : 1));
    r.shadowMap.enabled = q >= 2; this.key.castShadow = q >= 2; this.dust.visible = q >= 2;
    this.scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; });
    if (this.w) { r.setSize(this.w, this.h, false); this.composer.setSize(this.w, this.h); }
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    const wantPortrait = h > w * 1.05;
    if (wantPortrait !== this.portrait) { this.viewSlot = wantPortrait ? 2 : 0; this.layout(); if (this.pub) this.sync(this.pub, this.myCards, true); }
    this.aim();
  }
  // where the camera sits for the table view
  aim() {
    const m = this.me, asp = this.camera.aspect, p = this.portrait;
    const back = p ? 2.5 : 2.7, up = p ? 3.05 : 2.25;
    this.basePos = V(m.c.x + m.n.x * back, up, m.c.z + m.n.z * back);
    this.baseTgt = p ? V(0.1, 0.72, 0) : V(0, 0.95, 0.1);
    const hHalf = (p ? 21 : 31) * Math.PI / 180;
    this.baseFov = Math.min(p ? 68 : 62, Math.max(p ? 50 : 36, 2 * Math.atan(Math.tan(hHalf) / asp) * 180 / Math.PI));
    const k = p ? 0.1 : 0;   // leave room at the bottom for the action buttons
    this.camera.setViewOffset(this.w, this.h * (1 + k), 0, this.h * k, this.w, this.h);
  }
  setView(mySeat) { if (mySeat === this.mySeat) return; this.mySeat = mySeat; this.layout(); this.aim(); }
  layout() {
    for (let i = 0; i < 8; i++) { const s = this.seatG[i]; const f = this.frameOf(i); s.g.position.copy(this.at(i, 1.1, 0)); s.g.rotation.y = Math.atan2(-f.n.x, -f.n.z); }
    this.sig.clear();
  }

  // ---------- tweens ----------
  tween(o, to, dur, delay = 0, arc = 0, done) {
    this.tweens = this.tweens.filter((t) => t.o !== o);
    this.tweens.push({ o, p0: null, to, dur, t: -delay, arc, done });
  }
  runTweens(dt) {
    for (const t of this.tweens) {
      t.t += dt; if (t.t < 0) continue;
      if (!t.p0) { t.p0 = t.o.position.clone(); t.q0 = t.o.quaternion.clone(); t.s0 = t.o.scale.x; if (t.to.show) t.o.visible = true; }
      const x = Math.min(1, t.t / t.dur), e = easeIO(x);
      t.o.position.lerpVectors(t.p0, t.to.pos, e); t.o.position.y += Math.sin(Math.PI * x) * t.arc;
      if (t.to.quat) t.o.quaternion.slerpQuaternions(t.q0, t.to.quat, e);
      if (t.to.scale) t.o.scale.setScalar(t.s0 + (t.to.scale - t.s0) * e);
      if (x >= 1) { t.dead = true; if (t.done) t.done(); }
    }
    this.tweens = this.tweens.filter((t) => !t.dead);
  }

  // ---------- cards ----------
  makeCard() {
    const g = new THREE.Group();
    const fm = new THREE.MeshStandardMaterial({ map: this.atlas.clone(), roughness: 0.5, envMapIntensity: 0.1 }); fm.map.repeat.set(1 / 13, 1 / 4);
    const f = new THREE.Mesh(this.cardGeo.front, fm), b = new THREE.Mesh(this.cardGeo.back, this.backMat), e = new THREE.Mesh(this.cardGeo.edge, this.edgeMat);
    const glow = new THREE.Mesh(this.glowGeo, this.glowMat.clone()); glow.position.y = -0.0006; glow.renderOrder = 2;
    for (const m of [f, b, e]) { m.castShadow = true; m.receiveShadow = true; }
    g.add(f, b, e, glow); this.scene.add(g);
    return { g, fm, glow, card: -2 };
  }
  face(c, card) { if (c.card === card) return; c.card = card; if (card >= 0) c.fm.map.offset.set((card >> 2) / 13, (card & 3) / 4); }
  cardQuat(n, up, tilt = 0, fan = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(n.x, n.z) + fan);
    if (tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), tilt));
    if (!up) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI));
    return q;
  }

  /** Make the table look like `pub`. `my` = my own two cards (only I know them). */
  sync(pub, my, instant = false) {
    this.pub = pub; this.myCards = my;
    const want = new Map(), win = new Set(), done = pub.street === 'done', res = pub.result;
    if (done && res && res.showdown) for (const p of res.pots) for (const c of p.best) win.add(c);
    const winners = new Set(); if (done && res) for (const p of res.pots) for (const w of p.wins) winners.add(w.s);
    pub.seats.forEach((s, i) => {
      const st = this.seatG[i]; st.g.visible = !!s && i !== this.mySeat;
      if (s && (st.col !== s.col)) { st.col = s.col; st.mats.Suit.color.set(s.col).lerp(new THREE.Color(0xffffff), 0.3); st.mats.Eye.emissive.set(s.col); st.mats.Eye.color.set(s.col); st.mats.SeatGlow.emissive.set(s.col); st.mats.SeatGlow.color.set(s.col); }
      if (s) { st.folded = s.folded || !s.inHand; st.winner = winners.has(i); }
      if (!s || !s.inHand || s.folded) return;
      const mine = i === this.mySeat, known = mine && my ? my : s.cards, f = this.frameOf(i);
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1; let pos, quat, scale;
        if (mine) { scale = this.portrait ? 2.0 : 1.75; pos = this.at(i, this.portrait ? 0.5 : 0.455, FELT_Y + 0.075 * scale / 1.75 + 0.012, side * 0.05 * scale); quat = this.cardQuat(f.n, true, 0.95, -side * 0.05); }
        else if (known) { scale = 1.45; pos = this.at(i, 0.37, FELT_Y + 0.004 + k * 0.002, side * 0.068); quat = this.cardQuat(f.n.clone().negate(), true, 0, 0); }
        else { scale = 1; pos = this.at(i, 0.4, FELT_Y + 0.002 + k * 0.0016, side * 0.03); quat = this.cardQuat(f.n, false, 0, side * 0.12); }
        if (known && !mine) quat = this.cardQuat(this.me.n, true);   // shown hands turn to face whoever is watching
        const c = known ? known[k] : -1; if (win.has(c)) pos.y += mine ? 0.02 : 0.03;
        want.set('h' + i + k, { card: c, pos, quat, scale, glow: win.has(c), dim: done && res && res.showdown && !win.has(c), order: ((i - pub.button + 7) % 8) + k * 8 });
      }
    });
    pub.board.forEach((c, k) => { const pos = this.boardPos(k); if (win.has(c)) pos.y += 0.035; want.set('b' + k, { card: c, pos, quat: this.cardQuat(this.me.n, true), scale: 1.85, glow: win.has(c), dim: done && res && res.showdown && !win.has(c), order: k, board: true }); });

    const fresh = this.lastHand !== pub.hand; this.lastHand = pub.hand;
    let dealt = 0; const sounds = [];
    for (const [key, c] of this.cards) {
      if (want.has(key)) continue;
      this.cards.delete(key); this.sig.delete(key);
      const kill = () => { this.scene.remove(c.g); c.fm.map.dispose(); c.fm.dispose(); c.glow.material.dispose(); };
      if (instant) kill(); else this.tween(c.g, { pos: fresh ? this.deckPos() : this.potPos().add(V((Math.random() - 0.5) * 0.1, 0.004, (Math.random() - 0.5) * 0.1)), quat: this.cardQuat(this.me.n, false, 0, Math.random() * 3), scale: 1 }, 0.4, Math.random() * 0.1, 0.05, kill);
    }
    const newHole = [...want].filter(([k]) => !this.cards.has(k) && k[0] === 'h').sort((a, b) => a[1].order - b[1].order);
    const rank = new Map(newHole.map(([k], idx) => [k, idx]));
    for (const [key, w] of want) {
      let c = this.cards.get(key); const isNew = !c;
      if (isNew) { c = this.makeCard(); this.cards.set(key, c); c.g.position.copy(this.deckPos()); c.g.quaternion.copy(this.cardQuat(this.me.n, false)); c.g.visible = false; }
      if (w.card >= 0) this.face(c, w.card);
      const sig = [w.card, w.pos.x.toFixed(3), w.pos.y.toFixed(3), w.pos.z.toFixed(3), w.scale, w.glow].join();
      c.fm.color.setScalar(w.dim ? 0.42 : 1); c.wantGlow = w.glow ? 1 : 0;
      if (this.sig.get(key) === sig) continue;
      const flipped = !isNew && c.shownCard !== w.card && w.card >= 0; c.shownCard = w.card;
      this.sig.set(key, sig);
      if (instant) { this.tweens = this.tweens.filter((t) => t.o !== c.g); c.g.visible = true; c.g.position.copy(w.pos); c.g.quaternion.copy(w.quat); c.g.scale.setScalar(w.scale); continue; }
      const delay = isNew ? (w.board ? 0.15 + dealt++ * 0.16 : rank.get(key) * 0.1) : (w.glow ? 0.3 : 0);
      this.tween(c.g, { pos: w.pos, quat: w.quat, scale: w.scale, show: true }, isNew ? 0.42 : 0.5, delay, isNew ? 0.12 : flipped ? 0.07 : 0.01);
      if (isNew) sounds.push(['card', delay]); else if (flipped) sounds.push(['flip', delay]);
    }
    this.drawChips(pub);
    const b = pub.seats[pub.button];
    if (b && pub.hand > 0) { const p = this.at(pub.button, 0.33, FELT_Y, 0.2); if (!this.button.visible) { this.button.visible = true; this.button.position.copy(p); } else if (this.button.position.distanceTo(p) > 0.01) this.tween(this.button, { pos: p }, 0.7, 0, 0.08); }
    this.active = pub.toAct;
    return sounds;
  }

  // ---------- chips ----------
  drawChips(pub) {
    for (const d of this.chips) d.n = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = V(1, 1, 1), up = V(0, 1, 0);
    const pile = (base, t, amount, maxCols, seed) => {
      let col = 0, rest = Math.max(0, Math.round(amount));
      for (const d of this.chips) {
        let n = Math.floor(rest / d.value); if (!n) continue; rest -= n * d.value;
        while (n > 0 && col < maxCols) {
          const k = Math.min(n, 14); n -= k;
          const off = (col - (maxCols - 1) / 2) * 0.053, zig = (col % 2) * 0.012;
          for (let j = 0; j < k && d.n < 420; j++) {
            const a = Math.sin(seed * 12.9 + col * 7.1 + j * 3.7) * 43758.5; const jx = ((a % 1) - 0.5) * 0.003;
            q.setFromAxisAngle(up, a % 6.28);
            m4.compose(V(base.x + t.x * off + jx, base.y + j * CHIP_H, base.z + t.z * off + zig + jx), q, s1);
            d.im.setMatrixAt(d.n++, m4);
          }
          col++;
        }
      }
    };
    pub.seats.forEach((s, i) => {
      if (!s) return; const f = this.frameOf(i);
      pile(this.at(i, 0.546, TRACK_Y), f.t, s.stack, 5, i + 1);
      if (s.bet > 0) pile(this.at(i, 0.25, FELT_Y, 0), f.t, s.bet, 4, i + 11);
    });
    if (pub.street !== 'done' && pub.pot > 0) pile(this.potPos(), this.me.t, pub.pot, 5, 99);
    for (const d of this.chips) { d.im.count = d.n; d.im.instanceMatrix.needsUpdate = true; }
  }
  fly(from, to, n = 5, delay = 0) {
    let k = 0;
    for (const f of this.flyers) { if (f.t < 1 || k >= n) continue; f.t = -delay - k * 0.035; f.from = from.clone().add(V((Math.random() - 0.5) * 0.04, 0.01 + k * 0.004, (Math.random() - 0.5) * 0.04)); f.to = to.clone().add(V((Math.random() - 0.5) * 0.06, 0.01, (Math.random() - 0.5) * 0.06)); f.spin = Math.random() * 6; k++; }
  }
  // ---------- effects ----------
  burst(pos, color, n = 60, speed = 1.4, up = 1.6) {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.pNext = (this.pNext + 1) % this.pN, a = Math.random() * 6.283, s = speed * (0.3 + Math.random());
      this.pPos.set([pos.x, pos.y, pos.z], i * 3); this.pVel.set([Math.cos(a) * s, up * (0.4 + Math.random()), Math.sin(a) * s], i * 3);
      const w = Math.random() < 0.25 ? 1 : 0; this.pCol.set([c.r + (1 - c.r) * w, c.g + (1 - c.g) * w, c.b + (1 - c.b) * w], i * 3); this.pLife[i] = 0.9 + Math.random() * 0.9;
    }
  }
  shock(pos, color = 0xfbf000, size = 1.4) { const r = this.rings.find((x) => x.t >= 1) || this.rings[0]; r.t = 0; r.size = size; r.m.position.copy(pos).y += 0.004; r.m.material.color.set(color); r.m.visible = true; }
  fxBet(seat, big) { this.fly(this.at(seat, 0.546, TRACK_Y), this.at(seat, 0.25), big ? 9 : 4); }
  fxAllIn(seat) { this.fxBet(seat, true); this.shock(this.at(seat, 0.25), 0xff4d6d, 2.2); this.shake = 1; this.punch = 1; this.burst(this.at(seat, 0.25, FELT_Y + 0.05), 0xff4d6d, 50, 1.2, 1.2); }
  fxCollect(pub) { pub.seats.forEach((s, i) => { if (s && s.bet > 0) this.fly(this.at(i, 0.25), this.potPos(), 4, 0.05); }); }
  fxStreet() { this.shock(V(0, FELT_Y, 0), 0x38e8ff, 1.0); }
  fxWin(seat, big, delay = 0) {
    const to = this.at(seat, 0.546, TRACK_Y);
    this.fly(this.potPos(), to, big ? 14 : 8, delay);
    setTimeout(() => { this.burst(to.clone().setY(0.9), 0xfbf000, big ? 160 : 70, big ? 2 : 1.3, big ? 2.6 : 1.8); this.shock(this.at(seat, 0.4), 0xfbf000, big ? 2 : 1.2); const s = this.seatG[seat]; s.bounce = 1; this.beamT = 0; this.beam.position.copy(this.at(seat, 0.75, 0.8)); this.beam.visible = true; if (big) { this.punch = 0.7; this.confetti(seat); } }, (delay + 0.45) * 1000);
  }
  confetti(seat) { const p = this.at(seat, 0.6, 2.2); for (const col of [0xfbf000, 0x38e8ff, 0xff4d6d, 0x7cff6b, 0xffffff]) this.burst(p, col, 45, 1.6, -0.2); }
  fxFold(seat) { const s = this.seatG[seat]; if (s) s.droop = 1; }

  /** Screen position (CSS pixels) of a table point; z < 1 when in front of the camera. */
  screen(v) { const p = v.clone().project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, ok: p.z < 1 }; }
  plateAnchor(seat) { return seat === this.mySeat ? this.at(seat, 0.72, 0.83) : this.at(seat, 1.02, 1.62); }
  betAnchor(seat) { return this.at(seat, 0.25, FELT_Y + 0.07); }

  frame(dt) {
    this.time += dt; const t = this.time, cam = this.camera;
    this.runTweens(dt);
    // camera: slow orbit on the menu, a breathing seat view at the table
    let pos, tgt, fov;
    if (this.mode === 'menu') { const a = t * 0.11; pos = V(Math.cos(a) * 3.5, 1.75 + Math.sin(t * 0.2) * 0.2, Math.sin(a) * 3.5); tgt = V(0, 0.8, 0); fov = this.camera.aspect < 1 ? 62 : 42; }
    else { pos = this.basePos.clone().add(V(Math.sin(t * 0.31) * 0.035, Math.sin(t * 0.23) * 0.02, 0)); tgt = this.baseTgt; fov = this.baseFov - this.punch * 4; }
    const k = 1 - Math.exp(-dt * (this.mode === 'menu' ? 1.2 : 2.6));
    this.camPos.lerp(pos, k); this.camTgt.lerp(tgt, k);
    cam.position.copy(this.camPos); if (this.shake > 0.01) cam.position.add(V((Math.random() - 0.5), (Math.random() - 0.5), 0).multiplyScalar(0.05 * this.shake));
    cam.fov += (fov - cam.fov) * k; cam.lookAt(this.camTgt); cam.updateProjectionMatrix();
    this.punch *= Math.exp(-dt * 2.2); this.shake *= Math.exp(-dt * 6);
    this.final.uniforms.uTime.value = t % 10; this.final.uniforms.uAb.value = 0.0008 + this.punch * 0.006; this.bloom.strength = 0.42 + this.punch * 0.5;
    // turn timer + the light on whoever must act
    const act = this.active >= 0 && this.pub && this.pub.seats[this.active];
    this.ring.visible = this.ringBg.visible = !!act;
    this.actLight.intensity += ((act ? 9 : 0) - this.actLight.intensity) * Math.min(1, dt * 6);
    if (act) {
      const p = this.at(this.active, this.active === this.mySeat ? 0.45 : 0.4, FELT_Y + 0.0015);
      this.ring.position.copy(p); this.ringBg.position.copy(p); this.actLight.target.position.lerp(this.at(this.active, 0.75, 0.8), Math.min(1, dt * 7));
      const fr = Math.max(0, Math.min(1, this.activeFrac)); this.ringGeo.setDrawRange(0, Math.ceil(fr * 72) * 6);
      this.ringMat.color.setHSL(0.16 * Math.min(1, fr * 2.2), 1, 0.5); this.ringMat.opacity = fr < 0.25 ? 0.6 + 0.4 * Math.sin(t * 14) : 0.95;
    }
    // droids
    for (let i = 0; i < 8; i++) {
      const s = this.seatG[i]; if (!s.g.visible) continue;
      s.droop += ((s.folded ? 1 : 0) - s.droop) * Math.min(1, dt * 4); s.bounce *= Math.exp(-dt * 1.6);
      let yaw = 0, pitch = 0.12 + Math.sin(t * 0.9 + i) * 0.03;
      if (!s.folded && this.active >= 0 && this.active !== i) { const d = this.at(this.active, 0.9, 0).sub(s.g.position); const local = Math.atan2(d.x, d.z) - s.g.rotation.y; yaw = Math.atan2(Math.sin(local), Math.cos(local)); yaw = Math.max(-1.1, Math.min(1.1, yaw)); }
      if (this.active === i) { pitch = 0.42 + Math.sin(t * 2.2) * 0.05; yaw = Math.sin(t * 0.7) * 0.15; }
      pitch += s.droop * 0.5; if (s.winner) { pitch = -0.25; yaw = Math.sin(t * 9) * 0.25 * s.bounce; }
      s.look.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); s.head.quaternion.slerp(s.look, Math.min(1, dt * 5));
      s.droid.position.y = Math.abs(Math.sin(t * 9)) * 0.09 * s.bounce + Math.sin(t * 1.3 + i * 2) * 0.004;
      s.mats.Eye.emissiveIntensity = (1 - s.droop * 0.85) * (this.active === i ? 5 + Math.sin(t * 6) * 2 : 4);
      s.mats.SeatGlow.emissiveIntensity = this.active === i ? 4 + Math.sin(t * 6) * 2 : s.winner ? 6 : 1.6 * (1 - s.droop * 0.7);
    }
    for (const c of this.cards.values()) { const o = c.glow.material; o.opacity += ((c.wantGlow ? 0.55 + Math.sin(t * 5) * 0.2 : 0) - o.opacity) * Math.min(1, dt * 5); c.glow.visible = o.opacity > 0.01; }
    // flying chips
    for (const f of this.flyers) {
      if (f.t >= 1) continue; f.t += dt / 0.42; if (f.t < 0) continue;
      const x = Math.min(1, f.t), e = ease(x); f.m.visible = x < 1;
      f.m.position.lerpVectors(f.from, f.to, e); f.m.position.y += Math.sin(Math.PI * x) * 0.16; f.m.rotation.set(f.spin * (1 - x), f.spin * x * 2, 0);
    }
    for (const r of this.rings) { if (r.t >= 1) continue; r.t += dt / 0.8; const x = Math.min(1, r.t); r.m.scale.setScalar(0.05 + ease(x) * r.size); r.m.material.opacity = (1 - x) * 0.8; r.m.visible = x < 1; }
    if (this.beam.visible) { this.beamT += dt; const x = this.beamT / 2.6; this.beam.material.opacity = Math.sin(Math.PI * Math.min(1, x)) * 0.16; this.beam.rotation.y = t; if (x >= 1) this.beam.visible = false; }
    // particles
    let any = false;
    for (let i = 0; i < this.pN; i++) {
      if (this.pLife[i] <= 0) continue; any = true; this.pLife[i] -= dt; const j = i * 3;
      this.pVel[j + 1] -= 2.6 * dt; this.pPos[j] += this.pVel[j] * dt; this.pPos[j + 1] += this.pVel[j + 1] * dt; this.pPos[j + 2] += this.pVel[j + 2] * dt;
      const fade = Math.exp(-dt * 1.8); this.pCol[j] *= fade; this.pCol[j + 1] *= fade; this.pCol[j + 2] *= fade;
      if (this.pLife[i] <= 0) this.pPos[j + 1] = -50;
    }
    if (any || this.pDirty) { this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true; this.pDirty = any; }
    this.dust.rotation.y = t * 0.02;
    const pulse = 0.85 + Math.sin(t * 1.4) * 0.15; for (const m of this.leds) if (m.name !== 'SeatGlow') m.emissiveIntensity = (m.name === 'LampGlow' ? 3 : 2.2) * pulse;
    // slow device: step the picture quality down until the game runs smoothly
    this.fpsT = (this.fpsT || 0) + dt; this.fpsN = (this.fpsN || 0) + 1;
    if (this.fpsT > 2.5) { const fps = this.fpsN / this.fpsT; this.fpsT = this.fpsN = 0; if (fps < 26 && this.quality > 0 && !this.realSlow) this.setQuality(this.quality - 1); }
    if (this.quality > 0) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
