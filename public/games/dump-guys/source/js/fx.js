import * as THREE from 'three';
import { G, RNG } from './util.js';
import { geo, kitMat, hasModel } from './assets.js';

// ---------- Procedural textures (deep-space panel style, after Solvable) ----------
const texCache = {};
const emisOf = new WeakMap();
export const DARK = '#0e1430';
export const NAVY = '#141c36';
export function canvasTex(key, w, h, draw, repeat = [1, 1]) {
  const k = key + repeat.join('x');
  if (texCache[k]) return texCache[k];
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = G.renderer ? Math.min(8, G.renderer.capabilities.getMaxAnisotropy()) : 4;
  texCache[k] = t;
  return t;
}
/** A colour texture plus a matching "lines only" texture that drives emission, so inlays glow softly. */
function pair(key, w, h, draw) {
  const base = canvasTex(key, w, h, (g, W, H) => draw(g, W, H, false));
  if (!emisOf.has(base)) emisOf.set(base, canvasTex(key + '#e', w, h, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); draw(g, W, H, true); }));
  return base;
}
export function emissiveOf(tex) { return emisOf.get(tex) || null; }
function glowLine(g, color, width, draw) {
  g.save();
  g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
  draw(); g.stroke();
  g.restore();
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const isDull = (c) => { const x = new THREE.Color(c); const l = x.r + x.g + x.b; return l < 0.35 || (x.r > 0.93 && x.g > 0.93 && x.b > 0.93); };
const accentOf = (...cs) => cs.find((c) => c && !isDull(c)) || '#38e8ff';
function navyFill(g, w, h, tint) {
  const grd = g.createLinearGradient(0, 0, w, h);
  grd.addColorStop(0, '#1a2446'); grd.addColorStop(1, '#0f1632');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  if (tint) { g.globalAlpha = 0.1; g.fillStyle = tint; g.fillRect(0, 0, w, h); g.globalAlpha = 1; }
}

// Floor panel: navy plate, thin inset frame and a "+" mark in the accent colour.
export function tileTex(base, line) {
  const col = accentOf(base, line);
  return pair(`tile${col}`, 256, 256, (g, w, h, em) => {
    if (!em) {
      navyFill(g, w, h, col);
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 6; g.strokeRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 2; g.strokeRect(5, 5, w - 10, h - 10);
    }
    g.globalAlpha = em ? 0.85 : 1;
    glowLine(g, col, 3, () => rr(g, 26, 26, w - 52, h - 52, 14));
    glowLine(g, col, 3.5, () => { g.beginPath(); g.moveTo(w / 2 - 18, h / 2); g.lineTo(w / 2 + 18, h / 2); g.moveTo(w / 2, h / 2 - 18); g.lineTo(w / 2, h / 2 + 18); });
    g.fillStyle = col;
    for (const [x, y] of [[26, 26], [w - 26, 26], [26, h - 26], [w - 26, h - 26]]) { g.beginPath(); g.arc(x, y, 4, 0, 6.3); g.fill(); }
    g.globalAlpha = 1;
  });
}
// Round tops. A cylinder cap maps the whole texture across the circle once, so the pattern is drawn
// to fit a circle: a rim line, rings, and (on big arenas) spokes that split it into curved panels.
export function discTex(base, line, big = false) {
  const col = accentOf(base, line), S = big ? 1024 : 512;
  return pair(`disc${col}${big}`, S, S, (g, w, h, em) => {
    const c = w / 2, u = w / 512;
    if (!em) { navyFill(g, w, h, col); }
    g.globalAlpha = em ? 0.85 : 1;
    const ring = (r, lw) => glowLine(g, col, lw * u, () => { g.beginPath(); g.arc(c, c, r * w, 0, Math.PI * 2); });
    const spokes = (n, r0, r1, off = 0) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + off; glowLine(g, col, 2.5 * u, () => { g.beginPath(); g.moveTo(c + Math.cos(a) * r0 * w, c + Math.sin(a) * r0 * w); g.lineTo(c + Math.cos(a) * r1 * w, c + Math.sin(a) * r1 * w); }); } };
    if (big) {
      ring(0.475, 3); ring(0.36, 2); ring(0.245, 2); ring(0.13, 2);
      spokes(16, 0.36, 0.475); spokes(12, 0.245, 0.36, Math.PI / 12); spokes(8, 0.13, 0.245);
      if (!em) { g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 5 * u; for (const r of [0.47, 0.355, 0.24, 0.125]) { g.beginPath(); g.arc(c, c, r * w - 5 * u, 0, Math.PI * 2); g.stroke(); } }
    } else {
      ring(0.455, 5); ring(0.30, 3);
      spokes(8, 0.335, 0.42, Math.PI / 8);
      g.fillStyle = col; for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.beginPath(); g.arc(c + Math.cos(a) * 0.378 * w, c + Math.sin(a) * 0.378 * w, 5 * u, 0, 6.3); g.fill(); }
    }
    glowLine(g, col, 4 * u, () => { g.beginPath(); g.moveTo(c - 22 * u, c); g.lineTo(c + 22 * u, c); g.moveTo(c, c - 22 * u); g.lineTo(c, c + 22 * u); });
    g.globalAlpha = 1;
  });
}
// Six-sided tops: a hexagonal inlay that follows the edges (a corner points along +u, like the cap's own corners).
export function hexTex(base, line) {
  const col = accentOf(base, line);
  return pair(`hex${col}`, 256, 256, (g, w, h, em) => {
    const c = w / 2;
    if (!em) navyFill(g, w, h, col);
    g.globalAlpha = em ? 0.85 : 1;
    const hex = (r) => { g.beginPath(); for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 2; g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); } };
    glowLine(g, col, 4, () => hex(w * 0.40));
    g.fillStyle = col; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.beginPath(); g.arc(c + Math.cos(a) * w * 0.40, c + Math.sin(a) * w * 0.40, 5, 0, 6.3); g.fill(); }
    glowLine(g, col, 4, () => { g.beginPath(); g.moveTo(c - 18, c); g.lineTo(c + 18, c); g.moveTo(c, c - 18); g.lineTo(c, c + 18); });
    g.globalAlpha = 1;
  });
}
export function stripeTex(a, b, n = 2, diag = false) {
  const col = accentOf(a, b);
  return pair(`stripe${col}${n}${diag}`, 256, 256, (g, w, h, em) => {
    if (!em) navyFill(g, w, h);
    g.fillStyle = col; g.globalAlpha = em ? 0.35 : 1;
    if (diag) {
      g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.translate(-w, -h);
      const s = (w * 2) / (n * 2);
      for (let i = 0; i < n * 2; i += 2) g.fillRect(i * s, 0, s * 0.5, h * 2);
      g.restore();
    } else {
      const s = w / (n * 2);
      for (let i = 0; i < n * 2; i += 2) g.fillRect(i * s + s * 0.36, 0, s * 0.28, h);
    }
    g.globalAlpha = 1;
  });
}
export function hazardTex() {
  return pair('hazard', 256, 64, (g, w, h, em) => {
    if (!em) { g.fillStyle = '#10152c'; g.fillRect(0, 0, w, h); }
    g.fillStyle = '#fbf000'; g.globalAlpha = em ? 0.3 : 1;
    for (let x = -h; x < w + h; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 30, h); g.lineTo(x + 30 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); }
    g.globalAlpha = 1;
  });
}
export function conveyorTex() {
  return pair('conveyor', 128, 256, (g, w, h, em) => {
    if (!em) { navyFill(g, w, h); g.fillStyle = '#0a0f24'; g.fillRect(0, 0, 8, h); g.fillRect(w - 8, 0, 8, h); }
    for (let y = 0; y < h; y += 64) glowLine(g, '#38e8ff', 7, () => { g.beginPath(); g.moveTo(w * 0.22, y + 46); g.lineTo(w * 0.5, y + 18); g.lineTo(w * 0.78, y + 46); });
  });
}
export function padTex() {
  return pair('pad', 128, 128, (g, w, h, em) => {
    if (!em) navyFill(g, w, h);
    for (let r = 56; r > 12; r -= 18) glowLine(g, '#fbf000', 5, () => { g.beginPath(); g.arc(w / 2, h / 2, r, 0, Math.PI * 2); });
  });
}
export function iceTex() {
  return canvasTex('ice', 128, 128, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#e9f8ff'); grd.addColorStop(1, '#a9dcf6');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 3; g.strokeRect(8, 8, w - 16, h - 16);
  });
}

