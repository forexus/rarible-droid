// Curling Legends: everything drawn in 3D. A lane of ice floating in a galaxy (modelled in Blender),
// the stones, the energy brushes that sweep, the lights, cameras and effects. The ice is a real
// mirror: the scene is drawn a second time, upside down, and shows through the pebbled surface.
// It shows what the match (engine.js) says and decides nothing.
// The game's x runs across the sheet and y down it; in the scene that is x and minus z.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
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
const Y0 = -27.6, Y1 = 3.7;                 // the lane, from the launch end to the far end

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
  g.font = '900 150px "Arial Black", Arial, sans-serif'; g.fillStyle = 'rgba(20,70,190,.34)'; g.fillText('CURLING LEGENDS', 0, -70);
  g.font = '800 62px Arial, sans-serif'; g.fillStyle = 'rgba(220,20,30,.36)'; g.fillText('A  RARIBLE  ORIGINAL', 0, 110);
  return cv;
}
// the fine bumps of pebbled ice, as a normal map
function pebble() {
  const S = 256, cv = canvasOf(S, S), g = cv.getContext('2d'), h = new Float32Array(S * S);
  for (let n = 0; n < 900; n++) { const x = Math.random() * S, y = Math.random() * S, r = 2 + Math.random() * 4; for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const d = Math.hypot(i, j) / r; if (d < 1) h[(((y + j) | 0) + S) % S * S + (((x + i) | 0) + S) % S] += (1 - d * d) * 0.6; } }
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], b = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x], i = (y * S + x) * 4; img.data[i] = 128 + a * 90; img.data[i + 1] = 128 + b * 90; img.data[i + 2] = 255; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// frost and the long scratches stones and brushes leave along the lane (white = worn, matt ice)
function frost() {
  const S = 512, cv = canvasOf(S, S), g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1500; i++) { const x = Math.random() * S, y = Math.random() * S, len = 30 + Math.random() * 260, a = 0.015 + Math.random() * 0.05; g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 0.6 + Math.random() * 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 14, y + len); g.stroke(); g.beginPath(); g.moveTo(x, y - S); g.lineTo(x, y - S + len); g.stroke(); }
  for (let i = 0; i < 90; i++) { const x = Math.random() * S, y = Math.random() * S, r = 20 + Math.random() * 70, rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, 'rgba(255,255,255,.10)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// One look per end: the colours of the galaxy and the accent of the lane's lights (the same five looks as the other Rarible Originals).
export const ZONE_LOOK = [
  { accent: 0x22d3ff, c0: [.004, .008, .03], c1: [.016, .035, .12], c2: [.05, .085, .26], nebA: [.1, .42, .95], nebB: [.95, .62, .16], seed: 3.1 },
  { accent: 0xb76bff, c0: [.016, .005, .045], c1: [.07, .022, .16], c2: [.2, .065, .36], nebA: [.9, .22, .85], nebB: [.3, .36, 1], seed: 11.7 },
  { accent: 0xff8a1f, c0: [.02, .004, .003], c1: [.12, .022, .012], c2: [.4, .11, .025], nebA: [1, .4, .07], nebB: [.9, .1, .07], seed: 23.3 },
  { accent: 0x8fe9ff, c0: [.002, .012, .03], c1: [.01, .07, .15], c2: [.04, .24, .38], nebA: [.25, .85, 1], nebB: [.2, .42, 1], seed: 37.9 },
  { accent: 0x3dff8a, c0: [0, .005, .004], c1: [.005, .04, .027], c2: [.02, .16, .09], nebA: [.12, 1, .45], nebB: [.62, 1, .2], seed: 51.3 },
];
// the crystals in the rocks glow in three colours per end: the accent first, then two partners
const CRYSTAL_LOOK = [[0x22d3ff, 0xfbf000, 0x6f7dff], [0xb76bff, 0x22d3ff, 0xfbf000], [0xff8a1f, 0xfbf000, 0xff3b30], [0x8fe9ff, 0x4d7dff, 0x3dff8a], [0x3dff8a, 0xfbf000, 0x22d3ff]];
const SKY_FRAG = `varying vec3 vDir;uniform vec3 c0,c1,c2,nebA,nebB;uniform float seed;
float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float ns(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*ns(p);p*=2.03;a*=.5;}return s;}
void main(){vec3 d=normalize(vDir);float h=d.y*.5+.5;vec3 col=mix(c2,c1,smoothstep(0.,.55,h))*.6;col=mix(col,c0,smoothstep(.45,1.,h));
 vec3 p=d*2.1+seed,w=vec3(fbm(p+1.7),fbm(p+5.2),fbm(p+9.1))-.5;float n1=fbm(p*1.25+w*2.2),n2=fbm(p*1.9-w*1.8+13.);
 col+=nebA*pow(smoothstep(.46,.88,n1),1.6)*.55+nebB*pow(smoothstep(.5,.9,n2),1.7)*.5;
 float bd=dot(d,normalize(vec3(.3,.9,.3))),band=exp(-bd*bd*13.),dust=fbm(d*7.+seed*3.+w*1.5);col+=mix(nebA,vec3(1.),.4)*band*(.03+dust*dust*.45);
 gl_FragColor=vec4(col,1.);}`;
/* The ice. Paint (rings, lines, lettering) lies under the surface; on top comes the mirror image of
   the scene, bent by the pebble, strongest at a low angle and dulled where the ice is scratched. */
const IceShader = {
  name: 'IceShader',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, tNormal: { value: null }, tHouse: { value: null }, tArt: { value: null }, tFrost: { value: null },
    uAccent: { value: new THREE.Color(0x22d3ff) }, uSpot: { value: new THREE.Vector4(0, 0, 0, 0) }, uReflect: { value: 1 }, uParty: { value: new THREE.Vector4(0, 0, 0, 0) } },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vWorld;
    void main(){ vUv = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D tDiffuse, tNormal, tHouse, tArt, tFrost; uniform vec3 uAccent; uniform vec4 uSpot, uParty; uniform float uReflect; varying vec4 vUv; varying vec3 vWorld;
    float ln(float d, float w){ return 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.012, abs(d)); }
    void main(){
      float gx = vWorld.x, gy = -vWorld.z; vec3 V = normalize(cameraPosition - vWorld);
      vec3 nm = texture2D(tNormal, vec2(gx, gy) * 2.1).xyz * 2.0 - 1.0; vec3 N = normalize(vec3(nm.x * 0.22, 1.0, nm.y * 0.22));
      float fr = texture2D(tFrost, vec2(gx / 4.75 + 0.5, gy * 0.07)).r;
      vec3 ice = mix(vec3(0.20, 0.33, 0.50), vec3(0.62, 0.78, 0.92), fr * 0.34);
      vec4 h = (abs(gx) < 2.0 && abs(gy) < 2.0) ? texture2D(tHouse, vec2(gx / 4.0 + 0.5, 0.5 - gy / 4.0)) : vec4(0.0);
      vec3 paint = mix(ice, h.rgb, h.a * 0.93);
      float red = max(ln(gy - ${HOG.toFixed(2)}, 0.1), ln(gy - (${NEAR_HOG.toFixed(2)}), 0.1)); paint = mix(paint, vec3(0.80, 0.05, 0.09), red * 0.92);
      float blue = max(max(ln(gy - ${TEE.toFixed(2)}, 0.03), ln(gy - ${BACK.toFixed(3)}, 0.03)), ln(gx, 0.022)); paint = mix(paint, vec3(0.05, 0.16, 0.46), blue * 0.75);
      vec2 auv = vec2(gx / 3.6 + 0.5, 0.5 - (gy + 13.4) / 14.0); if (auv.x > 0.0 && auv.x < 1.0 && auv.y > 0.0 && auv.y < 1.0) { vec4 a = texture2D(tArt, auv); paint = mix(paint, a.rgb, a.a); }
      // light: the lane's own glow, a pool over the house, the light that follows the stone, the rails
      float pool = exp(-dot(vec2(gx, gy + 0.8), vec2(gx, gy + 0.8)) / 34.0), spot = uSpot.w * exp(-dot(vec2(gx, gy) - uSpot.xy, vec2(gx, gy) - uSpot.xy) / 3.5), edge = smoothstep(1.35, 2.375, abs(gx));
      vec3 lit = paint * (0.55 + 0.3 * pool + 0.35 * spot) + uAccent * edge * edge * 0.10 + uParty.rgb * uParty.w * pool * 0.22;
      // the mirror image, bent by the pebble
      vec2 off = nm.xy * 0.016 * vUv.w; vec3 refl = (texture2DProj(tDiffuse, vUv + vec4(off, 0.0, 0.0)).rgb + texture2DProj(tDiffuse, vUv + vec4(-off.y, off.x, 0.0, 0.0) * 0.6).rgb) * 0.5;
      float fres = 0.34 + 0.66 * pow(1.0 - max(dot(V, N), 0.0), 2.6), gloss = (1.0 - fr * 0.45) * (1.0 - h.a * 0.18);
      vec3 col = lit * (1.0 - fres * 0.5) + refl * fres * gloss * uReflect * 1.15;
      vec3 L = normalize(vec3(-0.25, 0.9, 0.4)); col += vec3(1.0) * pow(max(dot(reflect(-L, N), V), 0.0), 600.0) * 0.05;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};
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
    this.canvas = canvas; this.t = 0; this.fx = true; this.popups = []; this.match = null; this.gone = []; this.shake = 0; this.flash = 0; this.plan = null; this.halos = []; this.filmCam = null; this.state = 'menu'; this.zone = -1; this.neon = [];
    this.mobile = matchMedia('(pointer: coarse)').matches;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = false; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400); this.camPos = P(6, -4, 5); this.camTgt = P(0, -1, 0); this.camFov = 45;
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ready = this.build(glb);
  }
  async build(glb) {
    const sc = this.scene, r = this.renderer, aniso = r.capabilities.getMaxAnisotropy();
    const buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
    const nodes = {}; for (const c of [...gltf.scene.children]) nodes[c.name] = c;
    const each = (o, fn) => { o.traverse((m) => { if (m.isMesh) fn(m); }); return o; };

    // ---------- the galaxy: drawn once an end into a cube, as the background and as what the glass and the stones reflect ----------
    this.skyUniforms = { c0: { value: new THREE.Vector3() }, c1: { value: new THREE.Vector3() }, c2: { value: new THREE.Vector3() }, nebA: { value: new THREE.Vector3() }, nebB: { value: new THREE.Vector3() }, seed: { value: 0 } };
    this.skyScene = new THREE.Scene();
    this.skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: this.skyUniforms, vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: SKY_FRAG })));
    this.cards = new THREE.Group();      // light cards: only the reflections see them; they give the glass and the granite their highlights
    const card = (w, h, pos, power) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); this.cards.add(m); return m; };
    card(26, 9, [0, 30, 18], 2.4); card(8, 30, [-30, 6, 10], 1.2); this.cardA = card(8, 30, [30, 6, 10], 2); this.cardB = card(30, 6, [0, 20, -30], 1.6); card(5, 5, [14, 16, 30], 4);
    this.skyScene.add(this.cards);
    this.bgTarget = new THREE.WebGLCubeRenderTarget(this.mobile ? 512 : 1024); this.envTarget = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    this.bgCam = new THREE.CubeCamera(1, 100, this.bgTarget); this.envCam = new THREE.CubeCamera(1, 100, this.envTarget); this.pmrem = new THREE.PMREMGenerator(r);
    sc.background = this.bgTarget.texture;
    const sn = 1600, sp = new Float32Array(sn * 3); for (let i = 0; i < sn; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(180); sp.set([v.x, v.y, v.z], i * 3); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfeaff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false })); sc.add(this.stars);
    this.stars.layers.set(1); this.camera.layers.enable(1);      // pin-point stars are left out of the mirror image: magnified there they would look like dirt on the ice

    // ---------- the lane (Blender): a slab of dark crystal with neon rails, hog-line pylons and the launch pad ----------
    const glassy = (m, env = 1.1) => { m.material.envMapIntensity = env; if (/^Neon/.test(m.material.name)) this.neon.push(m.material); };
    sc.add(each(nodes.Lane, (m) => { m.material.side = THREE.DoubleSide; m.material.envMapIntensity = 1.2; if (m.material.name === 'LaneGlass') { m.material.transparent = true; m.material.opacity = 0.92; } }));
    sc.add(each(nodes.Rails, glassy)); sc.add(each(nodes.HogPylons, glassy));
    const pad = this.pad = each(nodes.Pad, glassy); pad.position.copy(P(0, START - 0.55, 0.004)); sc.add(pad);
    // rocks with crystals inside them drift round the lane (Blender: three split-open geodes and two smaller rocks),
    // and a ringed planet hangs far behind the house
    this.rockMat = new THREE.MeshStandardMaterial({ color: 0x7c859b, metalness: 0.45, roughness: 0.55, envMapIntensity: 1.25, flatShading: true });
    // the hollow and the crystals take their colour, and their glow, from each rock's own instance colour
    // (and each facet glows a little differently, so a crystal reads as cut glass and not as a flat patch of light)
    const glowByRock = (m) => { m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#ifdef USE_COLOR\n  totalEmissiveRadiance *= vColor * (0.3 + 1.0 * pow(abs(dot(normal, normalize(vec3(0.45, 0.75, 0.5)))), 1.5));\n#endif'); }; return m; };
    this.innerMat = glowByRock(new THREE.MeshStandardMaterial({ color: 0x2a3340, metalness: 0.2, roughness: 0.35, envMapIntensity: 0.8, flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.3 }));
    this.crystalMat = glowByRock(new THREE.MeshStandardMaterial({ color: 0x8a8a8a, metalness: 0, roughness: 0.12, envMapIntensity: 1.0, flatShading: true, emissive: 0xffffff, emissiveIntensity: 1.15 }));
    const rockMats = { Rock: this.rockMat, GeodeInner: this.innerMat, GeodeCrystal: this.crystalMat };
    // where each rock's hollow faces, in the model's own axes (the small rocks have none)
    const MODELS = [['GeodeA', new THREE.Vector3(0.2, 0.25, 1).normalize()], ['GeodeB', new THREE.Vector3(1, 0.4, -0.3).normalize()], ['GeodeC', new THREE.Vector3(0, 1, 0)], ['RockA', null], ['RockB', null]];
    let seed = 20261213; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };   // the same field every time
    const spec = MODELS.map(() => []);
    // No rock may ever hang over the ice or come between a camera and it. They only bob up and down and turn on the
    // spot, so it is enough to place each one clear of the lane: its whole reach (rock and crystals) stays outside a
    // corridor wider than the sheet, and the corridor widens with height, where the cameras look down from.
    const REACH = [1.9, 1.9, 1.9, 1.7, 1.7], clear = (x, h, s, mi) => Math.sign(x) * Math.max(Math.abs(x), SIDE + 2.4 + REACH[mi] * s + Math.max(0, h + 0.5) * 0.7);
    // six big ones stand well off to the sides with their hollows turned to the lane
    const HERO = [[-11, -21, -1.2, 1.8, 0], [12, -14, 0.2, 2.0, 2], [-13.5, -6, 0.8, 2.3, 1], [11.5, 1, -1.0, 2.0, 0], [-15, 10, 2.5, 3.0, 2], [14, 14, 1.5, 2.8, 1]];
    HERO.forEach(([x0, y, h, sc_, mi], n) => {
      const x = clear(x0, h, sc_, mi), pos = P(x, y, h), to = P(x * 0.15, y - 7, h + 2.6).sub(pos).normalize();
      spec[mi].push({ pos, s: sc_, tint: [0, 1, 0, 2, 0, 1][n], base: new THREE.Quaternion().setFromUnitVectors(MODELS[mi][1], to), ax: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), sp: 0.12 + rnd() * 0.1, amp: 0.16, ph: rnd() * 6, bob: 0.25 });
    });
    // and a dozen smaller rocks tumble between and below them
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1, far = rnd(), mi = 3 + (i % 2), s = 0.3 + rnd() * 0.5 + far * 0.6;
      const h = far < 0.5 ? -3.6 + rnd() * 2.6 : -3 + rnd() * 7, x = clear(side * (6 + far * far * 12), h, s, mi), y = Y0 - 4 + (i + rnd()) * ((Y1 - Y0 + 18) / 12);
      spec[mi].push({ pos: P(x, y, h), s, tint: [0, 1, 0, 2, 0, 1, 2][i % 7], base: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * 6), ax: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), sp: (rnd() - 0.5) * 0.5, amp: 0, ph: rnd() * 6, bob: 0.4 });
    }
    this.rockSpec = spec;
    this.rocks = MODELS.map(([name], mi) => { const list = []; each(nodes[name], (m) => { const im = new THREE.InstancedMesh(m.geometry, rockMats[m.material.name] || this.rockMat, spec[mi].length); im.frustumCulled = false; im.glows = m.material.name !== 'Rock'; if (im.glows) for (let i = 0; i < spec[mi].length; i++) im.setColorAt(i, new THREE.Color(0x22d3ff)); sc.add(im); list.push(im); }); return { list, spec: spec[mi] }; });
    this.crystalCols = CRYSTAL_LOOK[0].map((h) => new THREE.Color(h));
    const planet = this.planet = new THREE.Group(); const ball = each(nodes.Planet, (m) => { m.material = new THREE.MeshStandardMaterial({ color: 0x24306a, roughness: 0.85, emissive: 0x22d3ff, emissiveIntensity: 0.05 }); this.planetMat = m.material; }); ball.position.set(0, 0, 0);
    const pr = each(nodes.PlanetRing, (m) => { m.material = new THREE.MeshBasicMaterial({ color: 0x9fc4ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }); this.ringMat = m.material; }); pr.position.set(0, 0, 0); pr.rotation.set(0.35, 0, 0.3);
    planet.add(ball, pr); planet.position.copy(P(-16, 44, 6)); planet.scale.setScalar(7); sc.add(planet);

    // ---------- the ice: a mirror with the paint under it ----------
    const len = Y1 - Y0, mid = (Y0 + Y1) / 2;
    const houseTex = texOf(houseCanvas(), aniso); houseTex.flipY = false; const artTex = texOf(iceArt(), aniso); artTex.flipY = false;
    IceShader.uniforms.tNormal.value = pebble(); IceShader.uniforms.tHouse.value = houseTex; IceShader.uniforms.tArt.value = artTex; IceShader.uniforms.tFrost.value = frost();
    const size = r.getDrawingBufferSize(new THREE.Vector2()), k = this.mobile ? 0.5 : 0.75;
    const ice = this.ice = new Reflector(new THREE.PlaneGeometry(SIDE * 2, len), { clipBias: 0.002, textureWidth: Math.max(256, Math.round(size.x * k)), textureHeight: Math.max(256, Math.round(size.y * k)), color: 0xffffff, shader: IceShader });
    ice.rotation.x = -Math.PI / 2; ice.position.copy(P(0, mid)); ice.renderOrder = 1; sc.add(ice); this.iceU = ice.material.uniforms; this.iceRender = ice.onBeforeRender;
    // a soft dark patch under every stone, where it meets the ice
    const blob = canvasOf(64, 64), bgx = blob.getContext('2d'), bgr = bgx.createRadialGradient(32, 32, 8, 32, 32, 32); bgr.addColorStop(0, 'rgba(0,0,0,.55)'); bgr.addColorStop(0.6, 'rgba(0,0,0,.3)'); bgr.addColorStop(1, 'rgba(0,0,0,0)'); bgx.fillStyle = bgr; bgx.fillRect(0, 0, 64, 64);
    this.contact = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.46, 0.46).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blob), transparent: true, depthWrite: false }), 40); this.contact.count = 0; this.contact.frustumCulled = false; this.contact.renderOrder = 2; sc.add(this.contact);

    // ---------- lights ----------
    sc.add(new THREE.HemisphereLight(0xbfd4ff, 0x10131f, 0.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.copy(P(-5, -8, 14)); sc.add(key);
    this.zoneLights = [-22, -13, -4, 2].map((y, i) => { const l = new THREE.PointLight(0x22d3ff, 12, 16, 1.6); l.position.copy(P(i % 2 ? 3 : -3, y, 2.2)); sc.add(l); return l; });
    this.pulse = new THREE.PointLight(0xffffff, 0, 6); sc.add(this.pulse);

    // ---------- stones: one instanced mesh a team, colours baked in ----------
    const stoneGeo = (team) => { const parts = []; each(nodes.Stone, (m) => { const g = m.geometry.clone(), n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color({ Granite: '#4a4d57', GraniteBand: '#8c8f97', Handle: TEAM_COL[team], Bolt: '#d7dbe0' }[m.material.name] || '#888').convertSRGBToLinear(); for (let q = 0; q < n; q++) { col[q * 3] = c.r; col[q * 3 + 1] = c.g; col[q * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); parts.push(g); }); return mergeGeometries(parts, false); };
    this.stoneSets = []; this.ghostGeo = [];
    for (const team of [0, 1]) {
      const geo = stoneGeo(team), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.15, envMapIntensity: 1.25 });
      const im = new THREE.InstancedMesh(geo, mat, 20); im.count = 0; im.frustumCulled = false; sc.add(im); this.stoneSets.push(im); this.ghostGeo.push(geo);
    }
    this.ghostMesh = new THREE.Mesh(this.ghostGeo[0], new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.4, roughness: 0.2, emissive: 0x8f7cff, emissiveIntensity: 0.6 })); this.ghostMesh.visible = false; sc.add(this.ghostMesh);
    // ---------- the two energy brushes that sweep ahead of a running stone ----------
    this.brushes = [0, 1].map((i) => { const o = nodes.Brush.clone(true); each(o, (m) => { m.material = m.material.clone(); m.material.envMapIntensity = 1; if (m.material.name === 'Neon') { m.material.emissiveIntensity = 3; } }); o.visible = false; sc.add(o); return { o, pos: P(0, START), k: 0, glow: [] }; });
    for (const b of this.brushes) each(b.o, (m) => { if (m.material.name === 'Neon') b.glow.push(m.material); });
    // a streak of light behind a stone still on the launcher
    this.streak = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); this.streak.renderOrder = 4; sc.add(this.streak);

    // ---------- aim: the dotted line a stone would take, the ring where it would stop, the mark where it would hit, and the pointer ----------
    const dotGeo = new THREE.CircleGeometry(0.035, 12).rotateX(-Math.PI / 2);
    this.dots = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), 160); this.dots.count = 0; this.dots.frustumCulled = false; this.dots.renderOrder = 5; sc.add(this.dots);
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
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.5, 1.0); comp.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader); comp.addPass(this.final); comp.addPass(new OutputPass());
    this.setQuality(/[?&]low/.test(location.search) ? 0 : 3); this.resize(); this.setZone(0);
  }
  // 3 = everything, 2 = lighter, 1 = no mirror in the ice, 0 = no post effects either
  setQuality(q) {
    this.quality = q; const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q >= 3 ? (this.mobile ? 1.5 : 2) : q === 2 ? 1.25 : 1));
    const mirror = q >= 2; this.ice.onBeforeRender = mirror ? this.iceRender : () => {}; this.iceU.uReflect.value = mirror ? 1 : 0;
    if (this.w) this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; if (!w || !h) return;
    this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.composer.setSize(w, h); this.camera.aspect = w / h; this.tall = h > w * 1.05;
    const k = this.tall ? 0.14 : 0.06; this.camera.setViewOffset(w, h * (1 + k), 0, h * k, w, h);
    // the mirror image is drawn at most of the screen's own sharpness
    const pr = this.renderer.getPixelRatio(), mk = this.quality >= 3 ? 0.8 : 0.6; this.ice.getRenderTarget().setSize(Math.max(256, Math.round(w * pr * mk)), Math.max(256, Math.round(h * pr * mk)));
  }
  load(match) { this.match = match; this.gone.length = 0; this.plan = null; this.celebrate = 0; this.setZone(Math.max(0, (match.end || 1) - 1) % ZONE_LOOK.length); }
  /* A new end, a new part of the galaxy: its colours, and the accent of everything that glows on the lane. */
  setZone(z) {
    if (this.zone === z) return; this.zone = z;
    const look = ZONE_LOOK[z], u = this.skyUniforms, accent = this.accent = new THREE.Color(look.accent);
    for (const k of ['c0', 'c1', 'c2', 'nebA', 'nebB']) u[k].value.set(...look[k]); u.seed.value = look.seed;
    this.cardA.material.color.copy(accent).multiplyScalar(2.6); this.cardB.material.color.copy(accent).multiplyScalar(1.8);
    this.cards.visible = false; this.bgCam.update(this.renderer, this.skyScene); this.cards.visible = true; this.envCam.update(this.renderer, this.skyScene);
    if (this.envMap) this.envMap.dispose(); this.envMap = this.pmrem.fromCubemap(this.envTarget.texture).texture; this.scene.environment = this.envMap;
    for (const m of this.neon) if (m.name === 'Neon') { m.color.copy(accent); m.emissive.copy(accent); }
    for (const l of this.zoneLights) l.color.copy(accent);
    this.iceU.uAccent.value.copy(accent); this.crystalCols = CRYSTAL_LOOK[z].map((h) => new THREE.Color(h));
    this.planetMat.color.copy(accent).multiplyScalar(0.2); this.planetMat.emissive.copy(accent); this.ringMat.color.copy(accent).lerp(new THREE.Color(0xffffff), 0.5);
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
    else if (e.type === 'shot') { const s = find(e.id); if (s && s.in && e.points > 0) { this.halo(s.x, s.y, TEAM_HEX[s.team]); this.popups.push({ x: s.x, y: s.y, text: `+${e.points}`, kind: e.team ? 'cy' : 'ye' }); } }
    else if (e.type === 'end') {
      this.celebrate = e.team >= 0 ? 4.4 : 0; this.celebTeam = e.team;
      for (const id of e.list) { const s = find(id); if (s) { this.halo(s.x, s.y, TEAM_HEX[s.team], 1.6); this.burst(P(s.x, s.y, 0.2), TEAM_HEX[s.team], 40, 1.6, 2.6); } }
      if (e.team >= 0 && this.fx) this.flash = 0.35;
    } else if (e.type === 'newend') { this.setZone((e.end - 1) % ZONE_LOOK.length); this.wave(0, START - 0.55, 0xffffff, 1.2); }
    else if (e.type === 'throw') { this.plan = null; this.wave(0, START - 0.55, e.power ? POWER_HEX[e.power] : TEAM_HEX[e.team], 1.0); if (e.power === 'thunder') this.flash = 0.5; }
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
    const c = m.cur, travel = m.phase === 'travel' && c, human = m.humans[m.turn], M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3();
    // stones, and stones that have just left the lane
    const n = [0, 0]; let ghost = null, cn = 0;
    const put = (team, x, y, a, sc = 1, lift = 0) => { const i = n[team]++; if (i >= 20) return; q.setFromAxisAngle(up, a); M4.compose(p3.copy(P(x, y, lift)), q, one.set(sc, sc, sc)); this.stoneSets[team].setMatrixAt(i, M4); if (lift < 0.05 && cn < 40) { M4.makeScale(sc, 1, sc); M4.setPosition(x, 0.003, -y); this.contact.setMatrixAt(cn++, M4); } };
    for (const s of m.stones) { if (!s.in) continue; if (s === c && travel && s.power === 'ghost') { ghost = s; continue; } put(s.team, s.x, s.y, s.a); }
    for (let i = this.gone.length - 1; i >= 0; i--) { const g = this.gone[i]; g.t += dt; const k = g.t / 0.9; if (k >= 1) { this.gone.splice(i, 1); continue; } if (g.slide) { g.x += g.vx * dt; g.y += g.vy * dt; g.fall = (g.fall || 0) + dt * dt * 30 * (Math.abs(g.x) > SIDE + 0.2 || g.y > BACK + 1.9 ? 1 : 0.15); put(g.team, g.x, g.y, g.a + k * 2, 1 - k * 0.6, 0.06 - g.fall * 4); } else put(g.team, g.x, g.y, g.a + k * 3, 1 - k, 0.06 + k * 0.9); }
    for (const team of [0, 1]) { this.stoneSets[team].count = n[team]; this.stoneSets[team].instanceMatrix.needsUpdate = true; }
    this.contact.count = cn; this.contact.instanceMatrix.needsUpdate = true;
    this.ghostMesh.visible = !!ghost; if (ghost) { this.ghostMesh.geometry = this.ghostGeo[ghost.team]; this.ghostMesh.position.copy(P(ghost.x, ghost.y)); this.ghostMesh.rotation.y = ghost.a; this.ghostMesh.material.opacity = 0.32 + Math.sin(t * 9) * 0.1; }
    // the stone on its way: the light on the ice that follows it, its trail, its power
    const moving = travel && c.in && (c.vx !== 0 || c.vy !== 0), speed = moving ? Math.hypot(c.vx, c.vy) : 0, sp = this.iceU.uSpot.value;
    sp.w += ((moving ? 1 : 0) - sp.w) * Math.min(1, dt * 4); if (moving) { sp.x = c.x; sp.y = c.y; }
    if (moving && !c.held && Math.random() < speed * 0.14) { const k = this.pNext = (this.pNext + 1) % this.pN, pc = new THREE.Color(c.power ? POWER_HEX[c.power] : TEAM_HEX[c.team]); this.pPos[k * 3] = c.x + (Math.random() - 0.5) * 0.2; this.pPos[k * 3 + 1] = 0.04; this.pPos[k * 3 + 2] = -c.y + (Math.random() - 0.5) * 0.2; this.pVel[k * 3] = 0; this.pVel[k * 3 + 1] = 0.25; this.pVel[k * 3 + 2] = 0; this.pCol[k * 3] = pc.r * 0.7; this.pCol[k * 3 + 1] = pc.g * 0.7; this.pCol[k * 3 + 2] = pc.b * 0.7; this.pLife[k] = 0.8; this.pG[k] = 0; }
    // on the launcher: a streak of light pushes the stone out
    const held = moving && c.held; this.streak.material.opacity += ((held ? 0.75 : 0) - this.streak.material.opacity) * Math.min(1, dt * 10);
    if (held) { const lenS = Math.min(2.2, c.y - (START - 0.55)), ang = Math.atan2(c.vx, c.vy); this.streak.scale.set(1, 1, Math.max(0.01, lenS)); this.streak.position.copy(P(c.x - Math.sin(ang) * lenS / 2, c.y - Math.cos(ang) * lenS / 2, 0.012)); this.streak.rotation.y = ang; this.streak.material.color.set(c.power ? POWER_HEX[c.power] : TEAM_HEX[c.team]); }
    const pow = moving && c.power ? c.power : '';
    this.aura.material.opacity = lerp(this.aura.material.opacity, pow ? 0.28 + Math.sin(t * 14) * 0.08 : 0, Math.min(1, dt * 8)); if (pow) { this.aura.position.copy(P(c.x, c.y, 0.09)); this.aura.material.color.set(POWER_HEX[pow]); }
    this.pulse.intensity = pow ? 3 + Math.sin(t * 20) * 1 : 0; if (pow) { this.pulse.position.copy(P(c.x, c.y, 0.5)); this.pulse.color.set(POWER_HEX[pow]); }
    if (pow === 'thunder' && Math.random() < dt * 9) this.zap(c.x, c.y);
    if (pow === 'magnet' && Math.random() < dt * 3) this.wave(0, TEE, 0x5dff9a, 1.9);
    // lightning: forks from the thunder stone to the ice round it
    this.boltT = Math.max(0, this.boltT - dt); this.bolts.material.opacity = this.fx ? Math.min(1, this.boltT * 5) : 0;
    if (this.boltT > 0 && this.boltAt) { const [bx, by] = pow === 'thunder' ? [c.x, c.y] : this.boltAt, bp = this.boltPos; let o = 0; for (let b = 0; b < 6; b++) { const a = Math.random() * 6.28, len = 0.5 + Math.random() * 1.1; let px = bx, py = 0.12, pz = -by; for (let sgi = 0; sgi < 14; sgi++) { const f = (sgi + 1) / 14, nx = bx + Math.cos(a) * len * f + (Math.random() - 0.5) * 0.14, nz = -by + Math.sin(a) * len * f + (Math.random() - 0.5) * 0.14, ny = 0.12 * (1 - f) + 0.01 + Math.random() * 0.05; bp[o++] = px; bp[o++] = py; bp[o++] = pz; bp[o++] = nx; bp[o++] = ny; bp[o++] = nz; px = nx; py = ny; pz = nz; } } this.bolts.geometry.attributes.position.needsUpdate = true; }

    // the brushes: they fly just ahead of a running stone and scrub the ice when it is swept
    const brushing = moving && !c.held && c.y < TEE + 0.2, sw = brushing && m.sweeping;
    this.brushes.forEach((b, i) => {
      b.k += ((brushing ? 1 : 0) - b.k) * Math.min(1, dt * 7); b.o.visible = b.k > 0.02;
      if (brushing) {
        const ux = c.vx / speed, uy = c.vy / speed, reach = i ? 0.74 : 0.44, osc = sw ? Math.sin(t * 34 + i * 2.4) * 0.17 : (i ? 0.12 : -0.12), to = P(c.x + ux * reach - uy * osc, c.y + uy * reach + ux * osc, sw ? 0.0 : 0.16 + Math.sin(t * 3 + i) * 0.02);
        b.pos.lerp(to, Math.min(1, dt * (sw ? 30 : 12))); b.o.rotation.y = Math.atan2(ux, -uy) + Math.PI / 2 + (sw ? 0 : (i ? 0.25 : -0.25));
        if (sw && Math.random() < 0.85) this.spray(b.pos, P(ux, uy));
        const col = TEAM_HEX[c.team]; for (const g of b.glow) { g.color.set(col); g.emissive.set(col); g.emissiveIntensity = sw ? 3 + Math.sin(t * 40) * 1 : 1.4; }
      } else if (c && travel) b.pos.y += dt * 0.8;
      b.o.position.copy(b.pos); b.o.scale.setScalar(Math.max(0.001, b.k));
    });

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

    // an end is scored: the lane glows in the scoring rink's colour and confetti falls over the house
    this.celebrate = Math.max(0, (this.celebrate || 0) - dt); const party = this.celebrate > 0 && this.fx, pu = this.iceU.uParty.value;
    if (party && Math.random() < dt * 30) this.burst(P((Math.random() - 0.5) * 4, TEE + (Math.random() - 0.5) * 4, 3 + Math.random() * 2), Math.random() < 0.6 ? TEAM_HEX[this.celebTeam] : 0xffffff, 6, 1, 1.4);
    if (party) { const tc = new THREE.Color(TEAM_HEX[this.celebTeam]); pu.set(tc.r, tc.g, tc.b, 0.7 + Math.sin(t * 12) * 0.3); } else pu.w = Math.max(0, pu.w - dt * 2);
    for (const mt of this.neon) mt.emissiveIntensity = 1.5 + Math.sin(t * 1.6 + (mt.name === 'Neon' ? 0 : 2)) * 0.2 + (party ? 0.7 + Math.sin(t * 14) * 0.6 : moving ? Math.sin(t * 7) * 0.2 : 0);
    for (const l of this.zoneLights) l.intensity = 10 + Math.sin(t * 1.3 + l.position.z) * 2 + (party ? 8 : 0);
    // the galaxy drifts: the big rocks sway with their crystals turned to the lane, the small ones tumble, the planet rolls, the stars wheel slowly
    const q2 = this.q2 || (this.q2 = new THREE.Quaternion()); const tmpC = this.tmpC || (this.tmpC = new THREE.Color());
    for (const r of this.rocks) {
      r.spec.forEach((s, i) => {
        q2.setFromAxisAngle(s.ax, s.amp ? Math.sin(t * s.sp + s.ph) * s.amp : t * s.sp + s.ph); q.copy(q2).multiply(s.base);
        M4.compose(p3.copy(s.pos).setY(s.pos.y + Math.sin(t * 0.3 + s.ph) * s.bob), q, one.set(s.s, s.s, s.s)); for (const im of r.list) im.setMatrixAt(i, M4);
      });
      for (const im of r.list) { im.instanceMatrix.needsUpdate = true; if (im.glows) { r.spec.forEach((s, i) => im.setColorAt(i, tmpC.copy(this.crystalCols[s.tint]).multiplyScalar(0.82 + 0.3 * Math.sin(t * (0.7 + s.ph * 0.12) + s.ph * 3) + (party ? 0.5 + 0.4 * Math.sin(t * 12 + s.ph) : 0)))); im.instanceColor.needsUpdate = true; } }
    }
    this.planet.rotation.y = t * 0.02; this.stars.rotation.y = t * 0.004;
    // particles
    for (let i = 0; i < this.pN; i++) { if (this.pLife[i] <= 0) continue; this.pLife[i] -= dt; this.pVel[i * 3 + 1] -= this.pG[i] * dt; for (let a = 0; a < 3; a++) this.pPos[i * 3 + a] += this.pVel[i * 3 + a] * dt; if (this.pPos[i * 3 + 1] < 0.01 && this.pG[i] > 0 && Math.abs(this.pPos[i * 3]) < SIDE) { this.pPos[i * 3 + 1] = 0.01; this.pVel[i * 3 + 1] *= -0.3; } if (this.pLife[i] <= 0) this.pPos[i * 3 + 1] = -50; else { const f = 1 - dt * 1.5; this.pCol[i * 3] *= f; this.pCol[i * 3 + 1] *= f; this.pCol[i * 3 + 2] *= f; } }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;

    // camera
    const tall = this.tall, fit = (half) => 2 * Math.atan(Math.tan(half * Math.PI / 180) / this.camera.aspect) * 180 / Math.PI;
    const house = tall ? { pos: P(0, -7.4, 9.4), tgt: P(0, -1.9), fov: clamp(fit(16.5), 30, 78) } : { pos: P(0, -8.6, 5.0), tgt: P(0, -1.2), fov: clamp(fit(27), 26, 60) };
    let cam = house, rate = 2.6;
    if (state === 'menu' || state === 'over' || state === 'loading') { const a = Math.sin(t * 0.09) * 1.15; cam = { pos: P(Math.sin(a) * 4.6, -1.0 - Math.cos(a) * 8.2, 2.5 + Math.sin(t * 0.13) * 0.5), tgt: P(0, -0.9, 0.2), fov: tall ? 66 : 46 }; rate = 1.2; }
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
