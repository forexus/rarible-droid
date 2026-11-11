import * as THREE from 'three';
import { G, RNG } from './util.js';

// ---------- Procedural textures (neon / grid style) ----------
const texCache = {};
export const DARK = '#070700';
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
const isDull = (c) => { const x = new THREE.Color(c); const l = x.r + x.g + x.b; return l < 0.35 || (x.r > 0.93 && x.g > 0.93 && x.b > 0.93); };
const neonOf = (...cs) => cs.find((c) => !isDull(c)) || '#fbf000';
function glowLine(g, color, width, draw) {
  g.save();
  g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = width * 3; g.lineWidth = width;
  draw(); g.stroke();
  g.shadowBlur = 0; g.lineWidth = Math.max(1, width * 0.4); g.strokeStyle = '#ffffff'; g.globalAlpha = 0.7; draw(); g.stroke();
  g.restore();
}

export function stripeTex(a, b, n = 2, diag = false) {
  const col = neonOf(a, b);
  return canvasTex(`stripe${col}${n}${diag}`, 256, 256, (g, w, h) => {
    g.fillStyle = DARK; g.fillRect(0, 0, w, h);
    g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 10;
    if (diag) {
      g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.translate(-w, -h);
      const s = (w * 2) / (n * 2);
      for (let i = 0; i < n * 2; i += 2) g.fillRect(i * s, 0, s * 0.35, h * 2);
      g.restore();
    } else {
      const s = w / (n * 2);
      for (let i = 0; i < n * 2; i += 2) g.fillRect(i * s + s * 0.3, 0, s * 0.4, h);
    }
  });
}

export function tileTex(base, line) {
  const col = neonOf(base, line);
  return canvasTex(`tile${col}`, 256, 256, (g, w, h) => {
    g.fillStyle = DARK; g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, 'rgba(255,240,0,0.04)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.22; g.strokeStyle = col; g.lineWidth = 1.5;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); }
    g.globalAlpha = 1;
    glowLine(g, col, 5, () => { g.beginPath(); g.rect(4, 4, w - 8, h - 8); });
    g.fillStyle = col;
    for (const [x, y] of [[16, 16], [w - 16, 16], [16, h - 16], [w - 16, h - 16]]) g.fillRect(x - 3, y - 3, 6, 6);
  });
}

export function hazardTex() {
  return canvasTex('hazard', 256, 64, (g, w, h) => {
    g.fillStyle = '#050500'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fbf000'; g.shadowColor = '#fbf000'; g.shadowBlur = 12;
    for (let x = -h; x < w + h; x += 48) {
      g.beginPath(); g.moveTo(x, h); g.lineTo(x + 14, h); g.lineTo(x + 14 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill();
    }
    g.shadowBlur = 0; g.fillStyle = '#fffbb0'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 3, w, 3);
  });
}

export function conveyorTex() {
  return canvasTex('conveyor', 128, 256, (g, w, h) => {
    g.fillStyle = DARK; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 64) {
      glowLine(g, '#fbf000', 6, () => { g.beginPath(); g.moveTo(w * 0.2, y + 48); g.lineTo(w * 0.5, y + 18); g.lineTo(w * 0.8, y + 48); });
    }
    g.fillStyle = '#fbf000'; g.fillRect(0, 0, 4, h); g.fillRect(w - 4, 0, 4, h);
  });
}

export function padTex() {
  return canvasTex('pad', 128, 128, (g, w, h) => {
    g.fillStyle = DARK; g.fillRect(0, 0, w, h);
    for (let r = 58; r > 10; r -= 16) glowLine(g, '#fbf000', 4, () => { g.beginPath(); g.arc(w / 2, h / 2, r, 0, Math.PI * 2); });
    glowLine(g, '#ffffff', 5, () => { g.beginPath(); g.moveTo(40, 74); g.lineTo(64, 50); g.lineTo(88, 74); });
  });
}