// Suit patterns: the body colour with accent decals (the Blender body is UV-wrapped around its axis).
export function skinTex(color, pattern, accent) {
  return canvasTex(`skin${color}${pattern}${accent}`, 256, 256, (g, w, h) => {
    const c = new THREE.Color(color), hi = '#' + c.clone().lerp(new THREE.Color('#ffffff'), 0.22).getHexString(), lo = '#' + c.clone().multiplyScalar(0.72).getHexString();
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, hi); grd.addColorStop(0.55, color); grd.addColorStop(1, lo);
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const a = accent === color ? '#ffffff' : accent;
    g.fillStyle = a; g.strokeStyle = a;
    // canvas y=0 is the top of the head
    if (pattern === 'stripes') { for (const y of [150, 178]) g.fillRect(0, y, w, 12); }
    else if (pattern === 'dots') { for (let x = 16; x < w; x += 32) { g.beginPath(); g.arc(x, 150 + ((x / 32) % 2) * 26, 8, 0, 6.3); g.fill(); } }
    else if (pattern === 'zigzag') { g.lineWidth = 12; g.lineJoin = 'miter'; g.beginPath(); for (let x = 0; x <= w; x += 32) g.lineTo(x, 160 + ((x / 32) % 2 ? 18 : -18)); g.stroke(); }
    else if (pattern === 'half') { g.fillRect(0, 150, w, h - 150); }
    else if (pattern === 'checker') { for (let x = 0; x < w; x += 32) for (let y = 0; y < 3; y++) if (((x / 32) + y) % 2 === 0) g.fillRect(x, 130 + y * 24, 32, 24); }
    else if (pattern === 'stars') { const rng = new RNG(42); for (let i = 0; i < 12; i++) star(g, rng.range(10, w - 10), rng.range(40, 215), 11, 5); }
    else { g.globalAlpha = 0.5; g.fillRect(0, 196, w, 5); g.globalAlpha = 1; }
  });
}
export function star(g, x, y, R, r, pts = 5) {
  g.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = (i * Math.PI) / pts - Math.PI / 2;
    const rr2 = i % 2 ? r : R;
    g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
  }
  g.closePath(); g.fill();
}
export { glowLine };

