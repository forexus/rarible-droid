// Curling Legends: everything drawn in 3D. The Blender-built arena, the ice and its markings, the
// stones, two teams of hover droids with brooms, the lights, cameras and effects. It shows what the
// match (engine.js) says and decides nothing.
// The game's x runs across the sheet and y down it; in the scene that is x and minus z.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, SIDE, TEE, BACK, HOG, NEAR_HOG, START, HOUSE, RINGS, counting } from './engine.js';

const P = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = (x) => 1 - Math.pow(1 - x, 3);
export const TEAM_COL = ['#fbf000', '#19c8ff'], TEAM_HEX = [0xfbf000, 0x19c8ff];
const POWER_HEX = { thunder: 0xfff27a, ghost: 0xb9a4ff, magnet: 0x5dff9a };

function logoR(g, x, y, w) {
  const k = w / 833, Q = (px, py) => [x + (px - 383) * k, y + (py - 453) * k];
  const outer = [[383, 453], [1059, 453], [1185, 578], [1185, 784], [1091, 879], [1216, 1146], [1005, 1146], [896, 909], [593, 909], [593, 1146], [383, 1146]];
  const hole = [[593, 612], [941, 612], [980, 652], [980, 710], [941, 749], [593, 749]];
  g.beginPath();
  for (const poly of [outer, hole]) { poly.forEach((p, i) => { const [a, b] = Q(p[0], p[1]); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.closePath(); }
  g.fill('evenodd');
}
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const texOf = (cv, aniso = 8) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };
// the house: the rings painted in the ice, 4 m by 4 m
function houseCanvas() {
  const S = 1024, cv = canvasOf(S, S), g = cv.getContext('2d'), k = S / 4, c = S / 2;
  const ring = (r, col) => { g.beginPath(); g.arc(c, c, r * k, 0, 7); g.fillStyle = col; g.fill(); };
  ring(RINGS[3], '#0b3fd2'); ring(RINGS[2], '#eef6ff'); ring(RINGS[1], '#d40f1a'); ring(RINGS[0], '#f8fbff');
  g.strokeStyle = 'rgba(10,30,80,.5)'; g.lineWidth = 3; for (const r of RINGS) { g.beginPath(); g.arc(c, c, r * k, 0, 7); g.stroke(); }
  g.fillStyle = '#10131c'; logoR(g, c - 20, c - 17, 40);
  return cv;
}
// lettering frozen into the ice between the hog lines
function iceArt() {
  const cv = canvasOf(512, 2048), g = cv.getContext('2d');
  g.translate(256, 1024); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 150px "Arial Black", Arial, sans-serif'; g.fillStyle = 'rgba(20,70,190,.20)'; g.fillText('CURLING LEGENDS', 0, -70);
  g.font = '800 62px Arial, sans-serif'; g.fillStyle = 'rgba(220,20,30,.22)'; g.fillText('A  RARIBLE  ORIGINAL', 0, 110);
  return cv;
}
// the fine bumps of pebbled ice, as a normal map
function pebble() {
  const S = 256, cv = canvasOf(S, S), g = cv.getContext('2d'), h = new Float32Array(S * S);
  for (let n = 0; n < 900; n++) { const x = Math.random() * S, y = Math.random() * S, r = 2 + Math.random() * 4; for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const d = Math.hypot(i, j) / r; if (d < 1) h[(((y + j) | 0) + S) % S * S + (((x + i) | 0) + S) % S] += (1 - d * d) * 0.6; } }
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], b = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x], i = (y * S + x) * 4; img.data[i] = 128 + a * 90; img.data[i + 1] = 128 + b * 90; img.data[i + 2] = 255; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 66); return t;
}
const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAb: { value: 0.0007 }, uFlash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAb, uFlash; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){ vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec3 c = vec3(texture2D(tDiffuse, vUv + d * uAb * (1.0 + r2 * 6.0)).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - d * uAb * (1.0 + r2 * 6.0)).b);
      c *= 1.0 - smoothstep(0.2, 1.0, r2 * 1.7) * 0.7; c += uFlash * vec3(0.9, 0.95, 1.0) * 0.35; c += (h(vUv * 800.0) - 0.5) * 0.018;
      gl_FragColor = vec4(c, 1.0); }`,
};

export class View {
  constructor(canvas, glb) {
    this.canvas = canvas; this.t = 0; this.fx = true; this.popups = []; this.match = null; this.gone = []; this.shake = 0; this.flash = 0; this.plan = null; this.halos = []; this.filmCam = null; this.state = 'menu';
    this.mobile = matchMedia('(pointer: coarse)').matches;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x03050b); sc.fog = new THREE.FogExp2(0x03050b, 0.018);
    sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120); this.camPos = P(6, -4, 5); this.camTgt = P(0, -1, 0); this.camFov = 45;
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ready = this.build(glb);
  }
  async build(glb) {
    const sc = this.scene, r = this.renderer, aniso = r.capabilities.getMaxAnisotropy();
    const buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    const nodes = {}; for (const c of [...gltf.scene.children]) nodes[c.name] = c;
    const prep = (o, cast, recv, env = 0.3) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = recv; m.material.envMapIntensity = env; } }); return o; };
    this.leds = [];
    for (const n of ['Arena', 'Boards', 'ScoreFrame']) { const o = prep(nodes[n], false, n !== 'ScoreFrame'); sc.add(o); o.traverse((m) => { if (m.isMesh && /^Led|LampGlow/.test(m.material.name)) this.leds.push(m.material); }); }
    // what shows in the ice: the lights and the scoreboard again, upside down under it
    const mirror = new THREE.Group(); mirror.scale.y = -1; sc.add(mirror); this.mirror = mirror;
    for (const n of ['Arena', 'ScoreFrame']) nodes[n].traverse((m) => { if (m.isMesh && /^Led|LampGlow|Truss/.test(m.material.name)) { const c = m.clone(); c.material = m.material.clone(); c.material.side = THREE.DoubleSide; c.castShadow = c.receiveShadow = false; mirror.add(c); if (/^Led|LampGlow/.test(m.material.name)) this.leds.push(c.material); } });
    // the scoreboard's face is drawn by the game
    this.scoreCv = canvasOf(1024, 368); this.scoreTex = texOf(this.scoreCv, aniso); this.scoreTex.flipY = false;
    const screen = nodes.ScoreScreen; screen.traverse((m) => { if (m.isMesh) { m.material = new THREE.MeshBasicMaterial({ map: this.scoreTex, toneMapped: false }); } }); sc.add(screen);
    const scr2 = screen.clone(); mirror.add(scr2); scr2.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.side = THREE.DoubleSide; } });
    // the ice: a clear sheet so the reflections under it show through, pebbled so the lights break up on it
    const len = 31.3, mid = (-27.6 + 3.7) / 2;
    const ice = this.ice = new THREE.Mesh(new THREE.PlaneGeometry(SIDE * 2, len).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xbfd6ee, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.86, normalMap: pebble(), normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 0.3 }));
    ice.position.copy(P(0, mid)); ice.receiveShadow = true; ice.renderOrder = 1; sc.add(ice);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(40, 60).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0a1830 })); under.position.copy(P(0, mid, -14)); sc.add(under);
    const decal = (w, h, x, y, mat, order = 2) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), mat); m.position.copy(P(x, y, 0.004)); m.renderOrder = order; m.receiveShadow = true; sc.add(m); return m; };
    const paint = (col, op = 0.85) => new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: op, roughness: 0.3, depthWrite: false });
    decal(4, 4, 0, TEE, new THREE.MeshStandardMaterial({ map: texOf(houseCanvas(), aniso), transparent: true, opacity: 0.96, roughness: 0.3, depthWrite: false }));
    decal(SIDE * 2, 0.1, 0, HOG, paint(0xe0141f)); decal(SIDE * 2, 0.1, 0, NEAR_HOG, paint(0xe0141f));
    decal(SIDE * 2, 0.025, 0, TEE, paint(0x12307a, 0.7), 3); decal(SIDE * 2, 0.025, 0, BACK, paint(0x12307a, 0.7)); decal(0.02, len - 3, 0, mid, paint(0x12307a, 0.5), 3);
    decal(3.6, 14, 0, (HOG + NEAR_HOG) / 2, new THREE.MeshBasicMaterial({ map: texOf(iceArt(), aniso), transparent: true, depthWrite: false }));
    const hack = prep(nodes.Hack, true, true); hack.position.copy(P(0, START - 0.55)); sc.add(hack);

    // lights
    sc.add(new THREE.HemisphereLight(0xbfd8ff, 0x05070c, 0.13));
    const key = this.key = new THREE.SpotLight(0xffffff, 85, 40, 0.62, 0.6, 1.5); key.position.copy(P(0, -2.5, 11)); key.target.position.copy(P(0, -1.2, 0));
    key.castShadow = true; key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048); key.shadow.bias = -0.0004; key.shadow.radius = 4; key.shadow.camera.near = 2; key.shadow.camera.far = 20; sc.add(key, key.target);
    const follow = this.follow = new THREE.SpotLight(0xfff6dd, 0, 30, 0.34, 0.7, 1.4); follow.position.copy(P(0, -12, 8)); sc.add(follow, follow.target);
    for (const [y, col] of [[-9, 0x9fc4ff], [-16, 0xbfd8ff], [-23, 0x9fc4ff]]) { const l = new THREE.PointLight(col, 9, 16, 1.6); l.position.copy(P(0, y, 5.5)); sc.add(l); }
    this.rim = [new THREE.PointLight(0x2a6bff, 40, 30), new THREE.PointLight(0xff2a3a, 30, 30)]; this.rim[0].position.copy(P(-7, 3, 4)); this.rim[1].position.copy(P(7, 3, 4)); sc.add(...this.rim);
    this.pulse = new THREE.PointLight(0xffffff, 0, 6); sc.add(this.pulse);

    // stones: one instanced mesh a team, colours baked in; and each again, flipped, as its reflection
    const stoneGeo = (team) => { const parts = []; nodes.Stone.traverse((m) => { if (!m.isMesh) return; const g = m.geometry.clone(), n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color({ Granite: '#5b5e66', GraniteBand: '#9a9da3', Handle: TEAM_COL[team], Bolt: '#d7dbe0' }[m.material.name] || '#888').convertSRGBToLinear(); for (let q = 0; q < n; q++) { col[q * 3] = c.r; col[q * 3 + 1] = c.g; col[q * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); parts.push(g); }); return mergeGeometries(parts, false); };
    this.stoneSets = []; this.stoneMirror = [];
    for (const team of [0, 1]) {
      const geo = stoneGeo(team), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.05, envMapIntensity: 0.55 });
      const im = new THREE.InstancedMesh(geo, mat, 20); im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false; sc.add(im); this.stoneSets.push(im);
      const mm = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.BackSide, envMapIntensity: 0.3 }), 20); mm.count = 0; mm.frustumCulled = false; sc.add(mm); this.stoneMirror.push(mm);
      if (team === 0) { this.ghostMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.4, roughness: 0.2, emissive: 0x8f7cff, emissiveIntensity: 0.6 })); this.ghostMesh.visible = false; sc.add(this.ghostMesh); this.ghostGeo = [geo]; } else this.ghostGeo.push(geo);
    }
    // the hover droids: four a team (thrower, two sweepers, skip), each with a broom
    const mats = {}, teamMat = (team, m) => { const k = team + m.name; if (!mats[k]) { const c = m.clone(); if (m.name === 'Suit') c.color.set(team ? 0x1c2333 : 0xf2f4f8); if (m.name === 'Eye' || m.name === 'LedCyan' || m.name === 'Pad') { c.color.set(TEAM_HEX[team]); if (c.emissive) { c.emissive.set(TEAM_HEX[team]); c.emissiveIntensity = m.name === 'Pad' ? 0.5 : 2.2; } } c.envMapIntensity = 0.35; mats[k] = c; } return mats[k]; };
    const part = (name, team) => { const o = nodes[name].clone(true); o.position.set(0, 0, 0); o.traverse((m) => { if (m.isMesh) { m.material = teamMat(team, m.material); m.castShadow = true; } }); return o; };
    this.droids = [[], []];
    for (const team of [0, 1]) for (let i = 0; i < 4; i++) {
      const g = new THREE.Group(), body = part('DroidBody', team), head = part('DroidHead', team), base = part('HoverBase', team); head.position.set(0, 1.07, -0.02);
      const tilt = new THREE.Group(); tilt.add(body, head, base); g.add(tilt); sc.add(g);
      const broom = part('Broom', team); sc.add(broom);
      const start = P((i - 1.5) * 1.2, BACK + 1.25); g.position.copy(start);
      this.droids[team].push({ g, tilt, head, broom, pos: start.clone(), to: start.clone(), face: Math.PI, sweep: 0, pad: start.clone(), padTo: start.clone(), ph: Math.random() * 6 });
    }
    // aim: the dotted line a stone would take, the ring where it would stop, the mark where it would hit, and the pointer
    const dotGeo = new THREE.CircleGeometry(0.035, 12).rotateX(-Math.PI / 2);
    this.dots = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }), 160); this.dots.count = 0; this.dots.frustumCulled = false; this.dots.renderOrder = 5; sc.add(this.dots);
    const ringMesh = (r0, r1, col, op = 0.9) => { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending })); m.visible = false; m.renderOrder = 6; sc.add(m); return m; };
    this.stopRing = ringMesh(R - 0.02, R + 0.012, 0xffffff); this.hitRing = ringMesh(R + 0.03, R + 0.07, 0xff5a3c); this.aimRing = ringMesh(0.2, 0.235, 0xffffff, 0.8); this.aimDot = ringMesh(0, 0.05, 0xffffff, 0.9);
    this.shotRing = ringMesh(R + 0.03, R + 0.06, 0xffffff, 0.7);
    for (let i = 0; i < 8; i++) this.halos.push({ m: ringMesh(R + 0.02, R + 0.09, 0xffffff, 0.9), t: 9 });
    this.waves = []; for (let i = 0; i < 6; i++) this.waves.push({ m: ringMesh(0.9, 1, 0xffffff, 0), t: 9, size: 1 });
    this.aura = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); this.aura.scale.y = 0.6; sc.add(this.aura);
    // lightning for the thunder stone
    this.boltPos = new Float32Array(6 * 14 * 2 * 3); const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3));
    this.bolts = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: 0xfff7b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); this.bolts.frustumCulled = false; sc.add(this.bolts); this.boltT = 0;
    // particles: ice spray, sparks, confetti
    const N = this.pN = 1400; this.pPos = new Float32Array(N * 3); this.pCol = new Float32Array(N * 3); this.pVel = new Float32Array(N * 3); this.pLife = new Float32Array(N); this.pG = new Float32Array(N); this.pNext = 0;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    const dot = canvasOf(64, 64), dg = dot.getContext('2d'), grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, 'rgba(255,255,255,.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); dg.fillStyle = grd; dg.fillRect(0, 0, 64, 64);
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.09, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.points.frustumCulled = false; this.points.renderOrder = 8; sc.add(this.points);
    for (let i = 0; i < N; i++) this.pPos[i * 3 + 1] = -50;
    // post-processing
    const comp = this.composer = new EffectComposer(r); comp.addPass(new RenderPass(sc, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.55, 1.0); comp.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader); comp.addPass(this.final); comp.addPass(new OutputPass());
    this.setQuality(/[?&]low/.test(location.search) ? 0 : 3); this.resize(); this.drawScore(null);
  }
  setQuality(q) {
    this.quality = q; const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q >= 3 ? (this.mobile ? 1.5 : 2) : q === 2 ? 1.25 : 1));
    r.shadowMap.enabled = q >= 2; this.key.castShadow = q >= 2; this.mirror.visible = q >= 1; for (const m of this.stoneMirror) m.visible = q >= 1;
    this.scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; }); if (this.w) { r.setSize(this.w, this.h, false); this.composer.setSize(this.w, this.h); }
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; if (!w || !h) return;
    this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.composer.setSize(w, h); this.camera.aspect = w / h; this.tall = h > w * 1.05;
    const k = this.tall ? 0.14 : 0.06; this.camera.setViewOffset(w, h * (1 + k), 0, h * k, w, h);
  }
  load(match) { this.match = match; this.gone.length = 0; this.plan = null; this.celebrate = 0; this.drawScore(match); }
  // ---------- the scoreboard over the house ----------
  drawScore(m) {
    const g = this.scoreCv.getContext('2d'), W = 1024, Hh = 368; g.fillStyle = '#05070d'; g.fillRect(0, 0, W, Hh);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '900 44px "Arial Black", Arial'; g.fillStyle = '#fbf000'; g.fillText('CURLING LEGENDS', 30, 44);
    g.textAlign = 'right'; g.font = '700 26px Arial'; g.fillStyle = '#8fa3c8'; g.fillText(m ? (m.end > m.ends ? 'EXTRA END' : `END ${Math.max(1, m.end)} OF ${m.ends}`) : 'A RARIBLE ORIGINAL', W - 30, 46);
    if (!m) { this.scoreTex.needsUpdate = true; return; }
    const cols = Math.max(m.ends, m.score[0].length), x0 = 250, cw = Math.min(70, (W - x0 - 150) / cols);
    g.font = '700 24px Arial'; g.textAlign = 'center'; g.fillStyle = '#8fa3c8'; for (let i = 0; i < cols; i++) g.fillText(String(i + 1), x0 + (i + 0.5) * cw, 108); g.fillText('TOTAL', W - 80, 108);
    for (const t of [0, 1]) {
      const y = 180 + t * 110; g.fillStyle = t ? 'rgba(25,200,255,.12)' : 'rgba(251,240,0,.12)'; g.fillRect(20, y - 44, W - 40, 88);
      g.textAlign = 'left'; g.font = '900 40px "Arial Black", Arial'; g.fillStyle = TEAM_COL[t]; g.fillText(t ? 'DROID' : 'YOU', 34, y);
      if (m.hammer === t && m.phase !== 'over') { g.font = '700 20px Arial'; g.fillStyle = '#fff'; g.fillText('HAMMER', 34 + (t ? 150 : 110), y + 2); }
      g.textAlign = 'center'; g.font = '800 40px Arial'; g.fillStyle = '#fff'; m.score[t].forEach((p, i) => g.fillText(String(p), x0 + (i + 0.5) * cw, y));
      g.font = '900 60px "Arial Black", Arial'; g.fillStyle = TEAM_COL[t]; g.fillText(String(m.total[t]), W - 80, y);
    }
    this.scoreTex.needsUpdate = true;
  }
  // ---------- what the match tells the picture ----------
  handle(e) {
    const m = this.match; if (!m) return;
    const find = (id) => m.stones.find((s) => s.id === id);
    if (e.type === 'hit') {
      const p = P(e.x, e.y, 0.07), pw = clamp(e.speed / 3, 0.15, 1.6); this.burst(p, 0xdff1ff, Math.round(10 + 26 * pw), 1.2 * pw, 5); this.wave(e.x, e.y, 0xffffff, 0.5 + pw * 0.7); if (this.fx) this.shake = Math.max(this.shake, 0.25 * pw);
      if (e.thunder) { this.zap(e.x, e.y); this.flash = 0.8; this.burst(p, 0xfff27a, 50, 2.2, 3); }
    } else if (e.type === 'out') { this.gone.push({ team: e.team, x: e.x, y: e.y, vx: e.vx, vy: e.vy, a: 0, t: 0, slide: true }); this.burst(P(e.x, e.y, 0.1), 0xffffff, 14, 0.8, 4); }
    else if (e.type === 'removed') { const s = find(e.id); if (s) { this.gone.push({ team: s.team, x: s.x, y: s.y, vx: 0, vy: 0, a: s.a, t: 0, slide: false }); this.wave(s.x, s.y, 0xff3a2a, 0.8); } }
    else if (e.type === 'release') { const s = find(e.id); if (s) this.burst(P(s.x, s.y, 0.05), 0xdff1ff, 16, 0.7, 4); }
    else if (e.type === 'shot') { const s = find(e.id); if (s && s.in && e.points > 0) { this.halo(s.x, s.y, TEAM_HEX[s.team]); this.popups.push({ x: s.x, y: s.y, text: `+${e.points}`, kind: e.team ? 'cy' : 'ye' }); } this.drawScore(m); }
    else if (e.type === 'end') {
      this.drawScore(m); this.celebrate = e.team >= 0 ? 4.4 : 0; this.celebTeam = e.team;
      for (const id of e.list) { const s = find(id); if (s) { this.halo(s.x, s.y, TEAM_HEX[s.team], 1.6); this.burst(P(s.x, s.y, 0.2), TEAM_HEX[s.team], 40, 1.6, 2.6); } }
      if (e.team >= 0 && this.fx) this.flash = 0.35;
    } else if (e.type === 'newend' || e.type === 'over' || e.type === 'turn') this.drawScore(m);
    else if (e.type === 'throw') { this.plan = null; if (e.power === 'thunder') this.flash = 0.5; }
  }
  burst(pos, color, n = 20, power = 1, grav = 4) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const k = this.pNext = (this.pNext + 1) % this.pN, a = Math.random() * Math.PI * 2, s = (0.3 + Math.random()) * power;
      this.pPos[k * 3] = pos.x; this.pPos[k * 3 + 1] = pos.y; this.pPos[k * 3 + 2] = pos.z;
      this.pVel[k * 3] = Math.cos(a) * s; this.pVel[k * 3 + 1] = 0.4 + Math.random() * 1.4 * power; this.pVel[k * 3 + 2] = Math.sin(a) * s;
      const w = 0.55 + Math.random() * 0.45; this.pCol[k * 3] = c.r * w; this.pCol[k * 3 + 1] = c.g * w; this.pCol[k * 3 + 2] = c.b * w; this.pLife[k] = 0.5 + Math.random() * 0.7; this.pG[k] = grav;
    }
  }
  spray(pos, dir) { for (let i = 0; i < 2; i++) { const k = this.pNext = (this.pNext + 1) % this.pN; this.pPos[k * 3] = pos.x + (Math.random() - 0.5) * 0.2; this.pPos[k * 3 + 1] = 0.03; this.pPos[k * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.1; this.pVel[k * 3] = dir.x * 0.5 + (Math.random() - 0.5) * 1.2; this.pVel[k * 3 + 1] = 0.3 + Math.random() * 0.7; this.pVel[k * 3 + 2] = dir.z * 0.5 + (Math.random() - 0.5) * 0.6; this.pCol[k * 3] = 0.75; this.pCol[k * 3 + 1] = 0.9; this.pCol[k * 3 + 2] = 1; this.pLife[k] = 0.3 + Math.random() * 0.35; this.pG[k] = 3; } }
  wave(x, y, color, size = 1) { const w = this.waves.find((q) => q.t >= 1) || this.waves[0]; w.t = 0; w.size = size; w.m.position.copy(P(x, y, 0.012)); w.m.material.color.set(color); w.m.visible = true; }
  halo(x, y, color, hold = 1) { const h = this.halos.find((q) => q.t >= q.hold) || this.halos[0]; h.t = 0; h.hold = 1.3 * hold; h.m.position.copy(P(x, y, 0.01)); h.m.material.color.set(color); h.m.visible = true; }
  zap(x, y) { this.boltT = 0.45; this.boltAt = [x, y]; }
  // ---------- aiming ----------
  /* plan: { path: [x, y, ...], stop: {x, y, in}, hitAt, target: {x, y}, team, power } or null */
  setPlan(plan) { this.plan = plan; }
  icePoint(cx, cy) { const rc = this.canvas.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((cx - rc.left) / rc.width) * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1), this.camera); const p = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3()); return p ? { x: p.x, y: -p.z } : null; }
  project(x, y, h = 0.2) { const p = P(x, y, h).project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, behind: p.z > 1 }; }

  update(dt, state) {
    this.t += dt; this.state = state; const t = this.t, m = this.match; if (!m) return;
    const c = m.cur, travel = m.phase === 'travel' && c, human = m.humans[m.turn], M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), flip = new THREE.Vector3(1, -1, 1), p3 = new THREE.Vector3();
    // stones, and stones that have just left the sheet
    const n = [0, 0]; let ghost = null;
    const put = (team, x, y, a, sc = 1, lift = 0) => { const i = n[team]++; if (i >= 20) return; q.setFromAxisAngle(up, a); p3.copy(P(x, y, lift)); M4.compose(p3, q, one.set(sc, sc, sc)); this.stoneSets[team].setMatrixAt(i, M4); p3.y = -lift; M4.compose(p3, q, flip.set(sc, -sc, sc)); this.stoneMirror[team].setMatrixAt(i, M4); };
    for (const s of m.stones) { if (!s.in) continue; if (s === c && travel && s.power === 'ghost') { ghost = s; continue; } put(s.team, s.x, s.y, s.a); }
    for (let i = this.gone.length - 1; i >= 0; i--) { const g = this.gone[i]; g.t += dt; const k = g.t / 0.8; if (k >= 1) { this.gone.splice(i, 1); continue; } if (g.slide) { g.x += g.vx * dt; g.y += g.vy * dt; g.vx *= 1 - 2 * dt; g.vy *= 1 - 2 * dt; put(g.team, g.x, g.y, g.a, 1 - k * k); } else put(g.team, g.x, g.y, g.a + k * 3, 1 - k, k * 0.9); }
    for (const team of [0, 1]) { for (const set of [this.stoneSets[team], this.stoneMirror[team]]) { set.count = n[team]; set.instanceMatrix.needsUpdate = true; } }
    this.ghostMesh.visible = !!ghost; if (ghost) { this.ghostMesh.geometry = this.ghostGeo[ghost.team]; this.ghostMesh.position.copy(P(ghost.x, ghost.y)); this.ghostMesh.rotation.y = ghost.a; this.ghostMesh.material.opacity = 0.32 + Math.sin(t * 9) * 0.1; }
    // the stone on its way: a light that follows it, its trail, its power
    const moving = travel && c.in && (c.vx !== 0 || c.vy !== 0), speed = moving ? Math.hypot(c.vx, c.vy) : 0;
    this.follow.intensity = lerp(this.follow.intensity, moving ? 45 : 0, Math.min(1, dt * 4));
    if (moving) {
      this.follow.position.copy(P(c.x * 0.3, c.y - 2, 8)); this.follow.target.position.copy(P(c.x, c.y));
      if (!c.held && Math.random() < speed * 0.12) { const k = this.pNext = (this.pNext + 1) % this.pN, pc = new THREE.Color(c.power ? POWER_HEX[c.power] : TEAM_HEX[c.team]); this.pPos[k * 3] = c.x + (Math.random() - 0.5) * 0.2; this.pPos[k * 3 + 1] = 0.04; this.pPos[k * 3 + 2] = -c.y + (Math.random() - 0.5) * 0.2; this.pVel[k * 3] = 0; this.pVel[k * 3 + 1] = 0.25; this.pVel[k * 3 + 2] = 0; this.pCol[k * 3] = pc.r * 0.7; this.pCol[k * 3 + 1] = pc.g * 0.7; this.pCol[k * 3 + 2] = pc.b * 0.7; this.pLife[k] = 0.8; this.pG[k] = 0; }
    }
    const pow = moving && c.power ? c.power : '';
    this.aura.material.opacity = lerp(this.aura.material.opacity, pow ? 0.28 + Math.sin(t * 14) * 0.08 : 0, Math.min(1, dt * 8)); if (pow) { this.aura.position.copy(P(c.x, c.y, 0.09)); this.aura.material.color.set(POWER_HEX[pow]); }
    this.pulse.intensity = pow ? 3 + Math.sin(t * 20) * 1 : 0; if (pow) { this.pulse.position.copy(P(c.x, c.y, 0.5)); this.pulse.color.set(POWER_HEX[pow]); }
    if (pow === 'thunder' && Math.random() < dt * 9) this.zap(c.x, c.y);
    if (pow === 'magnet' && Math.random() < dt * 3) this.wave(0, TEE, 0x5dff9a, 1.9);
    // lightning: forks from the thunder stone to the ice round it
    this.boltT = Math.max(0, this.boltT - dt); this.bolts.material.opacity = this.fx ? Math.min(1, this.boltT * 5) : 0;
    if (this.boltT > 0 && this.boltAt) { const [bx, by] = pow === 'thunder' ? [c.x, c.y] : this.boltAt, bp = this.boltPos; let o = 0; for (let b = 0; b < 6; b++) { const a = Math.random() * 6.28, len = 0.5 + Math.random() * 1.1; let px = bx, py = 0.12, pz = -by; for (let sgi = 0; sgi < 14; sgi++) { const f = (sgi + 1) / 14, nx = bx + Math.cos(a) * len * f + (Math.random() - 0.5) * 0.14, nz = -by + Math.sin(a) * len * f + (Math.random() - 0.5) * 0.14, ny = 0.12 * (1 - f) + 0.01 + Math.random() * 0.05; bp[o++] = px; bp[o++] = py; bp[o++] = pz; bp[o++] = nx; bp[o++] = ny; bp[o++] = nz; px = nx; py = ny; pz = nz; } } this.bolts.geometry.attributes.position.needsUpdate = true; }

    // the droids: the team that is throwing works the stone, the other waits behind the house
    for (const team of [0, 1]) {
      const D = this.droids[team], on = (m.phase === 'travel' ? c.team : m.turn) === team && m.phase !== 'endscore' && m.phase !== 'over';
      D.forEach((d, i) => {
        d.sweep = 0; let lean = 0, padLift = 0.5, face = Math.PI, hold = P(d.to.x, -d.to.z + 0.3);
        if (!on) { d.to.copy(P((team ? 0.55 : -0.55) + (i - 1.5) * (team ? 0.42 : -0.42) - (team ? -1.05 : 1.05), BACK + 1.2 + (i % 2) * 0.35)); face = 0; }
        else if (i === 3) { const tx = this.plan && this.plan.target ? clamp(this.plan.target.x, -1.9, 1.9) : (c && travel ? clamp(c.x, -1.9, 1.9) : 0); d.to.copy(P(tx, BACK + 0.95)); face = 0; padLift = 0; d.padTo.copy(P(tx - 0.28, BACK + 0.55)); }
        else if (i === 0) { if (travel && c.held) { const v = Math.hypot(c.vx, c.vy) || 1; d.to.copy(P(c.x - c.vx / v * 0.62, c.y - c.vy / v * 0.62)); lean = 0.5; } else if (travel) { d.to.copy(P(0, NEAR_HOG - 0.8)); } else d.to.copy(P(0, START - 0.2)); }
        else {
          const side = i === 1 ? -1 : 1;
          if (moving && !c.held && c.y < TEE + 0.3) {
            const ux = c.vx / speed, uy = c.vy / speed, ahead = i === 1 ? 0.95 : 1.5; d.to.copy(P(c.x + ux * ahead - uy * 0.62 * side, c.y + uy * ahead + ux * 0.62 * side)); face = Math.atan2(-(-uy * side), -(ux * side)) + Math.PI / 2;
            const sw = m.sweeping ? 1 : 0; d.sweep = sw; lean = 0.2 + sw * 0.25; padLift = sw ? 0 : 0.22;
            const reach = i === 1 ? 0.42 : 0.72, osc = sw ? Math.sin(t * 34 + i * 2) * 0.16 : 0; d.padTo.copy(P(c.x + ux * reach - uy * osc, c.y + uy * reach + ux * osc));
            if (sw && Math.random() < 0.8) this.spray(d.padTo, P(ux, uy));
          } else if (travel && c.held) d.to.copy(P(side * 1.0, NEAR_HOG + 1.0));
          else if (travel) d.to.copy(P(side * 1.75, clamp(c.y, HOG, BACK)));
          else d.to.copy(P(side * 1.0, NEAR_HOG + 1.0));
        }
        const far = d.pos.distanceTo(d.to), rate = far > 6 ? 2.2 : 7; d.pos.lerp(d.to, Math.min(1, dt * rate));
        d.g.position.set(d.pos.x, 0.03 + Math.sin(t * 2.4 + d.ph) * 0.025, d.pos.z);
        if (i === 0 || i === 3 || !d.sweep) { if (far > 0.4 && !(moving && i !== 0 && i !== 3)) face = Math.atan2(d.to.x - d.pos.x, d.to.z - d.pos.z); }
        if (i === 0 && travel && c.held) face = Math.atan2(c.vx, -c.vy);
        let df = face - d.face; while (df > Math.PI) df -= 2 * Math.PI; while (df < -Math.PI) df += 2 * Math.PI; d.face += df * Math.min(1, dt * 8); d.g.rotation.y = d.face;
        d.tilt.rotation.x = lerp(d.tilt.rotation.x, lean + Math.min(0.25, far * 0.06), Math.min(1, dt * 6));
        // the head watches the stone
        const look = moving ? P(c.x, c.y) : P(0, TEE); const hy = Math.atan2(look.x - d.pos.x, look.z - d.pos.z) - d.face; d.head.rotation.y = lerp(d.head.rotation.y, clamp(Math.atan2(Math.sin(hy), Math.cos(hy)), -1.1, 1.1), Math.min(1, dt * 5));
        // the broom: its pad on (or over) the ice, its shaft up to the droid's hand
        if (!(on && (i === 3 || (i > 0 && moving && !c.held && c.y < TEE + 0.3)))) d.padTo.set(d.pos.x + Math.sin(d.face + 0.9) * 0.42, 0, d.pos.z + Math.cos(d.face + 0.9) * 0.42);
        d.pad.lerp(d.padTo, Math.min(1, dt * 14)); const hand = p3.set(d.pos.x, 0.86, d.pos.z), pad = new THREE.Vector3(d.pad.x, on && i !== 0 ? padLift : 0.35, d.pad.z);
        d.broom.position.copy(pad); d.broom.quaternion.setFromUnitVectors(up, hand.sub(pad).normalize()); d.broom.visible = !(i === 0);
      });
    }

    // aim marks
    const pl = state === 'playing' ? this.plan : null; let dn = 0;
    if (pl && pl.path) {
      const col = new THREE.Color(pl.power ? POWER_HEX[pl.power] : TEAM_HEX[pl.team]); this.dots.material.color.copy(col);
      for (let i = 0; i + 1 < pl.path.length && dn < 160; i += 2) { const sc = 0.7 + 0.35 * Math.sin(t * 6 - i * 0.25); M4.makeScale(sc, 1, sc); M4.setPosition(pl.path[i], 0.008, -pl.path[i + 1]); this.dots.setMatrixAt(dn++, M4); }
      this.stopRing.visible = !!pl.stop && pl.stop.in; if (pl.stop) { this.stopRing.position.copy(P(pl.stop.x, pl.stop.y, 0.009)); this.stopRing.material.color.copy(col); }
      this.hitRing.visible = !!pl.hitAt; if (pl.hitAt) { this.hitRing.position.copy(P(pl.hitAt.x, pl.hitAt.y, 0.01)); const s = 1 + Math.sin(t * 10) * 0.08; this.hitRing.scale.set(s, 1, s); }
      this.aimRing.visible = this.aimDot.visible = !!pl.target; if (pl.target) { this.aimRing.position.copy(P(pl.target.x, pl.target.y, 0.011)); this.aimDot.position.copy(this.aimRing.position); const s = 1 + Math.sin(t * 5) * 0.12; this.aimRing.scale.set(s, 1, s); this.aimRing.rotation.y = t; }
    } else this.stopRing.visible = this.hitRing.visible = this.aimRing.visible = this.aimDot.visible = false;
    this.dots.count = dn; this.dots.instanceMatrix.needsUpdate = true;
    // the stone that is counting right now wears a thin ring
    const cnt = m.phase === 'plan' || m.phase === 'between' ? counting(m.stones) : null; this.shotRing.visible = !!(cnt && cnt.team >= 0);
    if (this.shotRing.visible) { const s = cnt.list[0]; this.shotRing.position.copy(P(s.x, s.y, 0.008)); this.shotRing.material.color.set(TEAM_HEX[s.team]); this.shotRing.material.opacity = 0.45 + Math.sin(t * 4) * 0.2; }
    for (const h of this.halos) { if (h.t >= (h.hold || 0)) { h.m.visible = false; continue; } h.t += dt; const k = h.t / h.hold, s = 1 + Math.sin(k * Math.PI * 4) * 0.25 + k * 0.6; h.m.scale.set(s, 1, s); h.m.material.opacity = 0.95 * (1 - k); }
    for (const w of this.waves) { if (w.t >= 1) { w.m.visible = false; continue; } w.t += dt * 1.8; const s = w.size * ease(Math.min(1, w.t)); w.m.scale.set(s, 1, s); w.m.material.opacity = 0.8 * (1 - w.t); }

    // an end is scored: lights in the scoring team's colour and confetti over the house
    this.celebrate = Math.max(0, (this.celebrate || 0) - dt); const party = this.celebrate > 0 && this.fx;
    if (party && Math.random() < dt * 30) this.burst(P((Math.random() - 0.5) * 4, TEE + (Math.random() - 0.5) * 4, 3 + Math.random() * 2), Math.random() < 0.6 ? TEAM_HEX[this.celebTeam] : 0xffffff, 6, 1, 1.4);
    const tc = new THREE.Color(party ? TEAM_HEX[this.celebTeam] : 0xffffff); this.rim[0].color.lerp(party ? tc : new THREE.Color(0x2a6bff), Math.min(1, dt * 4)); this.rim[1].color.lerp(party ? tc : new THREE.Color(0xff2a3a), Math.min(1, dt * 4));
    this.rim[0].intensity = this.rim[1].intensity = party ? 90 + Math.sin(t * 12) * 40 : 36;
    for (const mt of this.leds) if (mt.emissiveIntensity !== undefined) mt.emissiveIntensity = (mt.name === 'LampGlow' ? 3 : 1.5) + Math.sin(t * 1.6 + mt.name.length) * 0.25 + (party ? 0.8 + Math.sin(t * 14) * 0.8 : moving ? Math.sin(t * 7) * 0.3 : 0);
    // particles
    for (let i = 0; i < this.pN; i++) { if (this.pLife[i] <= 0) continue; this.pLife[i] -= dt; this.pVel[i * 3 + 1] -= this.pG[i] * dt; for (let a = 0; a < 3; a++) this.pPos[i * 3 + a] += this.pVel[i * 3 + a] * dt; if (this.pPos[i * 3 + 1] < 0.01 && this.pG[i] > 0) { this.pPos[i * 3 + 1] = 0.01; this.pVel[i * 3 + 1] *= -0.3; } if (this.pLife[i] <= 0) this.pPos[i * 3 + 1] = -50; else { const f = 1 - dt * 1.5; this.pCol[i * 3] *= f; this.pCol[i * 3 + 1] *= f; this.pCol[i * 3 + 2] *= f; } }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;

    // camera
    const tall = this.tall, fit = (half) => 2 * Math.atan(Math.tan(half * Math.PI / 180) / this.camera.aspect) * 180 / Math.PI;
    const house = tall ? { pos: P(0, -7.4, 9.4), tgt: P(0, -1.9), fov: clamp(fit(16.5), 30, 78) } : { pos: P(0, -8.6, 5.0), tgt: P(0, -1.2), fov: clamp(fit(27), 26, 60) };
    let cam = house, rate = 2.6;
    if (state === 'menu' || state === 'over' || state === 'loading') { const a = Math.sin(t * 0.09) * 1.15; cam = { pos: P(Math.sin(a) * 3.4, -1.0 - Math.cos(a) * 7.6, 2.7 + Math.sin(t * 0.13) * 0.5), tgt: P(0, -0.9, 0.2), fov: tall ? 66 : 46 }; rate = 1.2; }
    else if (m.phase === 'plan' && human) cam = tall ? { pos: P(0, -7.6, 10.0), tgt: P(0, -2.3), fov: clamp(fit(16.5), 30, 78) } : { pos: P(0, -10.2, 5.6), tgt: P(0, -2.2), fov: clamp(fit(27), 26, 60) };
    else if (moving && c.y < HOG + 0.5) {
      const back = tall ? 5.2 : 3.9, hgt = tall ? 3.3 : 1.9, k = smooth(HOG - 4.5, HOG + 0.5, c.y), chase = { pos: P(c.x * 0.5, c.y - back, hgt), tgt: P(c.x * 0.8, c.y + 5.5, 0.1), fov: tall ? 62 : 50 };
      cam = { pos: chase.pos.lerp(house.pos, k), tgt: chase.tgt.lerp(house.tgt, k), fov: lerp(chase.fov, house.fov, k) }; rate = c.held ? 3 : 6;
    } else if (m.phase === 'endscore') { const a = Math.sin(t * 0.5) * 0.5; cam = { pos: P(Math.sin(a) * 5.2, -1.2 - Math.cos(a) * 5.6, tall ? 6.5 : 3.4), tgt: P(0, -0.3), fov: tall ? 66 : 46 }; rate = 1.6; }
    if (this.filmCam) { cam = this.filmCam; rate = 1e3; }
    const k = Math.min(1, dt * rate); this.camPos.lerp(cam.pos, k); this.camTgt.lerp(cam.tgt, k); this.camFov += (cam.fov - this.camFov) * k;
    this.shake = Math.max(0, this.shake - dt * 1.4); const sh = this.shake * 0.05;
    this.camera.position.copy(this.camPos).add(p3.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0)); this.camera.fov = this.camFov; this.camera.lookAt(this.camTgt); this.camera.updateProjectionMatrix();
    this.flash = Math.max(0, this.flash - dt * 2.2); this.final.uniforms.uFlash.value = this.fx ? this.flash : 0; this.final.uniforms.uTime.value = t % 100;
  }
  render() { if (this.quality > 0) this.composer.render(); else this.renderer.render(this.scene, this.camera); }
  destroy() { this.renderer.dispose(); }
}