// Circuit-suit patterns for the characters
export function skinTex(color, pattern, accent) {
  return canvasTex(`skin${color}${pattern}${accent}`, 256, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#141a26'); grd.addColorStop(1, '#0a0d15');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const c = color, a = isDull(accent) ? color : accent;
    const L = (col, wd, fn) => glowLine(g, col, wd, fn);
    if (pattern === 'stripes') { for (const y of [70, 150]) L(c, 5, () => { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); }); L(a, 3, () => { g.beginPath(); g.moveTo(0, 110); g.lineTo(w, 110); }); }
    else if (pattern === 'dots') { for (let x = 16; x < w; x += 32) { g.fillStyle = a; g.shadowColor = a; g.shadowBlur = 8; g.beginPath(); g.arc(x, 128, 5, 0, Math.PI * 2); g.fill(); } L(c, 4, () => { g.beginPath(); g.moveTo(0, 100); g.lineTo(w, 100); g.moveTo(0, 156); g.lineTo(w, 156); }); }
    else if (pattern === 'zigzag') { L(c, 5, () => { g.beginPath(); for (let x = 0; x <= w; x += 32) g.lineTo(x, 120 + ((x / 32) % 2 ? 22 : -22)); }); L(a, 3, () => { g.beginPath(); g.moveTo(0, 180); g.lineTo(w, 180); }); }
    else if (pattern === 'half') { L(c, 6, () => { g.beginPath(); g.moveTo(0, 140); g.lineTo(w, 140); }); for (let x = 0; x < w; x += 64) L(a, 3, () => { g.beginPath(); g.moveTo(x + 32, 140); g.lineTo(x + 32, h); }); }
    else if (pattern === 'checker') { for (let x = 0; x < w; x += 64) L(c, 3, () => { g.beginPath(); g.moveTo(x, 60); g.lineTo(x, 200); }); L(a, 4, () => { g.beginPath(); g.moveTo(0, 60); g.lineTo(w, 60); g.moveTo(0, 200); g.lineTo(w, 200); }); }
    else if (pattern === 'stars') { const rng = new RNG(42); for (let i = 0; i < 14; i++) { const x = rng.range(0, w), y = rng.range(40, 220); L(i % 2 ? a : c, 3, () => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 20, y); g.lineTo(x + 30, y + 14); }); } }
    else { // plain: circuit traces
      L(c, 5, () => { g.beginPath(); g.moveTo(0, 118); g.lineTo(w, 118); });
      for (let x = 20; x < w; x += 58) L(a, 3, () => { g.beginPath(); g.moveTo(x, 118); g.lineTo(x, 160); g.lineTo(x + 22, 182); });
    }
  });
}
export function star(g, x, y, R, r, pts = 5) {
  g.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = (i * Math.PI) / pts - Math.PI / 2;
    const rr = i % 2 ? r : R;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}
export { glowLine };

// Neon material: the texture's bright lines also drive emission so they bloom
export function neonMat(tex, rx = 1, ry = 1, o = {}) {
  const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
  const { glow = 1.0, ...rest } = o;
  return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: glow, roughness: 0.85, metalness: 0.1, ...rest });
}

// ---------- Sky ----------
export function makeSky(scene, top = '#020308', bottom = '#0b2340', sun = '#fbf000') {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) }, sunc: { value: new THREE.Color(sun) }, time: { value: 0 } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunc; uniform float time; varying vec3 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      void main(){ float y = vP.y; vec3 c = mix(bottom, top, smoothstep(-0.1, 0.55, y));
        // horizon glow band
        c += sunc * (exp(-abs(y - 0.02) * 30.0) * 0.4 + exp(-abs(y) * 6.0) * 0.04);
        // stars
        vec2 sp = vec2(atan(vP.z, vP.x) * 120.0, y * 120.0);
        float st = step(0.995, h(floor(sp))) * smoothstep(0.1, 0.5, y) * (0.6 + 0.4 * sin(time * 2.0 + h(floor(sp)) * 40.0));
        c += vec3(st) * 0.9;
        // faint vertical scanline aurora
        c += sunc * 0.05 * smoothstep(0.6, 1.0, sin(atan(vP.z, vP.x) * 40.0 + time * 0.2)) * smoothstep(0.0, 0.3, y) * (1.0 - smoothstep(0.3, 0.8, y));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -10; m.frustumCulled = false;
  scene.add(m);
  return m;
}