// Panel material: lit navy plate whose inlay lines also emit a little, so bloom picks them up.
export function neonMat(tex, rx = 1, ry = 1, o = {}) {
  const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
  const em = emisOf.get(tex);
  let e = null;
  if (em) { e = em.clone(); e.needsUpdate = true; e.repeat.set(rx, ry); }
  const { glow = 0.7, ...rest } = o;
  return new THREE.MeshStandardMaterial({ map: t, emissiveMap: e, emissive: e ? '#ffffff' : '#000000', emissiveIntensity: glow, roughness: 0.68, metalness: 0.08, ...rest });
}

// ---------- Sky: a slow nebula with stars ----------
const NOISE = `
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * n3(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }`;
export function makeSky(scene, top = '#050818', bottom = '#16224f', sun = '#38e8ff') {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) }, sunc: { value: new THREE.Color(sun) }, time: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunc; uniform float time; varying vec3 vP;${NOISE}
      void main(){ vec3 d = normalize(vP);
        vec3 c = mix(bottom, top, smoothstep(-0.45, 0.75, d.y));
        float a = fbm(d * 2.1 + vec3(time * 0.004, 0.0, 3.0));
        float b = fbm(d * 3.7 + vec3(9.0, time * 0.003, 0.0));
        c += vec3(0.20, 0.30, 0.75) * pow(a, 2.6) * 1.5;
        c += vec3(0.55, 0.25, 0.80) * pow(b, 3.2) * 1.1;
        c += sunc * pow(a * b, 2.0) * 0.9;
        vec3 q = d * 150.0; vec3 cell = floor(q); float h = h3(cell);
        float dist = length(fract(q) - 0.5);
        float tw = 0.6 + 0.4 * sin(time * 1.7 + h * 60.0);
        c += vec3(0.85, 0.92, 1.0) * step(0.985, h) * smoothstep(0.34, 0.0, dist) * tw * 1.6;
        vec3 q2 = d * 46.0; float h2 = h3(floor(q2) + 4.0);
        c += mix(sunc, vec3(1.0), 0.6) * step(0.993, h2) * smoothstep(0.4, 0.0, length(fract(q2) - 0.5)) * 2.2;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -10; m.frustumCulled = false;
  scene.add(m);
  return m;
}

// The drop below the course: a drifting sea of cloud lit in the level's accent colour.
export function makeSlime(size = 800, color1 = '#38e8ff') {
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, c1: { value: new THREE.Color(color1) } },
    transparent: true, depthWrite: false,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float time; uniform vec3 c1; varying vec3 vW;${NOISE}
      void main(){
        vec3 p = vec3(vW.xz * 0.035, time * 0.05);
        float n = fbm(p + vec3(time * 0.02, 0.0, 0.0)), m = fbm(p * 2.3 + 5.0);
        float cloud = smoothstep(0.32, 0.8, n * 0.7 + m * 0.45);
        vec3 col = mix(vec3(0.03, 0.05, 0.14), mix(vec3(0.16, 0.2, 0.5), c1, 0.35), cloud);
        col += c1 * pow(cloud, 4.0) * 0.5;
        float far = smoothstep(260.0, 60.0, length(vW.xz - cameraPosition.xz));
        gl_FragColor = vec4(col, (0.55 + cloud * 0.4) * far); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -5;
  return m;
}

