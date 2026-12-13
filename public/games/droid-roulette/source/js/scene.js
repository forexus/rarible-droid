// Everything drawn in 3D: the Blender-built roulette table, wheel and room, the ball, chips, the croupier, lights and effects.
// It is told what the table looks like (setBets) and what just happened (spinTo, settle); it decides nothing.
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
import { EURO, WIDE, TALL, numbersOf, colourOf } from './rules.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FELT_Y = 0.7622;                       // the cloth, a hair above the modelled felt so nothing flickers
const WHEEL = V(-0.98, 0.76, 0);             // where the wheel stands on the table
const BALL_R = 0.0105, POCKET_R = 0.191, TRACK_R = 0.3525, STEP = Math.PI * 2 / 37;
const pocketAngle = (n) => -EURO.indexOf(n) * STEP;   // the numbers run clockwise round the rotor, as on a real wheel
const ease = (x) => 1 - Math.pow(1 - x, 3);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
export const SEAT_COLS = ['#fbf000', '#38e8ff', '#ff9f1c', '#7cff6b', '#b388ff', '#ffffff', '#ff5a3c'];   // 0 is always the player

// ---------- textures painted in code ----------
function logoR(g, x, y, w) {
  const k = w / 833, P = (px, py) => [x + (px - 383) * k, y + (py - 453) * k];
  const outer = [[383, 453], [1059, 453], [1185, 578], [1185, 784], [1091, 879], [1216, 1146], [1005, 1146], [896, 909], [593, 909], [593, 1146], [383, 1146]];
  const hole = [[593, 612], [941, 612], [980, 652], [980, 710], [941, 749], [593, 749]];
  g.beginPath();
  for (const poly of [outer, hole]) { poly.forEach((p, i) => { const [a, b] = P(p[0], p[1]); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.closePath(); }
  g.fill('evenodd');
}
const FILL = { yellow: '#ecd200', black: '#0b0b10', green: '#0e9a4d' }, INK = { yellow: '#000000', black: '#ffffff', green: '#ffffff' };

// The cloth: 3.2 m by 1.6 m of table drawn top-down. On tall phone screens the player stands at the
// end of the table, so the same layout is printed with its lettering turned to face that end.
function feltCanvas(lay, W) {
  const { tall, L, cellOf } = lay, H = W / 2, k = W / 3.2, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const X = (x) => (x + 1.6) * k, Z = (z) => (z + 0.8) * k;
  const rg = g.createRadialGradient(X(0.3), Z(0), 0.05 * k, X(0.3), Z(0), 1.55 * k); rg.addColorStop(0, '#8a1522'); rg.addColorStop(0.55, '#5c0c16'); rg.addColorStop(1, '#2b040a');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;   // felt grain
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const txt = (s, x, z, size, col, font = '900', face = '"Arial Black", Arial, sans-serif') => { g.save(); g.translate(X(x), Z(z)); if (tall) g.rotate(-Math.PI / 2); g.font = `${font} ${Math.round(size * k)}px ${face}`; g.fillStyle = col; g.fillText(s, 0, 0); g.restore(); };
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  // the line that follows the rail, and the ring the wheel stands in
  const stadium = (r) => { g.beginPath(); g.moveTo(X(-0.83), Z(-r)); g.lineTo(X(0.83), Z(-r)); g.arc(X(0.83), Z(0), r * k, -Math.PI / 2, Math.PI / 2); g.lineTo(X(-0.83), Z(r)); g.arc(X(-0.83), Z(0), r * k, Math.PI / 2, 1.5 * Math.PI); g.closePath(); };
  g.shadowColor = '#fbf000'; g.shadowBlur = 0.014 * k; g.strokeStyle = 'rgba(251,240,0,.7)'; g.lineWidth = 0.004 * k; stadium(0.665); g.stroke();
  g.shadowBlur = 0; g.strokeStyle = 'rgba(255,170,150,.28)'; g.lineWidth = 0.0016 * k; stadium(0.682); g.stroke();
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(X(WHEEL.x), Z(0), 0.47 * k, 0, 7); g.fill();
  g.strokeStyle = 'rgba(251,240,0,.8)'; g.lineWidth = 0.004 * k; g.beginPath(); g.arc(X(WHEEL.x), Z(0), 0.47 * k, 0, 7); g.stroke();
  // lettering on the open cloth
  if (tall) { txt('RARIBLE DROID', 1.37, 0, 0.058, 'rgba(255,255,255,.13)'); }
  else {
    txt('RARIBLE DROID', (L.GX + L.XE) / 2, 0.47, 0.105, 'rgba(255,255,255,.11)');
    txt('ROULETTE  ·  EVERY CHIP IS 100 POINTS  ·  A NUMBER PAYS 35 TO 1', (L.GX + L.XE) / 2, -0.4, 0.026, 'rgba(251,240,0,.5)', '800');
  }
  // the number boxes
  const box = (x0, z0, w, h, fill) => { if (fill) { g.fillStyle = fill; g.fillRect(X(x0), Z(z0), w * k, h * k); } };
  box(L.ZX, L.Z0, L.GX - L.ZX, 3 * L.CH, FILL.green);
  for (let n = 1; n <= 36; n++) { const { c, r } = cellOf(n); box(L.GX + c * L.CW, L.Z0 + r * L.CH, L.CW, L.CH, FILL[colourOf(n)]); }
  // a soft shade over the coloured boxes so they read as print on cloth, not as stickers
  const sh = g.createLinearGradient(0, Z(L.Z0), 0, Z(L.ZB)); sh.addColorStop(0, 'rgba(0,0,0,.16)'); sh.addColorStop(0.5, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.12)');
  g.fillStyle = sh; g.fillRect(X(L.ZX), Z(L.Z0), (L.GXE - L.ZX) * k, 3 * L.CH * k);
  // lines
  g.strokeStyle = '#f3e9c8'; g.lineWidth = 0.0042 * k; g.lineCap = 'round';
  const line = (x0, z0, x1, z1) => { g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); };
  for (let c = 0; c <= 12; c++) line(L.GX + c * L.CW, L.Z0, L.GX + c * L.CW, c % 4 === 0 ? L.ZD : L.ZB);
  for (let c = 0; c <= 12; c += 2) line(L.GX + c * L.CW, L.ZD, L.GX + c * L.CW, L.ZO);
  for (let r = 0; r <= 3; r++) line(r === 0 || r === 3 ? L.ZX : L.GX, L.Z0 + r * L.CH, L.XE, L.Z0 + r * L.CH);
  line(L.ZX, L.Z0, L.ZX, L.ZB); line(L.XE, L.Z0, L.XE, L.ZB); line(L.GX, L.ZD, L.GXE, L.ZD); line(L.GX, L.ZO, L.GXE, L.ZO);
  // numbers and words
  txt('0', (L.ZX + L.GX) / 2, L.Z0 + 1.5 * L.CH, 0.075, INK.green);
  for (let n = 1; n <= 36; n++) { const { x, z } = cellOf(n); txt(String(n), x + (tall ? 0.003 : 0), z + (tall ? 0 : 0.003), tall ? 0.066 : 0.056, INK[colourOf(n)]); }
  for (let i = 0; i < 3; i++) txt('2 to 1', L.GXE + L.EW / 2, L.Z0 + (i + 0.5) * L.CH, tall ? 0.04 : 0.03, '#f3e9c8', '800');
  const words = tall ? ['1–12', '13–24', '25–36'] : ['1st 12', '2nd 12', '3rd 12'];
  words.forEach((w, i) => txt(w, L.GX + (i * 4 + 2) * L.CW, L.ZB + L.DH / 2, tall ? 0.043 : 0.046, '#f3e9c8', '800'));
  const out = tall ? ['1–18', 'EVEN', '', '', 'ODD', '19–36'] : ['1 to 18', 'EVEN', '', '', 'ODD', '19 to 36'];
  out.forEach((w, i) => {
    const x = L.GX + (i * 2 + 1) * L.CW, z = L.ZD + L.OH / 2;
    if (w) { txt(w, x, z, tall ? 0.042 : 0.036, '#f3e9c8', '800'); return; }
    g.save(); g.translate(X(x), Z(z)); const a = (tall ? 0.05 : 0.07) * k, b = (tall ? 0.06 : 0.03) * k;   // the colour diamonds
    g.beginPath(); g.moveTo(-a, 0); g.lineTo(0, -b); g.lineTo(a, 0); g.lineTo(0, b); g.closePath(); g.fillStyle = i === 2 ? FILL.yellow : FILL.black; g.fill(); g.strokeStyle = '#f3e9c8'; g.lineWidth = 0.003 * k; g.stroke(); g.restore();
  });
  // the Rarible mark by the wheel end of the layout
  if (!tall) { g.fillStyle = 'rgba(251,240,0,.55)'; logoR(g, X(L.ZX) - 0.006 * k, Z(0.39), 0.11 * k); }
  return cv;
}
// The rotor's number ring and pocket floors, seen from above.
function rotorCanvas() {
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'), k = S / 2 / 0.27, c = S / 2;
  g.fillStyle = '#1a1208'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 37; i++) {
    const n = EURO[i], a = -pocketAngle(n), col = colourOf(n);     // canvas angles run the other way round from the scene's
    for (const [r0, r1, shade] of [[0.2165, 0.27, 1], [0.16, 0.2165, 0.72]]) {
      g.beginPath(); g.arc(c, c, r1 * k, a - STEP / 2, a + STEP / 2); g.arc(c, c, r0 * k, a + STEP / 2, a - STEP / 2, true); g.closePath();
      g.fillStyle = FILL[col]; g.fill(); if (shade < 1) { g.fillStyle = 'rgba(0,0,0,.34)'; g.fill(); }
    }
    g.save(); g.translate(c + Math.cos(a) * 0.2425 * k, c + Math.sin(a) * 0.2425 * k); g.rotate(a + Math.PI / 2);
    g.font = `900 ${Math.round(0.03 * k)}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK[col]; g.fillText(String(n), 0, 0.001 * k); g.restore();
  }
  g.strokeStyle = '#d8c98a'; g.lineWidth = 0.0016 * k;
  for (let i = 0; i < 37; i++) { const a = -pocketAngle(EURO[i]) + STEP / 2; g.beginPath(); g.moveTo(c + Math.cos(a) * 0.2165 * k, c + Math.sin(a) * 0.2165 * k); g.lineTo(c + Math.cos(a) * 0.268 * k, c + Math.sin(a) * 0.268 * k); g.stroke(); }
  for (const r of [0.2165, 0.2675]) { g.beginPath(); g.arc(c, c, r * k, 0, 7); g.stroke(); }
  return cv;
}
const tex = (cv, aniso = 8) => { const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };
// flat models from Blender carry no texture coordinates: lay the picture over them from above
function planarUV(geo, u, v) { const p = geo.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = u(p.getX(i), p.getZ(i)); uv[i * 2 + 1] = v(p.getX(i), p.getZ(i)); } geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }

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
// how high the surface under the ball is, by distance from the wheel's centre (from the Blender profile)
const BOWL = [[0.268, 0.024], [0.3, 0.034], [0.345, 0.056], [0.362, 0.07], [0.368, 0.088]];
function floorAt(r) {
  if (r < 0.2165) return 0.019;
  if (r < 0.268) return lerp(0.0295, 0.0255, (r - 0.2165) / 0.0515);
  for (let i = 1; i < BOWL.length; i++) if (r <= BOWL[i][0]) return lerp(BOWL[i - 1][1], BOWL[i][1], (r - BOWL[i - 1][0]) / (BOWL[i][0] - BOWL[i - 1][0]));
  return 0.088;
}

export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas; this.t = 0; this.tall = null; this.view = 'table'; this.demo = true;
    this.items = new Map(); this.rings = []; this.onSound = () => {};
    this.rot = 0; this.rotSpeed = 0.5; this.ball = { mode: 'rest', n: 0, land: 0, c: 0.6, rel: 0, speed: 0 };
    this.winCell = null; this.hoverSpot = null; this.shake = 0; this.lay = WIDE;
  }
  async init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.mobile = matchMedia('(pointer: coarse)').matches;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x070203); sc.fog = new THREE.FogExp2(0x070203, 0.045);
    const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);
    this.aniso = r.capabilities.getMaxAnisotropy();

    const loader = new GLTFLoader();
    const buf = glbBytes.buffer.slice(glbBytes.byteOffset, glbBytes.byteOffset + glbBytes.byteLength);
    const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
    const nodes = {}; for (const c of [...gltf.scene.children]) nodes[c.name] = c;
    const node = (n) => nodes[n];
    const prep = (o, cast = true, recv = true, env = 0.22) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = recv; m.material.envMapIntensity = env; } }); return o; };
    const byMat = (o, name) => { let hit = null; o.traverse((m) => { if (m.isMesh && m.material.name === name) hit = m; }); return hit; };

    // room and table
    const room = prep(node('Room'), false, true); sc.add(room);
    // the lamp that hangs over the table: hidden whenever the camera looks down from above it
    this.lampParts = []; let lampY = 9; room.traverse((m) => { if (m.isMesh && /^Lamp/.test(m.material.name)) { this.lampParts.push(m); lampY = Math.min(lampY, new THREE.Box3().setFromObject(m).min.y); } }); this.lampY = lampY;
    const table = this.table = prep(node('Table')); table.position.set(0, 0, 0); sc.add(table);
    const felt = this.felt = byMat(table, 'Felt');
    planarUV(felt.geometry, (x) => (x + 1.6) / 3.2, (x, z) => (z + 0.8) / 1.6);
    felt.material.color.set(0xffffff); felt.material.roughness = 0.96; felt.material.metalness = 0; felt.material.envMapIntensity = 0.05; felt.castShadow = false;
    this.feltTex = {};
    this.leds = []; sc.traverse((m) => { if (m.isMesh && /^Led|LampGlow/.test(m.material.name)) this.leds.push(m.material); });
    for (const m of this.leds) if (m.name === 'LedCyan') { m.color.set(0xff1420); m.emissive.set(0xff1420); }

    // lights
    sc.add(new THREE.HemisphereLight(0xffc8a0, 0x0a0505, 0.16));
    const key = this.key = new THREE.SpotLight(0xfff1d6, 15, 9, 1.0, 0.75, 1.4); key.position.set(0.1, 3.1, 0); key.target.position.set(0.1, 0.7, 0);
    key.castShadow = true; key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048); key.shadow.bias = -0.0004; key.shadow.radius = 5; key.shadow.camera.near = 0.5; key.shadow.camera.far = 5;
    sc.add(key, key.target);
    const rimA = new THREE.PointLight(0xff3040, 5, 12); rimA.position.set(-4.5, 2.2, -3); const rimB = new THREE.PointLight(0xfbf000, 3.5, 12); rimB.position.set(4.5, 2.0, 3.2); sc.add(rimA, rimB);
    const under = new THREE.PointLight(0xff5a3c, 0.8, 3.5); under.position.set(0, 0.25, 0); sc.add(under);
    const lamp = this.wheelLamp = new THREE.SpotLight(0xfff6e0, 7, 4, 0.5, 0.7, 1.2); lamp.position.set(WHEEL.x - 0.2, 2.5, 0.5); lamp.target.position.copy(WHEEL); sc.add(lamp, lamp.target);
    const act = this.actLight = new THREE.SpotLight(0xfbf000, 0, 4, 0.16, 0.6, 1.2); act.position.set(0.3, 2.4, 0); sc.add(act, act.target);

    // the croupier, standing behind the table
    const body = prep(node('DroidBody')), head = prep(node('DroidHead')), tie = prep(node('BowTie'));
    body.position.set(0, 0, 0); head.position.set(0, 1.07, -0.02); tie.position.set(0, 0.985, 0.135); tie.scale.setScalar(1.25);
    const droid = this.dealer = new THREE.Group(); droid.add(body, head, tie); droid.scale.setScalar(1.14); droid.position.set(-0.3, 0, -1.08); sc.add(droid); this.dealerHead = head;
    droid.traverse((m) => { if (!m.isMesh) return; if (m.material.name === 'Suit') m.material.color.set(0x1a1a22); if (m.material.name === 'Eye') { m.material.color.set(0xff0a14); m.material.emissive.set(0xff0a14); } });

    // the wheel: the bowl stands still, the rotor turns, the ball is moved by hand
    const wheel = this.wheel = new THREE.Group(); wheel.position.copy(WHEEL); sc.add(wheel);
    const bowl = prep(node('WheelBowl'), true, true, 0.55); bowl.position.set(0, 0, 0); wheel.add(bowl);
    const rotor = this.rotor = prep(node('WheelRotor'), true, true, 0.6); rotor.position.set(0, 0, 0); wheel.add(rotor);
    const ring = byMat(rotor, 'WheelNumbers'); planarUV(ring.geometry, (x) => 0.5 + x / 0.54, (x, z) => 0.5 + z / 0.54);
    ring.material.map = tex(rotorCanvas(), this.aniso); ring.material.color.set(0xffffff); ring.material.metalness = 0.15; ring.material.roughness = 0.3; ring.castShadow = false;
    const ballNode = prep(node('Ball'), true, false, 0.9); ballNode.position.set(0, 0, 0); this.ballMesh = ballNode; wheel.add(ballNode);
    const dolly = this.dolly = prep(node('Dolly'), true, false, 0.9); dolly.visible = false; sc.add(dolly);
    dolly.traverse((m) => { if (m.isMesh) { m.material.emissive = new THREE.Color(0xfbf000); m.material.emissiveIntensity = 0.45; } });

    // chips: one instanced mesh per player colour, colours baked into the vertices
    const chipNode = node('Chip'); this.chipSets = [];
    const bb = new THREE.Box3().setFromObject(chipNode); this.chipH = bb.max.y - bb.min.y; this.chipBase = -bb.min.y + chipNode.position.y;
    for (const base of SEAT_COLS) {
      const parts = []; chipNode.traverse((m) => {
        if (!m.isMesh) return; const gq = m.geometry.clone(); const n = gq.attributes.position.count, col = new Float32Array(n * 3);
        const mine = base === '#fbf000', name = m.material.name;
        const c = new THREE.Color(mine ? (name === 'ChipBase' ? '#101014' : '#fbf000') : name === 'ChipStripe' ? '#0b0b12' : base).convertSRGBToLinear();
        if (!mine && name === 'ChipInlay') c.lerp(new THREE.Color('#0b0b12').convertSRGBToLinear(), 0.2);
        for (let q = 0; q < n; q++) { col[q * 3] = c.r; col[q * 3 + 1] = c.g; col[q * 3 + 2] = c.b; }
        gq.setAttribute('color', new THREE.BufferAttribute(col, 3)); gq.deleteAttribute('uv'); parts.push(gq);
      });
      const geo = mergeGeometries(parts, false);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.25 });
      const im = new THREE.InstancedMesh(geo, mat, 240); im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false; sc.add(im);
      this.chipSets.push(im);
    }

    // glow over the boxes a bet covers, the mark where a chip will land, and the winning box
    const cellGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.glows = []; for (let i = 0; i < 20; i++) { const m = new THREE.Mesh(cellGeo, this.glowMat); m.visible = false; m.renderOrder = 2; sc.add(m); this.glows.push(m); }
    this.mark = new THREE.Mesh(new THREE.RingGeometry(0.021, 0.027, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false })); this.mark.visible = false; this.mark.renderOrder = 3; sc.add(this.mark);
    this.winMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.winGlow = new THREE.Mesh(cellGeo, this.winMat); this.winGlow.visible = false; this.winGlow.renderOrder = 2; sc.add(this.winGlow);
    // the light that rides with the ball's pocket once it has landed
    this.pocketGlow = new THREE.PointLight(0xfbf000, 0, 0.5); wheel.add(this.pocketGlow);
    // shockwaves and a beam over the winning number
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; sc.add(m); this.rings.push({ m, t: 1 }); }
    const beamGeo = new THREE.CylinderGeometry(0.015, 0.08, 0.8, 32, 1, true); beamGeo.translate(0, 0.4, 0);
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.beam.visible = false; sc.add(this.beam);

    // particles
    const N = this.pN = 700; this.pPos = new Float32Array(N * 3); this.pCol = new Float32Array(N * 3); this.pVel = new Float32Array(N * 3); this.pLife = new Float32Array(N); this.pNext = 0;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    const dot = document.createElement('canvas'); dot.width = dot.height = 64; const dg = dot.getContext('2d'); const grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, 'rgba(255,255,255,.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); dg.fillStyle = grd; dg.fillRect(0, 0, 64, 64);
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.points.frustumCulled = false; sc.add(this.points);
    for (let i = 0; i < N; i++) this.pPos[i * 3 + 1] = -50;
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
    this.camPos = V(3.2, 2.2, 3.4); this.camTgt = V(0, 0.8, 0); this.camFov = 42; this.camUp = V(0, 1, 0);
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(V(0, 1, 0), -FELT_Y);
    this.setQuality(/[?&]low/.test(location.search) ? 0 : 3);
    this.resize(); this.placeBall(0);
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
    const tall = h > w * 1.05;
    if (tall !== this.tall) {
      this.tall = tall; const key = tall ? 'tall' : 'wide'; this.lay = tall ? TALL : WIDE;
      if (!this.feltTex[key]) this.feltTex[key] = tex(feltCanvas(this.lay, this.mobile ? 2048 : 4096), this.aniso);
      for (const it of this.items.values()) it.pos = this.spotPos(it.spot, it.owner);          // the chips move with the printing
      if (this.winCell) { const c = this.cellBox(this.winCell.n); this.winCell.x = c.x; this.winCell.z = c.z; }
      this.felt.material.map = this.feltTex[key]; this.felt.material.needsUpdate = true;
      this.dealer.position.set(tall ? 0.25 : -0.3, 0, -1.08);
    }
    this.aim();
  }
  // where the camera sits for each view. Wide screens look across the table from the long side; tall
  // phone screens look down its length from the end, with the wheel at the far end.
  aim() {
    const asp = this.camera.aspect, p = this.tall, fit = (half) => 2 * Math.atan(Math.tan(half * Math.PI / 180) / asp) * 180 / Math.PI;
    if (p) {
      this.views = {
        table: { pos: V(1.0, 3.7, 0), tgt: V(0.3, 0.76, 0), fov: Math.min(70, Math.max(30, fit(15.2))), up: V(-1, 0.25, 0).normalize() },
        wheel: { pos: V(WHEEL.x + 0.75, 1.75, 0), tgt: V(WHEEL.x + 0.02, 0.79, 0), fov: Math.min(72, Math.max(40, fit(26))) },
      };
    } else {
      this.views = {
        table: { pos: V(0.02, 2.4, 2.5), tgt: V(0.02, 0.76, 0.1), fov: Math.min(62, Math.max(28, fit(29.5))) },
        wheel: { pos: V(WHEEL.x + 0.1, 1.8, 1.0), tgt: V(WHEEL.x, 0.79, 0.02), fov: Math.max(24, Math.min(50, fit(29))) },
      };
    }
    const k = p ? 0.17 : 0.08;   // leave room at the bottom for the buttons
    this.camera.setViewOffset(this.w, this.h * (1 + k), 0, this.h * k, this.w, this.h);
  }
  setView(name) { this.view = name; }
  setDemo(on) { this.demo = on; }

  // ---------- chips ----------
  cellBox(n) { return this.lay.SPOTS['n' + n]; }
  spotPos(spot, owner) {
    const p = this.lay.SPOTS[spot]; if (!p) return null;
    if (owner === 0) return V(p.x, 0, p.z);
    const a = owner * 1.9 + 0.5, r = p.kind === 'cell' ? 0.04 : 0.032;
    return V(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r * 0.9);
  }
  // mine = { spot: 100 }, others = [{ bets: { spot: 100 } }] (drawn in their own colours). New chips drop in, missing ones lift off.
  setBets(mine, others = [], instant = false) {
    const want = new Map();
    for (const s in mine) if (WIDE.SPOTS[s]) want.set('0|' + s, { owner: 0, spot: s });
    others.forEach((o, i) => { const owner = 1 + (i % (SEAT_COLS.length - 1)); for (const s in o.bets) if (WIDE.SPOTS[s] && !want.has(owner + '|' + s)) want.set(owner + '|' + s, { owner, spot: s }); });
    for (const [key, it] of this.items) if (!want.has(key) && it.state !== 'out' && it.state !== 'lose') { it.state = 'out'; it.t = 0; }
    let fresh = 0;
    for (const [key, w] of want) {
      const it = this.items.get(key); if (it && it.state !== 'out' && it.state !== 'lose') continue;
      const pos = this.spotPos(w.spot, w.owner); this.items.set(key, { ...w, pos, state: instant ? 'stay' : 'in', t: 0, spin: Math.random() * 6 }); fresh++;
    }
    return fresh;
  }
  // The spin is over: the dolly marks the number, losing chips are swept to the croupier, winners stay and shine.
  settle(number) {
    const { x, z } = this.cellBox(number); this.winCell = { n: number, x, z, t: 0 };
    let mineWon = false;
    for (const it of this.items.values()) {
      if (it.state === 'out') continue;
      const win = numbersOf(it.spot).includes(number);
      if (win) { it.state = 'win'; it.t = 0; if (it.owner === 0) { mineWon = true; this.burst(V(it.pos.x, FELT_Y + 0.02, it.pos.z), 0xfbf000, 26, 0.9); } }
      else { it.state = 'lose'; it.t = -Math.random() * 0.35; }
    }
    this.dolly.visible = true; this.dolly.position.set(x, FELT_Y + 0.5, z);
    this.ringAt(V(x, FELT_Y + 0.004, z), 0xfbf000, 0.34);
    return mineWon;
  }
  clearTable() { this.winCell = null; this.dolly.visible = false; this.winGlow.visible = false; this.beam.visible = false; for (const it of this.items.values()) if (it.state !== 'out' && it.state !== 'lose') { it.state = 'out'; it.t = 0; } }
  hover(spot) { this.hoverSpot = spot && WIDE.SPOTS[spot] ? spot : null; }

  // ---------- the wheel ----------
  // Ball angles are measured against the rotor, so wherever the rotor is when the ball stops, the
  // ball is in the pocket of the number the server drew.
  spinTo(number, seconds) {
    const b = this.ball; b.n = number; b.land = this.t + Math.max(0.05, seconds); b.mode = 'spin'; b.fret = null; b.dropped = false;
    b.c = Math.min(3, (9.5 + 1.8) / (2 * Math.max(1.2, seconds)));   // sets how fast the ball starts: about a turn and a half a second
  }
  rest(number) { const b = this.ball; b.n = number; b.mode = 'rest'; b.speed = 0; }
  placeBall(dt) {
    const b = this.ball, tau = b.mode === 'spin' ? b.land - this.t : 0;
    let rel = 0, r = POCKET_R, hop = 0;
    if (b.mode === 'spin' && tau > 0) {
      rel = b.c * tau * tau;
      const tin = Math.sqrt(0.07 / b.c);                                  // from here on the ball is over its own pocket
      if (tau >= 3.2) r = TRACK_R + Math.sin(this.t * 9) * 0.0006;
      else if (tau >= 1.25) r = lerp(TRACK_R, 0.272, smooth(3.2, 1.25, tau)) + Math.sin(tau * 14) * 0.004 * smooth(3.2, 2.2, tau) * smooth(1.25, 1.6, tau);
      else if (tau >= 0.5) r = lerp(0.272, 0.2, ease((1.25 - tau) / 0.75));
      else r = lerp(0.2, POCKET_R, 1 - tau / 0.5);
      if (tau >= tin) hop = (0.017 + 0.022 * Math.abs(Math.sin(Math.PI * (tau - tin) / 0.28)) * (0.35 + 0.65 * Math.min(1, (tau - tin) / 0.83))) * smooth(1.3, 1.05, tau);
      else hop = 0.017 * (tau / tin) ** 2 + 0.006 * Math.abs(Math.sin(Math.PI * tau / (tin / 2))) * (tau / tin);
      if (tau < 3.2 && tau > 1.3) hop += 0.006 * Math.abs(Math.sin(tau * 9)) * smooth(3.2, 2.6, tau) * smooth(1.3, 1.7, tau);   // knocked about by the diamonds
      b.speed = Math.abs(this.rotSpeed - 2 * b.c * tau) * smooth(0.9, 1.6, tau);
      // sounds: leaving the track, each fret it clips, and the landing
      if (!b.dropped && tau < 3.2) { b.dropped = true; this.onSound('drop'); }
      if (tau < 1.2) { const f = Math.floor(rel / STEP + 0.5); if (b.fret !== null && f !== b.fret) this.onSound('fret', Math.min(1, 0.35 + tau)); b.fret = f; }
    } else if (b.mode === 'spin') {
      b.mode = 'rest'; b.speed = 0; this.onSound('land'); this.landGlow = 0.03;
      const a = this.rot + pocketAngle(b.n); this.burst(V(WHEEL.x + Math.cos(a) * POCKET_R, WHEEL.y + 0.05, WHEEL.z - Math.sin(a) * POCKET_R), 0xfbf000, 30, 0.7);
      if (this.onLand) this.onLand(b.n);
    }
    const a = this.rot + pocketAngle(b.n) + rel, y = floorAt(r) + BALL_R + hop;
    this.ballMesh.position.set(Math.cos(a) * r, y, -Math.sin(a) * r);
    this.ballMesh.rotation.x += dt * b.speed * 3; this.ballMesh.rotation.z += dt * b.speed * 2;
    this.pocketGlow.position.set(Math.cos(a) * POCKET_R, 0.06, -Math.sin(a) * POCKET_R);
    b.rel = rel;
  }
  ballWorld() { return this.ballMesh.getWorldPosition(V()); }

  // ---------- pointer ----------
  feltPoint(cx, cy) {
    const rc = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - rc.left) / rc.width) * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1), this.camera);
    return this.ray.ray.intersectPlane(this.plane, V());
  }
  pick(cx, cy, reach) { const p = this.feltPoint(cx, cy); return p ? this.lay.spotAt(p.x, p.z, reach) : null; }
  project(v) { const p = v.clone().project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, behind: p.z > 1 }; }
  spotScreen(spot, lift = 0.02) { const p = this.lay.SPOTS[spot]; return p ? this.project(V(p.x, FELT_Y + lift, p.z)) : null; }
  wheelScreen() { return this.project(V(WHEEL.x, WHEEL.y + 0.2, WHEEL.z)); }

  // ---------- effects ----------
  burst(pos, color, n = 20, power = 1) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const k = this.pNext = (this.pNext + 1) % this.pN, a = Math.random() * Math.PI * 2, s = (0.25 + Math.random() * 0.9) * power;
      this.pPos[k * 3] = pos.x; this.pPos[k * 3 + 1] = pos.y; this.pPos[k * 3 + 2] = pos.z;
      this.pVel[k * 3] = Math.cos(a) * s * 0.6; this.pVel[k * 3 + 1] = 0.5 + Math.random() * 1.3 * power; this.pVel[k * 3 + 2] = Math.sin(a) * s * 0.6;
      const w = 0.6 + Math.random() * 0.4; this.pCol[k * 3] = c.r * w; this.pCol[k * 3 + 1] = c.g * w; this.pCol[k * 3 + 2] = c.b * w; this.pLife[k] = 0.7 + Math.random() * 0.8;
    }
  }
  ringAt(pos, color, size = 0.4) { const r = this.rings.find((x) => x.t >= 1) || this.rings[0]; r.t = 0; r.size = size; r.m.position.copy(pos); r.m.material.color.set(color); r.m.visible = true; }
  celebrate(big) {
    const c = this.winCell; if (!c) return;
    if (big) { this.beam.visible = true; this.beam.position.set(c.x, FELT_Y, c.z); this.beamT = 0; }
    for (let i = 0; i < (big ? 5 : 2); i++) this.burst(V(c.x + (Math.random() - 0.5) * 0.3, FELT_Y + 0.05, c.z + (Math.random() - 0.5) * 0.2), i % 2 ? 0xffffff : 0xfbf000, 40, big ? 1.5 : 1);
    this.ringAt(V(c.x, FELT_Y + 0.004, c.z), 0xfbf000, big ? 0.6 : 0.4); this.shake = big ? 0.35 : 0.15;
  }

  update(dt) {
    this.t += dt; const t = this.t, b = this.ball;
    // the rotor never stops: it idles, picks up for a spin and eases back
    const target = b.mode === 'spin' ? lerp(0.75, 1.9, smooth(0.6, 5, b.land - t)) : 0.5;
    this.rotSpeed += (target - this.rotSpeed) * Math.min(1, dt * (target > this.rotSpeed ? 2.5 : 0.8));
    this.rot = (this.rot + this.rotSpeed * dt) % (Math.PI * 2); this.rotor.rotation.y = this.rot;
    this.placeBall(dt);
    this.landGlow = Math.max(0, (this.landGlow || 0) - dt * 0.02); this.pocketGlow.intensity = b.mode === 'spin' ? 0 : this.landGlow + (this.winCell ? 0.012 + Math.sin(t * 6) * 0.006 : 0);

    // chips
    const counts = new Array(this.chipSets.length).fill(0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = V(), p3 = V(), up = V(0, 1, 0);
    for (const [key, it] of this.items) {
      it.t += dt; let x = it.pos.x, z = it.pos.z, y = FELT_Y + this.chipBase, sc = it.owner === 0 ? 1.4 : 1.12, rot = it.spin;
      if (this.lay.SPOTS[it.spot].kind !== 'cell') sc *= 0.82;
      if (it.state === 'in') { const k = Math.min(1, it.t / 0.22); y += (1 - ease(k)) * 0.16; rot += (1 - k) * 2; if (k >= 1) { it.state = 'stay'; if (it.owner === 0) this.ringAt(V(x, FELT_Y + 0.003, z), 0xfbf000, 0.07); } }
      else if (it.state === 'out') { const k = it.t / 0.2; if (k >= 1) { this.items.delete(key); continue; } y += k * 0.1; sc *= 1 - k; }
      else if (it.state === 'lose') {
        if (it.t > 0) { const k = Math.min(1, it.t / 0.75), e = k * k * (3 - 2 * k); x = lerp(x, this.dealer.position.x + (x - 0.3) * 0.2, e); z = lerp(z, -0.62, e); sc *= 1 - smooth(0.75, 1, k); if (k >= 1) { this.items.delete(key); continue; } }
      } else if (it.state === 'win') { y += Math.abs(Math.sin(Math.min(it.t, 1.2) * 7)) * 0.03 * Math.max(0, 1 - it.t / 1.2); }
      const set = this.chipSets[it.owner]; if (counts[it.owner] >= 240) continue;
      q.setFromAxisAngle(up, rot); p3.set(x, y, z); s3.set(sc, sc, sc); m4.compose(p3, q, s3); set.setMatrixAt(counts[it.owner]++, m4);
    }
    this.chipSets.forEach((set, i) => { set.count = counts[i]; set.instanceMatrix.needsUpdate = true; });

    // glow over what the pointed-at bet covers
    let gi = 0; const hs = this.hoverSpot;
    if (hs) {
      const p = this.lay.SPOTS[hs], cells = numbersOf(hs).map((n) => this.cellBox(n));
      if (p.kind === 'cell' && !/^n\d+$/.test(hs)) cells.push(p);
      for (const c of cells) { const g = this.glows[gi++]; if (!g) break; g.visible = true; g.position.set(c.x, FELT_Y + 0.0015, c.z); g.scale.set(c.w - 0.006, 1, c.h - 0.006); }
      this.glowMat.opacity = 0.11 + Math.sin(t * 7) * 0.03; this.mark.visible = true; this.mark.position.set(p.x, FELT_Y + 0.002, p.z);
    } else this.mark.visible = false;
    for (; gi < this.glows.length; gi++) this.glows[gi].visible = false;

    // the winning number: the dolly comes down on it and the box pulses
    const wc = this.winCell;
    if (wc) {
      wc.t += dt; const k = Math.min(1, wc.t / 0.45), box = this.cellBox(wc.n);
      let stack = 0; for (const it of this.items.values()) if (it.spot === 'n' + wc.n && it.owner === 0 && it.state !== 'out') stack = this.chipH;
      this.dolly.position.set(wc.x, FELT_Y + stack + (1 - ease(k)) * 0.5, wc.z); this.dolly.rotation.y = t * 0.8;
      this.winGlow.visible = true; this.winGlow.position.set(box.x, FELT_Y + 0.002, box.z); this.winGlow.scale.set(box.w, 1, box.h); this.winMat.opacity = 0.2 + Math.sin(t * 8) * 0.1;
      this.actLight.target.position.set(wc.x, FELT_Y, wc.z); this.actLight.intensity = lerp(this.actLight.intensity, 6, dt * 5);
    } else this.actLight.intensity = lerp(this.actLight.intensity, 0, dt * 5);
    if (this.beam.visible) { this.beamT += dt; const k = this.beamT / 1.6; this.beam.material.opacity = Math.max(0, 0.1 * (1 - k)); this.beam.scale.set(1 + k * 0.6, 1 + k * 0.3, 1 + k * 0.6); if (k >= 1) this.beam.visible = false; }
    for (const r of this.rings) { if (r.t >= 1) continue; r.t += dt * 1.6; const s = (r.size || 0.4) * ease(Math.min(1, r.t)); r.m.scale.set(s, s, s); r.m.material.opacity = 0.9 * (1 - r.t); if (r.t >= 1) r.m.visible = false; }

    // particles and dust
    for (let i = 0; i < this.pN; i++) { if (this.pLife[i] <= 0) continue; this.pLife[i] -= dt; this.pVel[i * 3 + 1] -= 2.4 * dt; for (let a = 0; a < 3; a++) this.pPos[i * 3 + a] += this.pVel[i * 3 + a] * dt; if (this.pLife[i] <= 0) this.pPos[i * 3 + 1] = -50; else { const f = 1 - dt * 1.4; this.pCol[i * 3] *= f; this.pCol[i * 3 + 1] *= f; this.pCol[i * 3 + 2] *= f; } }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;
    this.dust.rotation.y = t * 0.01;
    for (const m of this.leds) if (m.emissiveIntensity !== undefined) m.emissiveIntensity = (m.name === 'LampGlow' ? 2.2 : 3.4) + Math.sin(t * 1.3 + (m.name.length % 3)) * 0.5 + (b.mode === 'spin' ? Math.sin(t * 9) * 0.8 : 0);

    // the croupier watches the ball while it runs, the table otherwise
    const look = b.mode === 'spin' ? Math.atan2(WHEEL.x - this.dealer.position.x, 1.08) : Math.sin(t * 0.4) * 0.25;
    this.dealer.rotation.y += (look * 0.55 - this.dealer.rotation.y) * Math.min(1, dt * 3); this.dealerHead.rotation.y += (look * 0.45 - this.dealerHead.rotation.y) * Math.min(1, dt * 4);
    this.dealerHead.rotation.x = (b.mode === 'spin' ? 0.22 : 0.12) + Math.sin(t * 1.1) * 0.02; this.dealer.position.y = Math.sin(t * 1.7) * 0.006;

    // camera
    let pos, tgt, fov, up2 = V(0, 1, 0);
    if (this.demo) { const a = t * 0.07 + 0.5; pos = V(Math.sin(a) * 3.3, 1.75 + Math.sin(t * 0.11) * 0.2, Math.cos(a) * 3.0); tgt = V(-0.25, 0.82, 0); fov = this.tall ? 58 : 40; }
    else { const v = this.views[this.view] || this.views.table; pos = v.pos; tgt = v.tgt; fov = v.fov; if (v.up) up2 = v.up; }
    let k = Math.min(1, dt * (this.demo ? 1.2 : 3.2));
    if (this.filmCam) { pos = this.filmCam.pos; tgt = this.filmCam.tgt; fov = this.filmCam.fov; up2 = V(0, 1, 0); k = 1; }   // filming: the camera is on rails
    this.camPos.lerp(pos, k); this.camTgt.lerp(tgt, k); this.camFov += (fov - this.camFov) * k; this.camUp.lerp(up2, k).normalize();
    this.shake = Math.max(0, this.shake - dt * 1.2); const sh = this.shake * 0.012;
    this.camera.position.copy(this.camPos).add(V((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0));
    const hide = this.camera.position.y > this.lampY - 0.15; for (const m of this.lampParts) m.visible = !hide;
    this.camera.up.copy(this.camUp); this.camera.fov = this.camFov; this.camera.lookAt(this.camTgt); this.camera.updateProjectionMatrix();
    this.final.uniforms.uTime.value = t % 100;
  }
  render() { if (this.quality > 0) this.composer.render(); else this.renderer.render(this.scene, this.camera); }
}