// The void below the course: an endless neon grid
export function makeSlime(size = 800, color1 = '#fbf000') {
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, c1: { value: new THREE.Color(color1) } }]),
    fog: true, toneMapped: false,
    vertexShader: `varying vec3 vW;
#include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition;
#include <fog_vertex>
      }`,
    fragmentShader: `uniform float time; uniform vec3 c1; varying vec3 vW;
#include <fog_pars_fragment>
      float grid(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main(){
        float big = grid(vW.xz, 12.0), small = grid(vW.xz, 3.0) * 0.25;
        float pulse = 0.5 + 0.5 * sin(length(vW.xz) * 0.08 - time * 2.0);
        vec3 col = c1 * (big * (0.45 + pulse * 0.45) + small * 0.4) + c1 * 0.006;
        gl_FragColor = vec4(col, 1.0);
#include <fog_fragment>
      }`,
  });
  return new THREE.Mesh(geo, mat);
}

// ---------- Particles ----------
const MAXP = 1400;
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
        grow: o.grow ?? 1,
      });
    }
  }
  confetti(pos, n, spread = 6, up = 10) {
    const cols = ['#fbf000', '#fbf000', '#fbf000', '#fbf000', '#ffffff', '#fbf000'];
    for (let i = 0; i < n; i++) {
      if (this.c.length >= 700) this.c.shift();
      this.c.push({
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * 1.5, (Math.random() - 0.5) * spread)),
        vel: new THREE.Vector3((Math.random() - 0.5) * 8, up * (0.5 + Math.random()), (Math.random() - 0.5) * 8),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 6),
        life: 0, max: 3 + Math.random() * 2, color: new THREE.Color(cols[(Math.random() * cols.length) | 0]).multiplyScalar(2.2),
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
      d.position.copy(p.pos); d.scale.setScalar(Math.max(0.001, s)); d.rotation.set(t * 4, t * 3, 0);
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

// ---------- Lightning, shockwaves, flashes ----------
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.parts = new Particles(scene);
    this.bolts = [];
    this.rings = [];
    this.flashLight = new THREE.PointLight('#bfe6ff', 0, 40, 1.5);
    scene.add(this.flashLight);
    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#cfefff').multiplyScalar(4), toneMapped: false, transparent: true });
    this.boltGeo = new THREE.BoxGeometry(1, 1, 1);
    this.shake = 0;
  }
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
        const len = p0.distanceTo(p1);
        m.scale.set(w, w, len);
        m.position.copy(p0).lerp(p1, 0.5);
        m.lookAt(p1);
        g.add(m);
        if (depth < 1 && Math.random() < 0.25) {
          const end = p0.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, -Math.random() * 3, (Math.random() - 0.5) * 4));
          build(p0, end, 4, w * 0.5, depth + 1);
        }
      }
    };
    build(from, to, 12, 0.22, 0);
    this.scene.add(g);
    this.bolts.push({ g, mat, life: 0, max: 0.35 });
    this.flashLight.position.copy(to).add(new THREE.Vector3(0, 2, 0));
    this.flashLight.intensity = 260;
    this.parts.emit(to, 30, { color: ['#ffffff', '#9fdcff', '#fbf000'], speed: 10, life: 0.5, size: 0.25, glow: 3, grav: -8 });
    this.ring(to, '#9fdcff', 5);
    this.shake = Math.max(this.shake, 0.6);
  }
  ring(pos, color = '#ffffff', size = 6, life = 0.5) {
    const geo = new THREE.TorusGeometry(1, 0.08, 6, 48);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, toneMapped: false, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos).add(new THREE.Vector3(0, 0.15, 0));
    this.scene.add(m);
    this.rings.push({ m, life: 0, max: life, size });
  }
  dust(pos, n = 6) { this.parts.emit(pos, n, { color: ['#7fdcff', '#ffffff'], glow: 1.4, speed: 2.5, up: 0.4, life: 0.5, size: 0.35, grav: 1, grow: 1.6 }); }
  splash(pos, color = '#ff3fa4') {
    this.parts.emit(pos, 36, { color: [color, '#ffffff', '#fbf000'], speed: 9, up: 2.5, life: 0.9, size: 0.4, grav: -18, drag: 0.6, glow: 1.4 });
    this.ring(pos, color, 4, 0.6);
  }
  stars(pos) { this.parts.emit(pos, 10, { color: ['#fbf000', '#ffffff'], speed: 4, up: 1.5, life: 0.6, size: 0.22, glow: 2.5, grav: -6 }); }
  sparkle(pos, color) { this.parts.emit(pos, 18, { color: [color, '#ffffff'], speed: 5, up: 1.2, life: 0.7, size: 0.22, glow: 3, grav: -3 }); }
  firework(pos) {
    const cols = [['#fbf000', '#fff'], ['#fbf000', '#fff'], ['#fbf000', '#fff'], ['#fbf000', '#fff'], ['#fbf000', '#fff']];
    this.parts.emit(pos, 70, { color: cols[(Math.random() * cols.length) | 0], speed: 16, up: 1, life: 1.3, size: 0.3, glow: 4, grav: -5, drag: 1.4, spread: 0.2 });
  }
  update(dt) {
    this.parts.update(dt);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life += dt;
      b.mat.opacity = Math.random() < 0.3 ? 0.2 : 1 - b.life / b.max;
      if (b.life >= b.max) { this.scene.remove(b.g); b.mat.dispose(); this.bolts.splice(i, 1); }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      const t = r.life / r.max;
      r.m.scale.setScalar(0.5 + t * r.size);
      r.m.material.opacity = 1 - t;
      if (t >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
    this.flashLight.intensity *= Math.exp(-14 * dt);
    this.shake *= Math.exp(-6 * dt);
  }
  clear() {
    this.parts.clear();
    for (const b of this.bolts) this.scene.remove(b.g);
    for (const r of this.rings) this.scene.remove(r.m);
    this.bolts.length = 0; this.rings.length = 0;
  }
}