// ---------- Particles ----------
const MAXP = 1400;
const _pl = new THREE.Vector3();
export class Particles {
  constructor(scene) {
    const geo = new THREE.IcosahedronGeometry(0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAXP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    const cgeo = new THREE.PlaneGeometry(0.35, 0.22);
    const cmat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    this.conf = new THREE.InstancedMesh(cgeo, cmat, 700);
    this.conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.conf.frustumCulled = false;
    scene.add(this.conf);
    this.p = []; this.c = [];
    this.col = new THREE.Color();
    this.dummy = new THREE.Object3D();
    for (let i = 0; i < MAXP; i++) this.mesh.setColorAt(i, this.col.set(0xffffff));
    for (let i = 0; i < 700; i++) this.conf.setColorAt(i, this.col.set(0xffffff));
    this.mesh.count = 0; this.conf.count = 0;
  }
  // puff/sparks
  emit(pos, n, o = {}) {
    for (let i = 0; i < n; i++) {
      if (this.p.length >= MAXP) this.p.shift();
      const sp = o.speed ?? 4;
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * (o.up ?? 1), Math.random() - 0.5).normalize();
      this.p.push({
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * (o.spread ?? 0.4), (Math.random() - 0.2) * (o.spreadY ?? 0.2), (Math.random() - 0.5) * (o.spread ?? 0.4))),
        vel: dir.multiplyScalar(sp * (0.4 + Math.random() * 0.8)).add(o.vel || new THREE.Vector3()),
        life: 0, max: (o.life ?? 0.6) * (0.6 + Math.random() * 0.8),
        size: (o.size ?? 0.35) * (0.6 + Math.random() * 0.8),
        grav: o.grav ?? -2, drag: o.drag ?? 2,
        color: new THREE.Color(Array.isArray(o.color) ? o.color[(Math.random() * o.color.length) | 0] : (o.color ?? '#ffffff')).multiplyScalar(o.glow ?? 1),
        grow: o.grow ?? 1, streak: o.streak ?? 0,
      });
    }
  }
  confetti(pos, n, spread = 6, up = 10) {
    const cols = ['#fbf000', '#38e8ff', '#ff5a8a', '#b48cff', '#ffffff', '#3aff8a'];
    for (let i = 0; i < n; i++) {
      if (this.c.length >= 700) this.c.shift();
      this.c.push({
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * 1.5, (Math.random() - 0.5) * spread)),
        vel: new THREE.Vector3((Math.random() - 0.5) * 8, up * (0.5 + Math.random()), (Math.random() - 0.5) * 8),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 6),
        life: 0, max: 3 + Math.random() * 2, color: new THREE.Color(cols[(Math.random() * cols.length) | 0]).multiplyScalar(1.5),
      });
    }
  }
  update(dt) {
    const d = this.dummy;
    let k = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const p = this.p[i];
      p.life += dt;
      if (p.life >= p.max) { this.p.splice(i, 1); continue; }
      p.vel.y += p.grav * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
    }
    for (const p of this.p) {
      const t = p.life / p.max;
      const s = p.size * (p.grow > 1 ? 1 + t * (p.grow - 1) : 1) * (1 - t * t);
      d.position.copy(p.pos);
      if (p.streak) { d.lookAt(_pl.copy(p.pos).add(p.vel)); d.scale.set(Math.max(0.001, s * 0.35), Math.max(0.001, s * 0.35), Math.max(0.001, s * p.streak)); }
      else { d.scale.setScalar(Math.max(0.001, s)); d.rotation.set(t * 4, t * 3, 0); }
      d.updateMatrix();
      this.mesh.setMatrixAt(k, d.matrix);
      this.mesh.setColorAt(k, p.color);
      k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    k = 0;
    for (let i = this.c.length - 1; i >= 0; i--) {
      const p = this.c[i];
      p.life += dt;
      if (p.life >= p.max) { this.c.splice(i, 1); continue; }
      p.vel.y -= 9 * dt; p.vel.multiplyScalar(Math.exp(-1.8 * dt));
      if (p.vel.y < -2.5) p.vel.y = -2.5;
      p.pos.addScaledVector(p.vel, dt);
      p.pos.x += Math.sin(p.life * 5 + i) * dt * 0.8;
      p.rot.x += p.spin.x * dt; p.rot.y += p.spin.y * dt;
    }
    for (const p of this.c) {
      d.position.copy(p.pos); d.rotation.copy(p.rot); d.scale.setScalar(Math.min(1, (p.max - p.life) * 2));
      d.updateMatrix();
      this.conf.setMatrixAt(k, d.matrix); this.conf.setColorAt(k, p.color); k++;
    }
    this.conf.count = k;
    this.conf.instanceMatrix.needsUpdate = true;
    if (this.conf.instanceColor) this.conf.instanceColor.needsUpdate = true;
  }
  clear() { this.p.length = 0; this.c.length = 0; }
}

