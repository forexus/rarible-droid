// The stage: renderer, sky, sun shadows, reflections, film look, and how much of it a device can carry.
import * as THREE from 'three';
import { U, GLSL, AIR, FILM, SKIES, WEATHER, pick } from './gl.js';
import { Land } from './land.js';
import { W, L, X0, Z0 } from './course.js';

export const TIERS = {
  low:    { dpr: 1, px: 700e3, msaa: 0, blades: 0, bladeRange: 8, shA: 1024, shB: 512, lodScale: 0.6, mirror: 0, farTrees: 500, half: true, bloom: 2, det: 512 },
  medium: { dpr: 1.6, px: 1.25e6, msaa: 2, blades: 260, bladeRange: 10, shA: 1536, shB: 768, lodScale: 0.8, mirror: 0.3, farTrees: 1000, half: true, bloom: 3, det: 512 },
  high:   { dpr: 2, px: 2.3e6, msaa: 4, blades: 620, bladeRange: 16, shA: 2560, shB: 1024, lodScale: 1.15, mirror: 0.5, farTrees: 2200, half: false, bloom: 4, det: 1024 },
  ultra:  { dpr: 2, px: 4.4e6, msaa: 4, blades: 1100, bladeRange: 21, shA: 4096, shB: 2048, lodScale: 1.6, mirror: 0.6, farTrees: 3200, half: false, bloom: 4, det: 1024 },
};
export function guessTier(gl) {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'), name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '', touch = matchMedia('(pointer: coarse)').matches, mem = navigator.deviceMemory || 4;
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low'; if (touch) return mem <= 3 || /Adreno \(TM\) [345]|Mali-[GT][3-6]\d\b|PowerVR/i.test(name) ? 'low' : 'medium';
  if (/RTX|Radeon RX|Radeon Pro|Apple M[1-9]|Arc\b/i.test(name)) return 'ultra'; if (/Intel|UHD|Iris/i.test(name)) return 'medium'; return 'high';
}
const FS = 'out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 1., 1.); }';
const quad = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); return g; };
const shader = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });

// ---- loading ----
const cacheImg = new Map();
export async function image(url) { if (!cacheImg.has(url)) cacheImg.set(url, (async () => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); })()); return cacheImg.get(url); }
async function bitmap(url, scale = 1) { const b = await image(url), o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }; let m; try { m = await createImageBitmap(b, o); } catch { m = await createImageBitmap(b); } if (scale < 1) { try { const s = await createImageBitmap(m, { ...o, resizeWidth: Math.round(m.width * scale), resizeHeight: Math.round(m.height * scale), resizeQuality: 'high' }); m.close(); m = s; } catch { /* full size it is */ } } return m; }
function texture(img, o = {}) { const t = new THREE.Texture(img); t.flipY = false; t.premultiplyAlpha = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; Object.assign(t, o); t.needsUpdate = true; return t; }
async function layers(urls, size, aniso) { const d = new Uint8Array(size * size * 4 * urls.length), c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d', { willReadFrequently: true }); const im = await Promise.all(urls.map((u) => bitmap(u))); im.forEach((m, i) => { x.drawImage(m, 0, 0, size, size); d.set(x.getImageData(0, 0, size, size).data, i * size * size * 4); m.close(); }); const t = new THREE.DataArrayTexture(d, size, size, urls.length); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true; return t; }

export class Stage {
  constructor(canvas, tierName) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }); r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.info.autoReset = false;
    this.tierName = tierName || guessTier(r.getContext()); this.tier = { ...TIERS[this.tierName] }; this.scale = 1; this.maxA = Math.min(this.tierName === 'ultra' ? 12 : 6, r.capabilities.getMaxAnisotropy());
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(50, 1, 0.08, 9000); this.cam.layers.enable(0); this.fx = { bloom: 0.5, vig: 1, rays: 1, sat: 1.06, flash: 0, fade: 0, blur: 0, lens: 1 }; this.frame = 0;
    const g = quad(); this.fs = new THREE.Mesh(g, null); this.fs.frustumCulled = false; this.fsScene = new THREE.Scene(); this.fsScene.add(this.fs); this.fsCam = new THREE.Camera();
    // the sky, drawn behind everything
    this.skyMat = shader(/* glsl */`in vec2 vUv; out vec4 oC; ${GLSL.air} uniform mat4 uInv; uniform float uDisc; void main(){ vec4 q = uInv * vec4(vUv * 2. - 1., 1., 1.); vec3 d = normalize(q.xyz / q.w - uCam); vec3 c = d.y > 0. ? skyAt(d, 0.) : hazeCol(d); vec3 s = skyAt(normalize(vec3(uSunDir.x, uSunDir.y, uSunDir.z)), 2.); float m = dot(d, uSunDir); float disc = smoothstep(.99994, .99998, m) + pow(max(m, 0.), 3000.) * .10 + pow(max(m, 0.), 300.) * .012; c += uSunCol * disc * uDisc; oC = vec4(c, 1.); }`, { ...pick(...AIR), uInv: { value: new THREE.Matrix4() }, uDisc: { value: 1 } }, { depthTest: true, depthFunc: THREE.LessEqualDepth });
    this.sky = new THREE.Mesh(g, this.skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = 4; this.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.scene.add(this.sun, this.sun.target); this.focus = new THREE.Vector3(); this.focusR = 4;
    this.depthMat = new THREE.MeshDepthMaterial(); this.depthMat.side = THREE.DoubleSide;
    this.groundDepth = null; this.targets();
    this.downMat = shader(/* glsl */`in vec2 vUv; out vec4 oC; uniform sampler2D t; uniform vec2 px; uniform float thr, expo; void main(){ vec3 c = vec3(0.); float w = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 s = min(texture(t, vUv + vec2(x, y) * px * 1.15).rgb * expo, vec3(18.)); float l = max(max(s.r, s.g), s.b); s *= thr > 0. ? smoothstep(thr, thr * 2.4, l) : 1.; float k = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.) / (1. + (thr > 0. ? l * .25 : 0.)); c += s * k; w += k; } oC = vec4(c / w, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, thr: { value: 0 }, expo: { value: 1 } });
    this.upMat = shader(/* glsl */`in vec2 vUv; out vec4 oC; uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(t, vUv + vec2(x, y) * px).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); oC = vec4(c / 16. * k, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.outMat = shader(/* glsl */`in vec2 vUv; out vec4 oC; uniform sampler2D t, tB; uniform float expo, bloom, vig, sat, fade, rays, flash, blurA, time, asp; uniform vec2 sun; ${FILM}
      void main(){ vec2 u = vUv; vec3 c = texture(t, u).rgb * expo; if (blurA > .001) { vec3 b = vec3(0.); float w = 0.; for (int i = 0; i < 12; i++) { float a = float(i) * 2.399, r = sqrt(float(i) + .5) * .29; vec2 o = vec2(cos(a), sin(a) * asp) * r * .010; b += min(texture(t, u + o).rgb * expo, vec3(6.)); w += 1.; } float k = blurA * smoothstep(.18, .62, length((u - vec2(.5, .46)) * vec2(asp < 1. ? 1.2 : .8, 1.15))); c = mix(c, b / w, k); }
        vec3 bl = texture(tB, u).rgb; c += bl * bloom;
        if (rays > .001) { vec2 d = (sun - u) / 22.; vec2 q = u; vec3 g = vec3(0.); float w = 1.; float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); q += d * j; for (int i = 0; i < 22; i++) { q += d; vec3 s = texture(tB, clamp(q, .001, .999)).rgb; g += s * w; w *= .93; } c += min(g / 22. * rays, vec3(.16)); }
        c *= mix(1., 1. - dot(vUv - .5, vUv - .5) * .75, vig); c = film(c); float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, sat); c = pow(c, vec3(1. / 2.2)); c += flash * .5; c *= 1. - fade; c += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; oC = vec4(c, 1.); }`,
      { t: { value: null }, tB: { value: null }, expo: { value: 1 }, bloom: { value: 0 }, vig: { value: 1 }, sat: { value: 1 }, fade: { value: 0 }, rays: { value: 0 }, flash: { value: 0 }, blurA: { value: 0 }, time: { value: 0 }, asp: { value: 1 }, sun: { value: new THREE.Vector2() } });
    this.mirCam = new THREE.PerspectiveCamera(); this.mirCam.layers.set(1); this.resize();
  }
  targets() {
    const mk = (w, h) => { const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); const d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; t.depthTexture = d; return t; };
    this.mkShadow = mk; this.dummy = mk(1, 1); this.r.setRenderTarget(this.dummy); this.r.clear(true, true, false); this.r.setRenderTarget(null); U.tShA.value = U.tShB.value = this.dummy.depthTexture; this.shB = mk(this.tier.shB, this.tier.shB); U.uShBtx.value = 1 / this.tier.shB; this.camB = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 60); this.camB.layers.set(2);
  }
  resize(w = innerWidth, h = innerHeight) {
    const T = this.tier; let d = Math.min(T.dpr, devicePixelRatio || 1); d = Math.min(d, Math.sqrt(T.px / (w * h))) * this.scale; this.w = Math.max(2, Math.round(w * d)); this.h = Math.max(2, Math.round(h * d)); this.r.setPixelRatio(1); this.r.setSize(this.w, this.h, false);
    this.main?.dispose(); this.main = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples: T.msaa, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    for (const b of this.bloom || []) b.dispose(); this.bloom = []; let bw = this.w >> 2, bh = this.h >> 2; for (let i = 0; i < T.bloom; i++) { this.bloom.push(new THREE.WebGLRenderTarget(Math.max(2, bw), Math.max(2, bh), { type: THREE.HalfFloatType, depthBuffer: false })); bw >>= 1; bh >>= 1; }
    this.mir?.dispose(); this.mir = T.mirror ? new THREE.WebGLRenderTarget(Math.max(2, this.w * T.mirror | 0), Math.max(2, this.h * T.mirror | 0), { type: THREE.HalfFloatType, samples: T.msaa ? 2 : 0 }) : null;
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  async load(base, progress) {
    this.base = base; const T = this.tier, wr = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }; let n = 0; const tick = (p) => p.then((v) => { progress?.(++n / 5); return v; });
    const L5 = ['turf-rough', 'turf-fairway', 'turf-straw', 'sand', 'rock']; const [det, detN, noise, wave] = await Promise.all([tick(layers(L5.map((q) => `${base}${q}.webp?v=${__V__}`), T.det, this.maxA)), tick(layers(L5.map((q) => `${base}${q}-n.webp?v=${__V__}`), T.det, Math.min(4, this.maxA))), tick(bitmap(`${base}noise.png?v=${__V__}`)), tick(bitmap(`${base}water-n.webp?v=${__V__}`))]);
    this.tex = { det, detN, noise: texture(noise, { ...wr, anisotropy: 4 }), wave: texture(wave, { ...wr, anisotropy: this.maxA }) }; this.land = new Land(this.scene, this.tex, T); this.atlas = {}; this.skies = {}; progress?.(1);
    this.groundDepth = this.land.groundMat.clone(); this.groundDepth.fragmentShader = 'out vec4 oC; void main(){ oC = vec4(1.); }'; this.groundDepth.vertexShader = this.groundDepth.vertexShader.replace('out vec3 vP;', 'out vec3 vP; uniform float uDrop;').replace('vP = vec3(F0.x', 'h -= uDrop; vP = vec3(F0.x').replace('min(position.y, 0.)', '0.'); this.groundDepth.uniforms = { ...this.land.groundMat.uniforms, uDrop: this.drop = { value: 0.3 } }; this.farDepth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  }
  async weather(name) {
    this.wx = name; const w = WEATHER[name], s = SKIES[name]; if (!this.skies[name]) this.skies[name] = texture(await bitmap(`${this.base}sky-${name}.webp?v=${__V__}`, this.tierName === 'low' ? 0.5 : 1), { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
    U.tSky.value = this.skies[name]; U.uSkyK.value = s.K; U.uFog.value = w.fog; U.uWet.value = w.wet; const E = w.sun.map((v) => v / Math.PI); U.uSunCol.value.setRGB(...E); U.uSkyUp.value.setRGB(...s.up.map((v) => v * w.fill)); const h = [0, 1, 2].map((k) => s.ring.reduce((a, r) => a + r[k], 0) / 16); U.uHor.value.setRGB(...h.map((v) => v * w.fill));
    const y = Math.sin(w.el * Math.PI / 180); U.uGround.value.setRGB(...[0.075, 0.12, 0.04].map((a, k) => a * (E[k] * y * 0.8 + s.up[k]))); this.expo = w.expo; this.sun.color.setRGB(...w.sun.map((v) => v / Math.max(...w.sun, 1))); this.sun.intensity = Math.max(...w.sun); this.skyMat.uniforms.uDisc.value = name === 'gold' ? 46 : name === 'day' ? 60 : 0; this.envDirty = true;
  }
  async trees(list) { await Promise.all(list.map(async (s) => { const k = `${s}-${this.wx}`; if (!this.atlas[k]) this.atlas[k] = texture(await bitmap(`${this.base}${k}.webp?v=${__V__}`, this.tier.half ? 0.5 : 1), { anisotropy: 2 }); })); return Object.fromEntries(list.map((s) => [s, this.atlas[`${s}-${this.wx}`]])); }
  async hole(hole) {
    this.holeData = hole; const w = WEATHER[this.wx], az = hole.def.sun * Math.PI / 180, el = w.el * Math.PI / 180; U.uSunAz.value = az; U.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); this.sun.position.copy(U.uSunDir.value).multiplyScalar(50); this.sun.target.position.set(0, 0, 0);
    const at = await this.trees([...new Set(hole.trees.map((t) => t.sp))]); this.land.upload(hole); this.land.surround(hole); this.land.water(hole); this.land.trees(hole, at, this.wx); this.castStatic(hole); this.env();
  }
  /** The long shadows of the whole hole are drawn once, from the sun. */
  castStatic(hole) {
    const on = U.uSunCol.value.r > 0.001; U.uShAon.value = on ? 1 : 0; if (!on) return; const D = U.uSunDir.value, r = this.r, c = this.camA ??= new THREE.OrthographicCamera(); const up = new THREE.Vector3(0, 0, -1); c.up.copy(up); c.position.set(0, 0, 0).addScaledVector(D, 10); c.lookAt(0, 0, 0); c.updateMatrixWorld(); const inv = c.matrixWorld.clone().invert(), a = new THREE.Vector3(1e9, 1e9, 1e9), b = a.clone().negate(), v = new THREE.Vector3();
    const x0 = X0 - 10, x1 = X0 + W + 10, z0 = Math.max(Z0 - 10, hole.gz - 90), z1 = Z0 + L + 5; for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [-2, 52]) { v.set(x, y, z).applyMatrix4(inv); a.min(v); b.max(v); }
    Object.assign(c, { left: a.x, right: b.x, bottom: a.y, top: b.y, near: -b.z - 260, far: -a.z + 20 }); c.updateProjectionMatrix(); const S = this.tier.shA, w = b.x - a.x, h = b.y - a.y, tw = Math.min(S, Math.round(S * Math.min(1, w / h))), th = Math.min(S, Math.round(S * Math.min(1, h / w))); this.shA?.dispose(); this.shA?.depthTexture.dispose(); this.shA = this.mkShadow(tw, th); U.uShAtx.value.set(1 / tw, 1 / th); this.shAres = Math.max(w / tw, h / th); this.drop.value = 0.12 + this.shAres * (this.wx === 'gold' ? 1.1 : 2.6);
    // all the ground at a middling detail, all the trees facing the sun
    const land = this.land, hide = []; this.scene.traverse((o) => { if (o.isMesh && o.visible) { hide.push(o); o.visible = false; } }); land.lods[1].visible = true; const at = land.lods[1].geometry.getAttribute('aOrg'); let n = 0; for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) at.setXY(n++, i * 80, j * 80); at.clearUpdateRanges(); at.needsUpdate = true; land.lods[1].geometry.instanceCount = n; const gm = land.groundMat; land.lods[1].material = this.groundDepth; const T = []; for (const s in land.treeMesh) { const m = land.treeMesh[s]; if (hide.includes(m)) { m.visible = true; T.push([m, m.material]); m.material = m.userData.shadow; } }
    c.layers.enableAll(); U.uShAon.value = 0; U.uShBon.value = 0; U.tShA.value = this.dummy.depthTexture; r.setRenderTarget(this.shA); r.clear(true, true, false); const pg = r.getContext(); pg.enable(pg.POLYGON_OFFSET_FILL); r.render(this.scene, c);
    for (const [m, k] of T) m.material = k; land.lods[1].material = gm; for (const o of hide) o.visible = true; U.uShAon.value = 1; U.tShA.value = this.shA.depthTexture; const bias = Math.max(0.10, this.shAres * 0.9) / (c.far - c.near) ; U.uShA.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5 - bias, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse); r.setRenderTarget(null);
  }
  /** Light from all around for the golfer and the props: a small picture of this sky over this grass. */
  env() {
    const s = SKIES[this.wx], w = 128, h = 64, d = new Float32Array(w * h * 4), g = U.uGround.value, az0 = U.uSunAz.value; const sky = this.skyPix ??= {}; if (!sky[this.wx]) { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(this.skies[this.wx].image, 0, 0, 128, 64); sky[this.wx] = x.getImageData(0, 0, 128, 64).data; } const P = sky[this.wx];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = (j + 0.5) / h, u = (i + 0.5) / w, el = (v - 0.5) * Math.PI, th = (u - 0.5) * 2 * Math.PI, dx = Math.cos(th), dz = Math.sin(th), o = (j * w + i) * 4; if (el > 0) { const a = Math.atan2(dx, -dz) - az0, uu = ((a / (2 * Math.PI) + 0.5) % 1 + 1) % 1, vv = 1 - Math.pow(el / (Math.PI / 2), 0.6667), q = (Math.min(63, vv * 64 | 0) * 128 + (uu * 128 | 0)) * 4; for (let k = 0; k < 3; k++) d[o + k] = Math.pow(P[q + k] / 255, 2.2) * s.K; } else { d[o] = g.r; d[o + 1] = g.g; d[o + 2] = g.b; } d[o + 3] = 1; }
    const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; this.pm ??= new THREE.PMREMGenerator(this.r); const e = this.pm.fromEquirectangular(t); this.envRT?.dispose(); this.envRT = e; this.scene.environment = e.texture; t.dispose();
  }
  shadowB() {
    const on = U.uSunCol.value.r > 0.001 && this.focusR > 0; U.uShBon.value = on ? 1 : 0; if (!on) return; const c = this.camB, R = this.focusR, D = U.uSunDir.value; Object.assign(c, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 60 }); c.position.copy(this.focus).addScaledVector(D, 30); c.up.set(0, 1, 0); c.lookAt(this.focus); c.updateProjectionMatrix(); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
    const r = this.r, sc = this.scene; U.tShB.value = this.dummy.depthTexture; sc.overrideMaterial = this.depthMat; const env = sc.environment; sc.environment = null; U.uShBon.value = 0; r.setRenderTarget(this.shB); r.clear(true, true, false); r.render(sc, c); sc.overrideMaterial = null; sc.environment = env; U.uShBon.value = 1; U.tShB.value = this.shB.depthTexture; const bias = 0.0016 + R * 0.00022; U.uShB.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5 - bias, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  }
  mirror() {
    const land = this.land, lv = land.level, seen = this.mir && lv !== null && land.lakes.some((m) => m.visible) && this.cam.position.y > lv + 0.05; land.lakeMat.uniforms.uMir.value = seen ? 1 : 0; if (!seen) return;
    const c = this.cam, v = this.mirCam, p = c.position, d = c.getWorldDirection(new THREE.Vector3()), t = p.clone().add(d), u = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion); v.position.set(p.x, 2 * lv - p.y, p.z); t.y = 2 * lv - t.y; u.y = -u.y; v.up.copy(u).negate(); v.lookAt(t); v.updateMatrixWorld(); v.matrixWorldInverse.copy(v.matrixWorld).invert(); v.projectionMatrix.copy(c.projectionMatrix);
    land.lakeMat.uniforms.uMirM.value.multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse);
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(lv - 0.05)).applyMatrix4(v.matrixWorldInverse), cp = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), M = v.projectionMatrix.elements, q = new THREE.Vector4((Math.sign(cp.x) + M[8]) / M[0], (Math.sign(cp.y) + M[9]) / M[5], -1, (1 + M[10]) / M[14]); cp.multiplyScalar(2 / cp.dot(q)); M[2] = cp.x; M[6] = cp.y; M[10] = cp.z + 1; M[14] = cp.w; v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const r = this.r; r.setRenderTarget(this.mir); r.setClearColor(0, 0); r.clear(true, true, false); r.render(this.scene, v); land.lakeMat.uniforms.tMir.value = this.mir.texture;
  }
  pass(m, target, clear = true) { this.fs.material = m; this.r.setRenderTarget(target); if (clear && target) { this.r.setClearColor(0, 1); this.r.clear(true, false, false); } this.r.render(this.fsScene, this.fsCam); }
  render(dt) {
    const r = this.r, c = this.cam, T = this.tier; r.info.reset(); this.frame++; U.uTime.value += dt; c.updateMatrixWorld(); U.uCam.value.setFromMatrixPosition(c.matrixWorld);
    this.land.update(c, this.holeData); this.shadowB(); this.mirror();
    this.skyMat.uniforms.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse); r.setRenderTarget(this.main); r.setClearColor(0, 1); r.clear(true, true, false); r.render(this.scene, c);
    const B = this.bloom, D = this.downMat.uniforms, Up = this.upMat.uniforms; let src = this.main; B.forEach((b, i) => { D.t.value = src.texture; D.px.value.set(1 / src.width, 1 / src.height).multiplyScalar(i ? 1 : 1.6); D.thr.value = i ? 0 : 1.7; D.expo.value = i ? 1 : this.expo; this.pass(this.downMat, b); src = b; });
    for (let i = B.length - 1; i > 0; i--) { Up.t.value = B[i].texture; Up.px.value.set(1 / B[i].width, 1 / B[i].height); Up.k.value = 0.85; this.pass(this.upMat, B[i - 1], false); }
    const O = this.outMat.uniforms, f = this.fx, s = U.uSunDir.value.clone().multiplyScalar(4000).add(c.position).project(c), look = U.uSunDir.value.dot(c.getWorldDirection(new THREE.Vector3())); O.t.value = this.main.texture; O.tB.value = B[0].texture; O.expo.value = this.expo; O.bloom.value = f.bloom * (this.wx === 'gold' ? 0.26 : 0.42); O.vig.value = f.vig; O.sat.value = f.sat; O.fade.value = f.fade; O.flash.value = f.flash; O.blurA.value = f.blur; O.time.value = this.frame % 97; O.asp.value = this.w / this.h; O.sun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5); const inView = Math.max(0, Math.min(1, 1.6 - Math.max(Math.abs(s.x), Math.abs(s.y)) * 1.1)); O.rays.value = T.bloom > 2 && look > 0.2 && U.uSunCol.value.r > 0.01 ? f.rays * inView * (this.wx === 'gold' ? 0.16 : 0.10) : 0;
    this.pass(this.outMat, null, false);
  }
  /** Keeps the frame rate up by trimming resolution, never the game. */
  /** Keeps the frame rate up by drawing fewer pixels. Says true when even that is not enough. */
  pace(ms) { if (ms > 400) return false; this.avg = this.avg ? this.avg * 0.96 + ms * 0.04 : ms; if (this.frame % 45 || this.frame < 90) return false; const was = this.scale; this.late = this.scale <= 0.56 && this.avg > 27 ? (this.late || 0) + 1 : 0; if (this.avg > 24 && this.scale > 0.55) this.scale = Math.max(0.55, this.scale * 0.88); else if (this.avg < 14.5 && this.scale < 1) this.scale = Math.min(1, this.scale * 1.08); if (was !== this.scale) { const e = this.r.domElement; this.resize(e.clientWidth || innerWidth, e.clientHeight || innerHeight); } return this.late === 6; }
}