// ---------- Decor: distant monoliths, neon rings, data pillars ----------
export function makeDecor(group, rng, center = new THREE.Vector3(), radius = 160) {
  const cols = ['#fbf000', '#fbf000', '#fbf000', '#fbf000', '#fbf000'];
  const dark = new THREE.MeshStandardMaterial({ color: '#0a0e18', roughness: 0.3, metalness: 0.7 });
  for (let i = 0; i < 18; i++) {
    const w = rng.range(6, 18), h = rng.range(30, 120), d = rng.range(6, 18);
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, dark);
    const col = rng.pick(cols);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.2), toneMapped: false, fog: true }));
    m.add(edges);
    const a = rng.range(0, Math.PI * 2), r = radius * rng.range(1.2, 2.2);
    m.position.set(center.x + Math.cos(a) * r, h / 2 - 60 + rng.range(-10, 20), center.z + Math.sin(a) * r);
    m.rotation.y = rng.range(0, 3);
    group.add(m);
  }
  for (let i = 0; i < 9; i++) {
    const col = rng.pick(cols);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rng.range(6, 14), 0.25, 8, 80), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.5), toneMapped: false }));
    const a = rng.range(0, Math.PI * 2), r = radius * rng.range(0.7, 1.3);
    ring.position.set(center.x + Math.cos(a) * r, rng.range(15, 50), center.z + Math.sin(a) * r);
    ring.rotation.set(rng.range(0, 3), rng.range(0, 3), 0);
    ring.userData.spinR = rng.range(-0.3, 0.3);
    ring.userData.bob = rng.range(0, 6);
    group.add(ring);
  }
  for (let i = 0; i < 14; i++) {
    const col = rng.pick(cols);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 220, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.55 }));
    const a = rng.range(0, Math.PI * 2), r = radius * rng.range(1.5, 2.2);
    beam.position.set(center.x + Math.cos(a) * r, 20, center.z + Math.sin(a) * r);
    group.add(beam);
  }
}
export function animateDecor(group, t) {
  for (const c of group.children) {
    if (c.userData.spinR) { c.rotation.z += c.userData.spinR * 0.016; c.rotation.x += c.userData.spinR * 0.008; }
    if (c.userData.bob !== undefined) c.position.y += Math.sin(t * 0.6 + c.userData.bob) * 0.01;
  }
}