// ---------- Lightning, shockwaves, special-move effects ----------
const domeMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending,
  uniforms: { col: { value: new THREE.Color('#ffffff') }, k: { value: 0 } },
  vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform vec3 col; uniform float k; varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      float band = 0.5 + 0.5 * sin(vP.y * 22.0 - k * 26.0);
      float a = (f * 0.9 + band * 0.12) * (1.0 - k) * smoothstep(0.0, 0.12, vP.y + 0.02);
      gl_FragColor = vec4(col * (1.2 + f * 2.0), a); }`,
});
let _crackTex = null;
function crackTex() {
  if (_crackTex) return _crackTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.translate(128, 128);
  const rng = new RNG(9);
  g.strokeStyle = '#ffffff'; g.lineCap = 'round';
  for (let i = 0; i < 13; i++) {
    let a = (i / 13) * 6.283 + rng.range(-0.2, 0.2), r = 8, x = 0, y = 0;
    g.lineWidth = rng.range(2.5, 5); g.beginPath(); g.moveTo(0, 0);
    while (r < 118) { r += rng.range(10, 26); a += rng.range(-0.4, 0.4); x = Math.cos(a) * r; y = Math.sin(a) * r; g.lineTo(x, y); g.lineWidth *= 0.9; }
    g.stroke();
  }
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, 60); grd.addColorStop(0, 'rgba(255,255,255,0.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 60, 0, 6.3); g.fill();
  _crackTex = new THREE.CanvasTexture(c); _crackTex.colorSpace = THREE.SRGBColorSpace;
  return _crackTex;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.parts = new Particles(scene);
    this.bolts = []; this.rings = []; this.domes = []; this.decals = []; this.ghosts = []; this.beams = []; this.vortices = [];
    this.flashLight = new THREE.PointLight('#bfe6ff', 0, 40, 1.5);
    scene.add(this.flashLight);
    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#cfefff').multiplyScalar(4), toneMapped: false, transparent: true });
    this.boltGeo = new THREE.BoxGeometry(1, 1, 1);
    this.ringGeo = new THREE.TorusGeometry(1, 0.06, 6, 48); this.ringGeo.rotateX(Math.PI / 2);
    this.domeGeo = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    this.sphGeo = new THREE.SphereGeometry(1, 24, 16);
    this.discGeo = new THREE.CircleGeometry(1, 28); this.discGeo.rotateX(-Math.PI / 2);
    this.beamGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true); this.beamGeo.translate(0, 0.5, 0);
    this.shake = 0;
    this.punch = 0;   // chromatic-aberration kick, read by the post pass
    this.blur = 0;    // radial speed blur, read by the post pass
    this.flash = 0;   // white-out flash
    this.slow = 0;    // brief slow-motion on big hits (seconds left)
  }
  light(pos, color, intensity = 200) { this.flashLight.color.set(color); this.flashLight.position.copy(pos); this.flashLight.intensity = Math.max(this.flashLight.intensity, intensity); }
  lightning(from, to, color = '#9fdcff') {
    const g = new THREE.Group();
    const mat = this.boltMat.clone();
    mat.color.set(color).multiplyScalar(5);
    const build = (a, b, segs, w, depth) => {
      const pts = [a.clone()];
      for (let i = 1; i < segs; i++) {
        const p = a.clone().lerp(b, i / segs);
        const off = a.distanceTo(b) * 0.09;
        p.x += (Math.random() - 0.5) * off * 2; p.z += (Math.random() - 0.5) * off * 2; p.y += (Math.random() - 0.5) * off;
        pts.push(p);
      }
      pts.push(b.clone());
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i], p1 = pts[i + 1];
        const m = new THREE.Mesh(this.boltGeo, mat);
        m.scale.set(w, w, p0.distanceTo(p1));
        m.position.copy(p0).lerp(p1, 0.5);
        m.lookAt(p1);
        g.add(m);
        if (depth < 1 && Math.random() < 0.25) build(p0, p0.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, -Math.random() * 3, (Math.random() - 0.5) * 4)), 4, w * 0.5, depth + 1);
      }
    };
    build(from, to, 12, 0.22, 0);
    this.scene.add(g);
    this.bolts.push({ g, mat, life: 0, max: 0.35 });
    this.light(to.clone().add(new THREE.Vector3(0, 2, 0)), '#bfe6ff', 260);
    this.parts.emit(to, 30, { color: ['#ffffff', '#9fdcff', '#fbf000'], speed: 10, life: 0.5, size: 0.25, glow: 3, grav: -8 });
    this.ring(to, '#9fdcff', 5);
    this.decal(to, '#9fdcff', 2.2, 1.2);
    this.shake = Math.max(this.shake, 0.6); this.punch = Math.max(this.punch, 0.7);
  }
  ring(pos, color = '#ffffff', size = 6, life = 0.5, y = 0.15) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, toneMapped: false, depthWrite: false });
    const m = new THREE.Mesh(this.ringGeo, mat);
    m.position.copy(pos); m.position.y += y;
    this.scene.add(m);
    this.rings.push({ m, life: 0, max: life, size });
  }
  /** expanding energy dome (slam, vortex burst) */
  dome(pos, color = '#fbf000', size = 6, life = 0.55, full = false) {
    const mat = domeMat(); mat.uniforms.col.value.set(color);
    const m = new THREE.Mesh(full ? this.sphGeo : this.domeGeo, mat);
    m.position.copy(pos); this.scene.add(m);
    this.domes.push({ m, life: 0, max: life, size });
  }
  /** glowing cracks left on the ground */
  decal(pos, color = '#fbf000', size = 3, life = 1.8) {
    const mat = new THREE.MeshBasicMaterial({ map: crackTex(), color: new THREE.Color(color).multiplyScalar(2.2), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
    const m = new THREE.Mesh(this.discGeo, mat);
    m.position.copy(pos); m.position.y += 0.04; m.scale.setScalar(size); m.rotation.y = Math.random() * 6;
    this.scene.add(m);
    this.decals.push({ m, life: 0, max: life });
  }
  /** vertical light column (pickups, checkpoints, qualifying) */
  beam(pos, color = '#38e8ff', height = 14, radius = 0.7, life = 0.8) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const m = new THREE.Mesh(this.beamGeo, mat);
    m.position.copy(pos); m.scale.set(radius, height, radius);
    this.scene.add(m);
    this.beams.push({ m, life: 0, max: life, radius });
  }
  /** fading after-image of a character (dash, turbo) */
  ghost(char, color) {
    const g = geo('Body'); if (!g) return;
    if (this.ghosts.length > 28) { const o = this.ghosts.shift(); this.scene.remove(o.m); o.m.material.dispose(); }
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color || char.color).multiplyScalar(1.4), transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
    const m = new THREE.Mesh(g, mat);
    char.squasher.updateWorldMatrix(true, false);
    m.matrixAutoUpdate = false; m.matrix.copy(char.squasher.matrixWorld);
    this.scene.add(m);
    this.ghosts.push({ m, life: 0, max: 0.32 });
  }
  /** swirling pull effect that follows a character while it channels */
  vortex(char, dur = 1.5, radius = 8, color = '#b48cff') {
    const core = new THREE.Mesh(this.sphGeo, domeMat()); core.material.uniforms.col.value.set(color); core.material.blending = THREE.NormalBlending;
    this.scene.add(core);
    this.vortices.push({ char, core, life: 0, max: dur, radius, color });
  }
  /** red target ring that closes in on where a meteor will land */
  warn(pos, size = 3, life = 1.4) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3a3a').multiplyScalar(2), transparent: true, toneMapped: false, depthWrite: false });
    const m = new THREE.Mesh(this.ringGeo, mat); m.position.copy(pos); m.position.y += 0.08; this.scene.add(m);
    this.rings.push({ m, life: 0, max: life, size, shrink: true });
    const d = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ color: '#ff3a3a', transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    d.position.copy(pos); d.position.y += 0.05; d.scale.setScalar(size * 0.45); this.scene.add(d);
    this.rings.push({ m: d, life: 0, max: life, size, flat: true });
  }
  dust(pos, n = 6) { this.parts.emit(pos, n, { color: ['#cfe4ff', '#ffffff'], glow: 0.9, speed: 2.5, up: 0.4, life: 0.5, size: 0.3, grav: 1, grow: 1.6 }); }
  splash(pos, color = '#38e8ff') {
    this.parts.emit(pos, 36, { color: [color, '#ffffff', '#b48cff'], speed: 9, up: 2.5, life: 0.9, size: 0.4, grav: -18, drag: 0.6, glow: 1.4 });
    this.ring(pos, color, 5, 0.7); this.beam(pos, color, 9, 0.9, 0.5);
  }
  stars(pos) { this.parts.emit(pos, 10, { color: ['#fbf000', '#ffffff'], speed: 4, up: 1.5, life: 0.6, size: 0.22, glow: 2.2, grav: -6 }); }
  sparkle(pos, color) { this.parts.emit(pos, 18, { color: [color, '#ffffff'], speed: 5, up: 1.2, life: 0.7, size: 0.22, glow: 2.4, grav: -3 }); }
  firework(pos) {
    const cols = [['#fbf000', '#fff'], ['#38e8ff', '#fff'], ['#ff5a8a', '#fff'], ['#b48cff', '#fff'], ['#3aff8a', '#fff']];
    const c = cols[(Math.random() * cols.length) | 0];
    this.parts.emit(pos, 70, { color: c, speed: 16, up: 1, life: 1.3, size: 0.3, glow: 3, grav: -5, drag: 1.4, spread: 0.2, streak: 3 });
    this.light(pos, c[0], 120);
  }
  // ---- special moves ----
  slamCharge(char) {
    const p = char.pos.clone(); p.y += 0.5;
    this.parts.emit(p, 3, { color: ['#fbf000', '#ffffff'], speed: 6, up: 2, life: 0.35, size: 0.3, glow: 2.6, grav: 0, streak: 4, vel: new THREE.Vector3(0, -char.vel.y * -0.2, 0) });
  }
  slamImpact(pos, big = 1) {
    this.dome(pos, '#fbf000', 6.2, 0.55); this.dome(pos, '#ffffff', 3.4, 0.35);
    this.ring(pos, '#fbf000', 9, 0.6); this.ring(pos, '#ffffff', 6, 0.45); this.ring(pos, '#ff8a1e', 12, 0.8, 0.4);
    this.decal(pos, '#fbf000', 4.2, 2.4);
    this.parts.emit(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 46, { color: ['#fbf000', '#ffffff', '#ff8a1e'], speed: 13, up: 0.6, life: 0.7, size: 0.36, glow: 2, grav: -12 });
    this.parts.emit(pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 16, { color: ['#1a2446', '#2a3566'], speed: 9, up: 2.2, life: 1.1, size: 0.5, glow: 1, grav: -22, drag: 0.4 });
    this.light(pos.clone().add(new THREE.Vector3(0, 1.5, 0)), '#fff1a0', 320 * big);
    this.shake = Math.max(this.shake, 0.9 * big); this.punch = Math.max(this.punch, 1 * big); this.flash = Math.max(this.flash, 0.18 * big);
    if (big >= 1) this.slow = 0.18;
  }
  dashStart(char, color = '#38e8ff') {
    const p = char.pos.clone(); p.y += 0.6;
    this.ring(p, color, 3.2, 0.3, 0); this.ring(p, '#ffffff', 2, 0.22, 0);
    this.parts.emit(p, 22, { color: [color, '#ffffff'], speed: 9, up: 0.3, life: 0.4, size: 0.3, glow: 2.6, grav: 0, streak: 5, vel: new THREE.Vector3(-Math.sin(char.yaw) * 8, 0, -Math.cos(char.yaw) * 8) });
    this.light(p, color, 160);
    if (char.isPlayer) { this.punch = Math.max(this.punch, 0.6); this.blur = Math.max(this.blur, 1); }
  }
  dashTrail(char, color = '#38e8ff') {
    this.ghost(char, color);
    const p = char.pos.clone(); p.y += 0.55;
    this.parts.emit(p, 2, { color: [color, '#ffffff'], speed: 2, life: 0.3, size: 0.26, glow: 2.4, grav: 0, streak: 6, vel: new THREE.Vector3(-char.vel.x * 0.5, 0, -char.vel.z * 0.5) });
    if (char.isPlayer) this.blur = Math.max(this.blur, 0.9);
  }
  dashHit(pos, color = '#38e8ff') {
    this.ring(pos, color, 4, 0.3, 0.5); this.parts.emit(pos, 18, { color: [color, '#ffffff'], speed: 11, life: 0.45, size: 0.3, glow: 2.6, grav: -6, streak: 3 });
    this.shake = Math.max(this.shake, 0.45); this.punch = Math.max(this.punch, 0.6);
  }
  vortexBurst(pos, radius, color = '#b48cff') {
    const p = pos.clone(); p.y += 0.6;
    this.dome(p, color, radius * 0.9, 0.5, true); this.ring(pos, color, radius * 1.3, 0.55); this.ring(pos, '#ffffff', radius * 0.8, 0.4);
    this.parts.emit(p, 50, { color: [color, '#ffffff', '#38e8ff'], speed: 15, up: 1.4, life: 0.8, size: 0.32, glow: 2.6, grav: -4, streak: 3 });
    this.decal(pos, color, radius * 0.5, 2);
    this.light(p, color, 300); this.shake = Math.max(this.shake, 0.8); this.punch = Math.max(this.punch, 0.9); this.flash = Math.max(this.flash, 0.14);
  }
  springJump(pos) { for (let i = 0; i < 3; i++) this.ring(pos, '#3aff8a', 1.6 + i * 0.7, 0.3 + i * 0.08, 0.1 + i * 0.35); this.parts.emit(pos, 12, { color: ['#3aff8a', '#ffffff'], speed: 4, up: 2, life: 0.45, glow: 2, size: 0.24, streak: 3 }); }
  shieldHit(pos) { this.dome(pos, '#38e8ff', 1.5, 0.3, true); this.ring(pos, '#38e8ff', 2.6, 0.3, 0.6); }
  pickupBurst(pos, color) { this.beam(pos, color, 10, 0.6, 0.6); this.ring(pos, color, 3, 0.4, 0.2); this.sparkle(pos.clone().add(new THREE.Vector3(0, 1, 0)), color); }

  update(dt) {
    this.parts.update(dt);
    const drop = (arr, i, o) => { this.scene.remove(o.m || o.g || o.core); const mm = (o.m || o.core); if (mm && mm.material) mm.material.dispose(); arr.splice(i, 1); };
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.life += dt;
      b.mat.opacity = Math.random() < 0.3 ? 0.2 : 1 - b.life / b.max;
      if (b.life >= b.max) { this.scene.remove(b.g); b.mat.dispose(); this.bolts.splice(i, 1); }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.life += dt; const t = r.life / r.max;
      if (r.flat) r.m.material.opacity = 0.15 + 0.2 * Math.abs(Math.sin(r.life * 14));
      else if (r.shrink) { r.m.scale.setScalar(r.size * (1 - t * 0.55)); r.m.material.opacity = 0.5 + 0.5 * t; }
      else { r.m.scale.setScalar(0.5 + (1 - (1 - t) * (1 - t)) * r.size); r.m.material.opacity = 1 - t; }
      if (t >= 1) drop(this.rings, i, r);
    }
    for (let i = this.domes.length - 1; i >= 0; i--) {
      const d = this.domes[i]; d.life += dt; const t = d.life / d.max;
      d.m.scale.setScalar(0.3 + (1 - (1 - t) * (1 - t)) * d.size); d.m.material.uniforms.k.value = t;
      if (t >= 1) drop(this.domes, i, d);
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i]; d.life += dt; const t = d.life / d.max;
      d.m.material.opacity = t < 0.1 ? t * 10 : 1 - (t - 0.1) / 0.9;
      if (t >= 1) drop(this.decals, i, d);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]; b.life += dt; const t = b.life / b.max;
      b.m.material.opacity = (1 - t) * 0.6; b.m.scale.x = b.m.scale.z = b.radius * (1 - t * 0.7);
      if (t >= 1) drop(this.beams, i, b);
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]; g.life += dt; g.m.material.opacity = 0.5 * (1 - g.life / g.max);
      if (g.life >= g.max) drop(this.ghosts, i, g);
    }
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      const v = this.vortices[i]; v.life += dt; const t = v.life / v.max;
      const c = v.char.pos;
      v.core.position.set(c.x, c.y + 0.6, c.z); v.core.scale.setScalar(1.1 + t * 0.9 + Math.sin(v.life * 30) * 0.06); v.core.material.uniforms.k.value = 0.15;
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * 6.283, r = v.radius * (0.5 + Math.random() * 0.5);
        const p = new THREE.Vector3(c.x + Math.cos(a) * r, c.y + 0.2 + Math.random() * 2.2, c.z + Math.sin(a) * r);
        const vel = new THREE.Vector3(-Math.cos(a) * r * 2.2 - Math.sin(a) * 7, 0.6, -Math.sin(a) * r * 2.2 + Math.cos(a) * 7);
        this.parts.emit(p, 1, { color: [v.color, '#ffffff', '#38e8ff'], speed: 0.1, life: 0.42, size: 0.26, glow: 2.4, grav: 0, drag: 0, streak: 5, vel, spread: 0 });
      }
      if (t >= 1 || v.char.out) drop(this.vortices, i, v);
    }
    this.flashLight.intensity *= Math.exp(-14 * dt);
    this.shake *= Math.exp(-6 * dt);
    this.punch *= Math.exp(-7 * dt);
    this.blur *= Math.exp(-5 * dt);
    this.flash *= Math.exp(-9 * dt);
    this.slow = Math.max(0, this.slow - dt);
  }
  clear() {
    this.parts.clear();
    for (const arr of [this.bolts, this.rings, this.domes, this.decals, this.ghosts, this.beams, this.vortices]) {
      for (const o of arr) { this.scene.remove(o.m || o.g || o.core); }
      arr.length = 0;
    }
  }
}

// ---------- Decor: drifting asteroids, ice crystals and frosted cubes ----------
export function makeDecor(group, rng, center = new THREE.Vector3(), radius = 160) {
  const d = new THREE.Object3D();
  const place = (inst, n, rMin, rMax, yMin, yMax, sMin, sMax) => {
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2), r = radius * rng.range(rMin, rMax);
      d.position.set(center.x + Math.cos(a) * r, rng.range(yMin, yMax), center.z + Math.sin(a) * r);
      d.rotation.set(rng.range(0, 6), rng.range(0, 6), rng.range(0, 6));
      const s = rng.range(sMin, sMax); d.scale.set(s, s * rng.range(0.7, 1.3), s);
      d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
    }
    inst.instanceMatrix.needsUpdate = true; inst.frustumCulled = false; group.add(inst);
  };
  if (hasModel('Asteroid')) place(new THREE.InstancedMesh(geo('Asteroid'), kitMat({ rim: 0.5 }), 26), 26, 0.75, 2.0, -40, 55, 2.5, 9);
  if (hasModel('Crystal')) place(new THREE.InstancedMesh(geo('Crystal'), kitMat({ rim: 0.9 }), 16), 16, 0.6, 1.5, -30, 40, 2, 6);
  const ice = new THREE.MeshPhysicalMaterial({ color: '#cfe8ff', roughness: 0.12, metalness: 0, transmission: 0, transparent: true, opacity: 0.5, emissive: '#7ad8ff', emissiveIntensity: 0.18 });
  place(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), ice, 18), 18, 0.5, 1.4, -25, 35, 2, 7);
  const gold = new THREE.MeshStandardMaterial({ color: '#ffc930', metalness: 1, roughness: 0.25, emissive: '#5a3b00', emissiveIntensity: 0.5 });
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.045, 8, 48), gold, 7);
  place(rings, 7, 0.6, 1.2, 10, 45, 5, 12);
  group.userData.spin = rng.range(-1, 1) > 0 ? 1 : -1;
}
export function animateDecor(group, t) {
  group.rotation.y = t * 0.006 * (group.userData.spin || 1);
}
