// The golfer: a skinned human whose swing is solved live. Hands follow the club, the club follows the swing, the body turns under it.
// Golfer space: +x towards the target, +y up, +z towards the ball. A right-handed player faces +z.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { tame } from './gl.js';
import { buildClub } from './clubs.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), D = Math.PI / 180, lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => t * t * (3 - 2 * t);
export const LOOKS = {
  marco:  { name: 'MARCO', body: 'm', skin: 'skin-m1', hair: 0, hairTex: 'hair-short02', eye: 'eye-blue', shirt: [0.88, 0.88, 0.87], trim: [0.012, 0.012, 0.013], pants: [0.020, 0.021, 0.024], belt: [0.9, 0.84, 0.02], cap: [0.012, 0.012, 0.013], brow: [0.10, 0.06, 0.04], shoe: [0.66, 0.66, 0.64] },
  leon:   { name: 'LEON', body: 'm', skin: 'skin-m2', hair: 1, hairTex: 'hair-short04', eye: 'eye-brown', shirt: [0.93, 0.82, 0.015], trim: [0.012, 0.012, 0.013], pants: [0.62, 0.60, 0.56], belt: [0.02, 0.02, 0.02], cap: [0.80, 0.80, 0.79], brow: [0.02, 0.015, 0.01], shoe: [0.66, 0.66, 0.64] },
  kenji:  { name: 'KENJI', body: 'm', skin: 'skin-m3', hair: 1, hairTex: 'hair-short04', eye: 'eye-brown', shirt: [0.018, 0.035, 0.085], trim: [0.80, 0.80, 0.78], pants: [0.42, 0.36, 0.27], belt: [0.10, 0.05, 0.025], cap: [0.018, 0.035, 0.085], brow: [0.02, 0.015, 0.01], shoe: [0.30, 0.15, 0.07] },
  sofia:  { name: 'SOFIA', body: 'f', skin: 'skin-f1', hair: 0, hairTex: 'hair-ponytail01', eye: 'eye-blue', shirt: [0.93, 0.82, 0.015], trim: [0.85, 0.85, 0.84], pants: [0.80, 0.80, 0.78], belt: [0.015, 0.015, 0.015], cap: [0.80, 0.80, 0.79], brow: [0.12, 0.07, 0.04], shoe: [0.66, 0.66, 0.64] },
  amara:  { name: 'AMARA', body: 'f', skin: 'skin-f2', hair: 0, hairTex: 'hair-ponytail01', eye: 'eye-brown', shirt: [0.60, 0.045, 0.03], trim: [0.85, 0.85, 0.84], pants: [0.018, 0.019, 0.022], belt: [0.8, 0.8, 0.8], cap: [0.012, 0.012, 0.013], brow: [0.02, 0.015, 0.01], shoe: [0.66, 0.66, 0.64], hairTint: [0.28, 0.24, 0.22] },
};

// Stance per kind of club: ball position towards the target, reach to the ball, grip-to-head length, spine bend, foot spread
const STANCE = {
  dr: { bx: 0.17, bz: 0.98, len: 1.045, hy: 0.86, hz: 0.42, bend: 31, feet: 0.27 }, wood: { bx: 0.10, bz: 0.87, len: 0.985, hy: 0.83, hz: 0.38, bend: 34, feet: 0.245 }, hybrid: { bx: 0.06, bz: 0.80, len: 0.92, hy: 0.81, hz: 0.36, bend: 36, feet: 0.23 },
  iron: { bx: 0.03, bz: 0.72, len: 0.86, hy: 0.79, hz: 0.345, bend: 38, feet: 0.21 }, wedge: { bx: 0.0, bz: 0.65, len: 0.81, hy: 0.76, hz: 0.33, bend: 40, feet: 0.17 }, putter: { bx: 0.06, bz: 0.52, len: 0.77, hy: 0.76, hz: 0.33, bend: 42, feet: 0.15 },
};
export const kindOf = (c) => c.putter ? 'putter' : c.id === 'dr' ? 'dr' : c.wood ? 'wood' : c.hybrid ? 'hybrid' : c.wedge ? 'wedge' : 'iron';

// Key poses: h hands, d shaft (hands to head), f clubface, then degrees: pelvis turn, chest turn, spine bend, side bend; pelvis shift x/y/z; right heel lift, head turn to the target
const KEYS = [
  { },                                                                                                                                                         // 0 address (from the stance)
  { h: [-0.30, 0.83, 0.33], d: [-0.99, 0.06, 0.12], f: [0, -0.28, 0.96], pt: -14, ct: -34, b: 0, s: 2, p: [-0.02, 0, 0], rh: 0, hd: 0 },                         // 1 shaft level
  { h: [-0.56, 1.16, 0.16], d: [-0.36, 0.90, -0.24], f: [-0.62, -0.10, 0.80], pt: -34, ct: -68, b: 0, s: 5, p: [-0.04, 0, 0], rh: 0, hd: -5 },                   // 2 lead arm level
  { h: [-0.36, 1.58, -0.12], d: [0.90, 0.16, -0.42], f: [0.18, 0.66, 0.72], pt: -46, ct: -95, b: 0, s: 7, p: [-0.045, 0, 0], rh: 0, hd: -8 },                    // 3 top
  { h: [-0.53, 1.22, 0.06], d: [-0.12, 0.76, -0.64], f: [-0.56, 0.32, 0.78], pt: -14, ct: -66, b: 0, s: 3, p: [0.03, -0.015, 0.01], rh: 2, hd: -6 },             // 4 lag
  { h: [-0.24, 0.88, 0.30], d: [-0.97, 0.18, -0.16], f: [-0.02, 0.0, 1], pt: 14, ct: -30, b: 0, s: -6, p: [0.06, -0.01, 0.02], rh: 8, hd: -3 },                   // 5 delivery
  { },                                                                                                                                                         // 6 impact (from the stance)
  { h: [0.42, 0.90, 0.36], d: [0.96, -0.12, 0.24], f: [-0.05, 0.10, -1], pt: 58, ct: 38, b: -4, s: -16, p: [0.10, 0.012, 0.03], rh: 32, hd: 6 },                  // 7 release
  { h: [0.58, 1.26, 0.10], d: [0.34, 0.90, -0.28], f: [0.62, -0.05, -0.78], pt: 78, ct: 76, b: -14, s: -12, p: [0.12, 0.022, 0.02], rh: 52, hd: 34 },             // 8 arms level
  { h: [0.27, 1.63, -0.25], d: [-0.62, -0.35, 0.70], f: [-0.375, 0.725, 0.573], pt: 92, ct: 108, b: -33, s: -6, p: [0.14, 0.03, 0.0], rh: 76, hd: 78 },             // 9 finish
];
export const TOP = 3, IMPACT = 6, FINISH = 9;

export class Golfer {
  constructor(base) { this.base = base; this.root = new THREE.Group(); this.k = 0; this.clubKind = 'dr'; this.putt = 0; this.t = 0; this.mood = null; this.look = new THREE.Vector3(8, 1.2, 0); this.clubs = {}; this.loader = new GLTFLoader(); this.tex = new Map(); }
  img(n, srgb = true) { if (!this.tex.has(n)) { const t = new THREE.TextureLoader().load(`${this.base}${n}.webp?v=${__V__}`); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; this.tex.set(n, t); } return this.tex.get(n); }

  async dress(id) {
    const L = LOOKS[id]; if (this.id === id) return; this.id = id; const g = await this.loader.loadAsync(`${this.base}golfer-${L.body}.glb?v=${__V__}`); if (this.body) this.root.remove(this.body); this.body = g.scene; this.root.add(this.body); this.body.scale.setScalar(L.body === 'm' ? 0.965 : 0.96); this.S = this.body.scale.x;
    this.J = {}; this.rest = {}; g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (o.isBone) { this.J[o.name] = o; } }); const inv = g.scene.matrixWorld.clone().invert(); for (const n in this.J) this.rest[n] = this.J[n].getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const std = (o, t = {}) => tame(new THREE.MeshStandardMaterial(o), t);
    const M = {
      skin: tame(new THREE.MeshPhysicalMaterial({ map: this.img(L.skin), roughness: 0.52, specularIntensity: 0.55, envMapIntensity: 0.9 }), { key: 'skin', patch: (s) => { s.fragmentShader = s.fragmentShader.replace('outgoingLight = haze', 'float wr = max(0., dot(normalize(vNormal), normalize((viewMatrix * vec4(uSunDir, 0.)).xyz)) * .5 + .5); outgoingLight += diffuseColor.rgb * uSunCol * vec3(.20, .045, .02) * wr * wr * (1. - wr) * 2.4 * shade(vWP, 1.);\noutgoingLight = haze'); } }),
      glove: std({ color: new THREE.Color(0.80, 0.80, 0.78), roughness: 0.62 }), eyes: std({ map: this.img(L.eye), roughness: 0.12 }), brows: std({ map: this.img(L.body === 'f' ? 'brow-f' : 'brow'), color: new THREE.Color(...L.brow), transparent: true, alphaTest: 0.12, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      cloth: std({ map: this.img(`golfer-${L.body}-cloth`, false), normalMap: this.img(`golfer-${L.body}-cloth-n`, false), roughness: 0.82, normalScale: new THREE.Vector2(1.1, 1.1) }, { key: 'cloth', patch: (s) => { const c = (a) => ({ value: new THREE.Color(...a) }); Object.assign(s.uniforms, { cS: c(L.shirt), cT: c(L.trim), cP: c(L.pants), cB: c(L.belt) }); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 cS, cT, cP, cB;').replace('#include <map_fragment>', 'vec3 q = texture2D(map, vMapUv).rgb; float pn = smoothstep(.45, .55, q.b), tr = smoothstep(.4, .6, q.g); vec3 cc = mix(mix(cS, cT, tr), mix(cP, cB, tr), pn); float dd = q.r * 2.; dd = mix(dd, 1. + (dd - 1.) * .75, step(.4, cc.g)); diffuseColor.rgb = cc * clamp(dd, .2, 1.5) + (1. - smoothstep(.0, .06, cc.g)) * .012 * dd;'); } }),
      shoes: std({ map: this.img('shoes', false), normalMap: this.img('shoes-n', false), roughness: 0.42 }, { key: 'shoes', patch: (s) => { s.uniforms.cS = { value: new THREE.Color(...L.shoe) }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 cS;').replace('#include <map_fragment>', 'vec3 q = texture2D(map, vMapUv).rgb; diffuseColor.rgb = mix(vec3(.62), cS, smoothstep(.2, .5, q.g)) * clamp(q.r * 2., .3, 1.4);'); } }),
      cap: std({ color: new THREE.Color(...L.cap), roughness: 0.8 }), peak: std({ color: new THREE.Color(...L.cap), roughness: 0.75, side: THREE.DoubleSide }), logo: std({ map: this.img('logo'), transparent: true, alphaTest: 0.5, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3 }),
    }; const lt = this.img('logo'); lt.wrapS = lt.wrapT = THREE.ClampToEdgeWrapping;
    const hair = std({ map: this.img(L.hairTex), color: new THREE.Color(...(L.hairTint || [1, 1, 1])), alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.55 });
    this.body.traverse((o) => { if (!o.isMesh) return; const n = o.name; if (n.startsWith('hair')) { if (n !== 'hair' + L.hair) { o.visible = false; return; } o.material = hair; } else o.material = M[n] || M.skin; o.frustumCulled = false; o.layers.enable(2); if (n === 'logo' || n === 'brows') { o.layers.disable(2); o.renderOrder = 2; } });
    this.body.visible = true; this.measure(); this.setClub(this.clubKind, true);
  }

  /** Facts of the skeleton at rest that the solver needs. */
  measure() {
    const r = this.rest, sub = (a, b) => a.clone().sub(b), n = (a) => a.normalize(); this.arm = {}; this.leg = {};
    for (const s of ['Left', 'Right']) {
      const sh = r[s + 'Arm'], el = r[s + 'ForeArm'], wr = r[s + 'Hand'], u = sub(el, sh), f = sub(wr, el), L1 = u.length(), L2 = f.length(); n(u); n(f); const hinge = n(u.clone().cross(f));
      const m1 = r[s + 'HandMiddle1'], i1 = r[s + 'HandIndex1'], p1 = r[s + 'HandPinky1'], hd = n(sub(m1, wr)), across = n(sub(i1, p1)); let palm = n(hd.clone().cross(across)); const thumb = n(sub(r[s + 'HandThumb3'], wr)); if (palm.dot(thumb) < 0) palm.negate(); // the thumb lies on the palm side
      across.addScaledVector(hd, -across.dot(hd)).normalize(); const grip = i1.clone().add(p1).multiplyScalar(0.5).sub(wr).addScaledVector(hd, 0.012).addScaledVector(palm, 0.030);
      this.arm[s] = { L1, L2, u, f, hinge, hd, across, palm, grip }; const hp = r[s + 'UpLeg'], kn = r[s + 'Leg'], an = r[s + 'Foot']; this.leg[s] = { L1: sub(kn, hp).length(), L2: sub(an, kn).length(), u: n(sub(kn, hp)), f: n(sub(an, kn)), an };
this.wrap(s);
    }
    this.hip = r.Hips.clone(); this.head0 = r.Head.clone();
  }
  /**
   * Closes a hand on the club. The grip runs diagonally over the fingers, from the first joint of the index finger to the heel of the hand;
   * every finger is then bent, joint by joint, until it lies on the surface of the grip, and the thumb is laid down the shaft.
   */
  wrap(s) {
    const r = this.rest, A = this.arm[s], left = s === 'Left', wr = r[s + 'Hand'], S = this.S, phi = (left ? 45 : 41) * D, a1 = A.across.clone().multiplyScalar(Math.cos(phi)).addScaledVector(A.hd, Math.sin(phi)).normalize(), n = A.palm;
    const mid = r[s + 'HandMiddle1'].clone().lerp(r[s + 'HandRing1'], 0.5), a0 = mid.addScaledVector(A.hd, left ? 0.006 : 0.013).addScaledVector(n, (left ? 0.0275 : 0.0265) / S); Object.assign(A, { a0: a0.clone().sub(wr), a1 });
    const off = (p) => { const v = p.clone().sub(a0); return v.addScaledVector(a1, -v.dot(a1)); }, rnd = seeded(left ? 5 : 9), gr = 0.0128 / S;
    const chain = (F) => { const P = [1, 2, 3].map((k) => r[`${s}Hand${F}${k}`]), t = this.J[`${s}Hand${F}3`].userData.tail; P.push(P[2].clone().add(t ? V(...t) : P[2].clone().sub(P[1]))); return P; };
    for (const F of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const P = chain(F), ax = P[1].clone().sub(P[0]).normalize().cross(n).normalize(), rho = gr + (F === 'Pinky' ? 0.0072 : 0.0084), lim = [[-5, 92], [8, 108], [4, 82]], pinkyOver = !left && F === 'Pinky' ? 0.014 : 0;
      const pts = (c) => { const q1 = new THREE.Quaternion().setFromAxisAngle(ax, c[0] * D), q2 = q1.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ax, c[1] * D)), q3 = q2.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ax, c[2] * D)); const b = P[1].clone().sub(P[0]).applyQuaternion(q1).add(P[0]), d = P[2].clone().sub(P[1]).applyQuaternion(q2).add(b), e = P[3].clone().sub(P[2]).applyQuaternion(q3).add(d); return [P[0], b, d, e]; };
      const cost = (c) => { const Q = pts(c); let e = 0; const seg = (i, w) => { for (const t of [0.25, 0.6, 0.95]) { const q = off(Q[i].clone().lerp(Q[i + 1], t)).length() - rho - pinkyOver; e += w * (q < 0 ? 3 : 1) * q * q * 1e4; } }; seg(0, 0.35); seg(1, 1); seg(2, 1.1); return e + 0.00002 * ((c[0] - 45) ** 2 + (c[1] - 60) ** 2 + (c[2] - 38) ** 2); };
      let best = [45, 62, 38], bc = cost(best); for (let st = 26; st > 0.4; st *= 0.72) for (let i = 0; i < 26; i++) { const c = best.map((v, k) => clamp(v + (rnd() + rnd() - 1) * st, ...lim[k])), e = cost(c); if (e < bc) { bc = e; best = c; } } for (let k = 1; k <= 3; k++) this.J[`${s}Hand${F}${k}`].userData.q = new THREE.Quaternion().setFromAxisAngle(ax, best[k - 1] * D);
    }
    { // thumb: down the shaft, on top, a touch to the palm side
      const P = chain('Thumb'), top = A.hd.clone().negate(); top.addScaledVector(a1, -top.dot(a1)).normalize(); const side = top.clone().multiplyScalar(left ? 0.86 : 0.80).addScaledVector(n, left ? 0.5 : 0.6).normalize(), rho = gr + 0.0094; const rv = (x, y, z) => { const l = Math.hypot(x, y, z); return l < 1e-6 ? new THREE.Quaternion() : new THREE.Quaternion().setFromAxisAngle(V(x / l, y / l, z / l), l); };
      const pts = (c) => { const q1 = rv(c[0], c[1], c[2]), q2 = q1.clone().multiply(rv(c[3], c[4], c[5])), q3 = q2.clone().multiply(rv(c[6], c[7], c[8])); const b = P[1].clone().sub(P[0]).applyQuaternion(q1).add(P[0]), d = P[2].clone().sub(P[1]).applyQuaternion(q2).add(b), e = P[3].clone().sub(P[2]).applyQuaternion(q3).add(d); return [P[0], b, d, e]; };
      const cost = (c) => { const Q = pts(c); let e = 0; for (const [i, t, w] of [[1, 0.6, 0.6], [1, 1, 1], [2, 0.5, 1.2], [2, 0.95, 1.2]]) { const o = off(Q[i].clone().lerp(Q[i + 1], t)), q = o.length() - rho; e += w * (q < 0 ? 3 : 1) * q * q * 1e4 + w * 0.6 * (1 - o.normalize().dot(side)); } const dir = Q[3].clone().sub(Q[1]).normalize(); e += 2.4 * (1 - dir.dot(a1)); return e + 0.35 * (c[0] ** 2 + c[1] ** 2 + c[2] ** 2) + 0.5 * (c[3] ** 2 + c[4] ** 2 + c[5] ** 2 + c[6] ** 2 + c[7] ** 2 + c[8] ** 2); };
      let best = Array(9).fill(0), bc = cost(best); for (let st = 0.5; st > 0.006; st *= 0.8) for (let i = 0; i < 90; i++) { const c = best.map((v) => clamp(v + (rnd() + rnd() - 1) * st, -1.1, 1.1)), e = cost(c); if (e < bc) { bc = e; best = c; } } for (let k = 1; k <= 3; k++) this.J[`${s}HandThumb${k}`].userData.q = rv(best[k * 3 - 3], best[k * 3 - 2], best[k * 3 - 1]);
    }
  }
  setClub(kind, force) { if (this.clubKind === kind && !force && this.club) return; this.clubKind = kind; if (this.club) this.root.remove(this.club); this.club = this.clubs[kind] ??= buildClub(kind, STANCE[kind].len); this.club.traverse((o) => { if (o.isMesh) o.layers.enable(2); }); this.root.add(this.club); }
  get stance() { return STANCE[this.clubKind]; }

  /** Key pose k as numbers, with address and impact taken from the stance. Putting rocks the shoulders instead. */
  key(i) {
    const S = this.stance, ball = V(S.bx, 0.02, S.bz), K = KEYS[i]; const adj = (S.hy - 0.79) * 0.6;
    if (i === 0 || i === 6) { const h = i ? V(S.bx + 0.05, S.hy + 0.02, S.hz + 0.02) : V(S.bx * 0.55 - 0.01, S.hy, S.hz), d = ball.clone().sub(h).normalize(); return { h, d, f: V(1, 0, 0), pt: i ? 40 : 0, ct: i ? 14 : 0, b: S.bend + (i ? -3 : 0), s: i ? -13 : -3, p: V(i ? 0.09 : 0, i ? 0.004 : 0, 0), rh: i ? 18 : 0, hd: 0 }; }
    const hh = V(...K.h); hh.y += adj; if (i === 1 || i === 5 || i === 7) hh.z += S.hz - 0.345; return { h: hh, d: V(...K.d), f: V(...K.f), pt: K.pt, ct: K.ct, b: S.bend + K.b, s: K.s, p: V(...K.p), rh: K.rh, hd: K.hd };
  }
  frame(d, f, out = new THREE.Quaternion()) { const y = d.clone().normalize(), z = f.clone().addScaledVector(y, -f.dot(y)).normalize(), x = y.clone().cross(z); return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
  /** Smooth pose at any point of the swing (Catmull-Rom through the keys). */
  pose(k) {
    if (this.poseKind !== this.clubKind) { this.poseKind = this.clubKind; this.K = KEYS.map((_, i) => { const q = this.key(i); q.q = this.frame(q.d, q.f); return q; }); for (let i = 1; i < this.K.length; i++) if (this.K[i].q.dot(this.K[i - 1].q) < 0) { const q = this.K[i].q; q.set(-q.x, -q.y, -q.z, -q.w); } }
    const K = this.K, i = clamp(Math.floor(k), 0, 8), t = clamp(k - i, 0, 1), a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(9, i + 2)], top = i === 3 || i + 1 === 3; const cr = (p, q, r, s) => { let m0 = (r - p) / 2, m1 = (s - q) / 2; if (i === 3 || i === 0) m0 = i === 3 ? 0 : (r - q) * 0.5; if (i + 1 === 3) m1 = 0; if (i + 1 === 9) m1 = 0; const t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * q + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * r + (t3 - t2) * m1; }; void top;
    const v = (n) => V(cr(a[n].x, b[n].x, c[n].x, d[n].x), cr(a[n].y, b[n].y, c[n].y, d[n].y), cr(a[n].z, b[n].z, c[n].z, d[n].z)), s = (n) => cr(a[n], b[n], c[n], d[n]); const q = new THREE.Quaternion(cr(a.q.x, b.q.x, c.q.x, d.q.x), cr(a.q.y, b.q.y, c.q.y, d.q.y), cr(a.q.z, b.q.z, c.q.z, d.q.z), cr(a.q.w, b.q.w, c.q.w, d.q.w)).normalize();
    return { h: v('h'), q, pt: s('pt'), ct: s('ct'), b: s('b'), s: s('s'), p: v('p'), rh: s('rh'), hd: s('hd') };
  }
  puttPose(a) { // a: -1 back .. 1 through; the whole triangle of arms and club rocks round the neck
    const S = this.stance, K = this.key(0), piv = V(0.02, 1.36, 0.16), ang = a * 0.34, c = Math.cos(ang), s = Math.sin(ang), rot = (v) => V(v.x * c - v.y * s, v.x * s + v.y * c, v.z), h = rot(K.h.clone().sub(piv)).add(piv), head = rot(V(S.bx, 0.02, S.bz).sub(piv)).add(piv); return { h, q: this.frame(head.sub(h), V(c, s, 0)), pt: a * 2, ct: a * 7, b: S.bend, s: -2 + a * 9, p: V(0, 0, 0), rh: 0, hd: a > 0.15 ? (a - 0.15) * 26 : 0 };
  }

  // ---- solving ----
  update(dt) {
    if (!this.body) return; this.t += dt; const J = this.J, r = this.rest, S = this.S; let P;
    if (this.mood) P = this.moodPose(); else if (this.clubKind === 'putter') P = this.puttPose(this.putt); else { P = this.pose(this.k); if (this.hold) { const h = this.hold.pose, t = ease(clamp(this.hold.t, 0, 1)); P = mixPose(h, P, t); } }
    const sc = 1 / S, br = Math.sin(this.t * 1.7) * 0.004 * (this.k < 0.02 || this.mood ? 1 : 0.2); const h = P.h.clone().multiplyScalar(sc), feet = this.stance.feet * sc;
    // pelvis
    const hipBend = (P.b * 0.52) * D, back = Math.sin(P.b * D) * 0.20; const Gp = quat(0, P.pt * D, 0).premultiply(quat(hipBend, 0, 0)).multiply(quat(0, 0, P.s * 0.25 * D)); const pel = V(P.p.x, this.hip.y - 0.040 - 0.030 * Math.min(1, P.b / 35) + P.p.y + br, -back + P.p.z + 0.02); if (this.ground) pel.y += Math.min(this.ground.Left, this.ground.Right, 0) / S * 0.8; this.set('Hips', Gp); J.Hips.position.copy(pel);
    // spine: turn round the bent spine, then bend
    const chest = quat(0, 0, P.s * D).premultiply(quat(0, P.ct * D, 0)).premultiply(quat(P.b * D, 0, 0)); const sl = (t) => Gp.clone().slerp(chest, t); this.set('Spine', sl(0.3)); this.set('Spine1', sl(0.65)); this.set('Spine2', chest);
    // head keeps looking at the ball, then up at the target
    const hq = quat(0, 0, -P.s * 0.1 * D); const look = quat((P.b * 0.35 + 16 * (1 - clamp(P.hd / 60, 0, 1)) - 4 * clamp(P.hd / 60, 0, 1)) * D, 0, 0).premultiply(quat(0, P.hd * D, 0)); const Gh = look.multiply(hq); if (this.mood) Gh.copy(this.moodHead()); this.set('Neck', chest.clone().slerp(Gh, 0.45)); this.set('Head', Gh);
    // club and hands
    const Q = P.q, y = V(0, 1, 0).applyQuaternion(Q), z = V(0, 0, 1).applyQuaternion(Q); this.club.position.copy(P.h); this.club.quaternion.copy(Q); this.club.visible = !this.noClub;
    this.body.updateMatrixWorld(true); const M = this.body.matrixWorld.clone().invert();
    const L = (s, at, palm) => {
      const A = this.arm[s], Gh2 = basis(A.a1, A.palm).invert().premultiply(basis(y, palm)); const wrist = at.clone().sub(A.a0.clone().applyQuaternion(Gh2)); const cl = s + 'Shoulder'; this.set(cl, this.G.Spine2); this.J[cl].updateMatrixWorld(true); let sh = this.J[s + 'Arm'].getWorldPosition(V(0, 0, 0)).applyMatrix4(M);
      // the shoulder blade reaches along when the arm alone is too short
      const cp = this.J[cl].getWorldPosition(V(0, 0, 0)).applyMatrix4(M), reach = A.L1 + A.L2 - 0.012, dd = wrist.distanceTo(sh); { const want = wrist.clone().sub(sh).normalize(), over = clamp((dd - reach * 0.93) * 2.2, 0, 0.42) + 0.10, a0 = sh.clone().sub(cp).normalize(), a1 = a0.clone().lerp(want, over).normalize(); this.set(cl, new THREE.Quaternion().setFromUnitVectors(a0, a1).multiply(this.G.Spine2)); this.J[cl].updateMatrixWorld(true); sh = this.J[s + 'Arm'].getWorldPosition(V(0, 0, 0)).applyMatrix4(M); }
      const to = wrist.clone().sub(sh), dist = clamp(to.length(), 0.12, reach); to.normalize(); const side = s === 'Left' ? 1 : -1, ch = V(side * 0.55, -1, s === 'Right' ? lerp(-0.25, 1.5, clamp((P.ct - 20) / 70, 0, 1)) : lerp(-0.25, 0.7, clamp((-P.ct - 30) / 60, 0, 1))).applyQuaternion(quat(0, P.ct * 0.8 * D, 0)); const pole = ch.addScaledVector(to, -ch.dot(to)).normalize(); const c1 = clamp((A.L1 * A.L1 + dist * dist - A.L2 * A.L2) / (2 * A.L1 * dist), -1, 1), s1 = Math.sqrt(1 - c1 * c1); const el = sh.clone().addScaledVector(to, c1 * A.L1).addScaledVector(pole, s1 * A.L1), u = el.clone().sub(sh).normalize(), wr = sh.clone().addScaledVector(to, dist), f = wr.clone().sub(el).normalize(); let hinge = u.clone().cross(f); if (hinge.lengthSq() < 1e-5) hinge = pole.clone().cross(to).negate(); hinge.normalize();
      const Gu = basis(A.u, A.hinge).invert().premultiply(basis(u, hinge)); let Gf = basis(A.f, A.hinge).invert().premultiply(basis(f, hinge)); const tw = twist(Gh2.clone().multiply(Gf.clone().invert()), f); Gf = new THREE.Quaternion().slerp(tw, 0.62).multiply(Gf); const tu = new THREE.Quaternion().slerp(twist(tw, u), 0.18); this.set(s + 'Arm', tu.multiply(Gu)); this.set(s + 'ForeArm', Gf); this.set(s + 'Hand', Gh2);
    };
    const gl = h, axis = y.clone(); if (!this.mood || this.moodHands === 2) { const x = V(1, 0, 0).applyQuaternion(Q), roll = (t) => z.clone().multiplyScalar(Math.cos(t * D)).addScaledVector(x, Math.sin(t * D)); L('Left', gl.clone(), roll(20).negate()); L('Right', gl.clone().addScaledVector(axis, 0.076), roll(this.clubKind === 'putter' ? 6 : 16)); } else this.moodArms(L);
    for (const s of ['Left', 'Right']) { const loose = s === 'Right' && this.mood && this.mood.type !== 'yes' ? 0.42 : 1; for (const F of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) for (let k = 1; k <= 3; k++) { const j = J[`${s}Hand${F}${k}`]; if (j && j.userData.q) j.quaternion.identity().slerp(j.userData.q, loose); } }
    // legs: feet stay on the ground, the right heel comes up as the weight goes through
    this.J.Hips.updateMatrixWorld(true);
    for (const s of ['Left', 'Right']) {
      const G = this.leg[s], side = s === 'Left' ? 1 : -1, toe = V(side * 0.32, 0, 1).normalize(); let foot = V(side * feet, G.an.y + (this.ground ? this.ground[s] / S : 0), -0.05), Gft = quat(0, side * 14 * D, 0);
      if (s === 'Right' && P.rh > 0) { const a = P.rh * D, piv = V(-feet + 0.03, 0.015, 0.10), turn = quat(0, clamp(P.pt, 0, 95) * 0.72 * D * clamp(P.rh / 60, 0, 1), 0), R2 = turn.clone().multiply(quat(a, 0, 0)); Gft = R2.multiply(quat(0, -14 * D, 0)); foot = foot.sub(piv).applyQuaternion(Gft.clone().multiply(quat(0, 14 * D, 0))).add(piv); foot.x += 0.05 * clamp(P.rh / 76, 0, 1); toe.applyQuaternion(turn); }
      if (s === 'Left' && P.pt > 20) { const e = clamp((P.pt - 20) / 70, 0, 1) * 22 * D; Gft.premultiply(quat(0, e, 0)); toe.applyQuaternion(quat(0, e, 0)); }
      const hp = this.J[s + 'UpLeg'].getWorldPosition(V(0, 0, 0)).applyMatrix4(M), to = foot.clone().sub(hp), dist = clamp(to.length(), 0.2, G.L1 + G.L2 - 0.004); to.normalize(); const pole = toe.clone().addScaledVector(V(0, 0, 1).applyQuaternion(Gp), 0.35).normalize(); pole.addScaledVector(to, -pole.dot(to)).normalize(); const c1 = clamp((G.L1 * G.L1 + dist * dist - G.L2 * G.L2) / (2 * G.L1 * dist), -1, 1), s1 = Math.sqrt(1 - c1 * c1), kn = hp.clone().addScaledVector(to, c1 * G.L1).addScaledVector(pole, s1 * G.L1), u = kn.clone().sub(hp).normalize(), f = foot.clone().sub(kn).normalize(); const F0 = V(0, 0, 1); this.set(s + 'UpLeg', basis(G.u, F0).invert().premultiply(basis(u, pole))); this.set(s + 'Leg', basis(G.f, F0).invert().premultiply(basis(f, pole))); this.set(s + 'Foot', Gft); const tb = J[s + 'ToeBase']; if (tb) { this.G[s + 'ToeBase'] = Gft; tb.quaternion.setFromAxisAngle(V(1, 0, 0), s === 'Right' ? -clamp(P.rh, 0, 62) * 0.8 * D : 0); }
    }
    this.body.updateMatrixWorld(true);
  }
  set(n, G) { this.G ??= {}; const j = this.J[n], p = j.parent && j.parent.isBone ? this.G[j.parent.name] : null; this.G[n] = G.clone(); j.quaternion.copy(p ? p.clone().invert().multiply(G) : G); }

  // ---- between shots ----
  moodPose() { const t = this.t - this.mood.t0, S = this.stance, k = ease(clamp(t / 0.5, 0, 1)); return { h: V(0.33, 0.80, 0.16), q: this.frame(V(0.05, -1, 0.10), V(1, 0, 0)), pt: this.mood.turn * 0.7 * k, ct: this.mood.turn * k, b: lerp(S.bend * 0.4, this.mood.type === 'sad' ? 12 : 3, k), s: 0, p: V(0, 0.04, 0.0), rh: 0, hd: 0 }; }
  moodHead() { const t = this.t - this.mood.t0, k = ease(clamp(t / 0.6, 0, 1)), m = this.mood; return quat((m.type === 'sad' ? 26 * k : m.type === 'yes' ? -6 * k : 2) * D, 0, 0).premultiply(quat(0, (m.turn + (m.type === 'sad' ? Math.sin(t * 5) * 9 * Math.exp(-t * 0.8) : 0)) * D * k, 0)); }
  moodArms(L) {
    const t = this.t - this.mood.t0, y = quat(0, this.mood.turn * D * ease(clamp(t / 0.5, 0, 1)), 0), at = (v) => v.applyQuaternion(y); const m = this.mood.type; // club in the left hand, the right hand speaks
    const cl = at(V(0.36, (this.stance.len + 0.012) / this.S * 0.985, 0.12)), Q = this.frame(at(V(0.12, -1, 0.10)), at(V(0, 0, 1))); this.club.quaternion.copy(Q); this.club.position.copy(cl.clone().multiplyScalar(this.S)); const yy = V(0, 1, 0).applyQuaternion(Q), save = this.gripY; void save;
    L.call ? 0 : 0; this.oneArm(L, 'Left', cl, at(V(-1, 0, 0.1)), yy); let hand, palm, dir; if (m === 'yes') { const p = ease(clamp((t - 0.15) / 0.28, 0, 1)), pump = Math.max(0, Math.sin((t - 0.4) * 9)) * Math.exp(-(t - 0.4) * 2.2) * (t > 0.4 ? 1 : 0); hand = at(V(-0.34, lerp(0.95, 1.52, p) - pump * 0.16, lerp(0.1, 0.30, p))); palm = at(V(0.9, 0.1, -0.35)); dir = at(V(-0.1, 0.25, -1)); } else { hand = at(V(-0.36, 0.84, 0.06)); palm = at(V(1, 0, 0)); dir = at(V(0, 0.2, 1)); } this.oneArm(L, 'Right', hand, palm, dir);
  }
  oneArm(L, s, at, palm, along) { const yb = this._y; void yb; const A = this.arm[s], keep = A.across.clone(); void keep; this.free(s, at, palm, along); }
  free(s, at, palm, along) { // one hand anywhere: `along` runs from the little finger to the index finger
    const A = this.arm[s], club = s === 'Left', M = this.body.matrixWorld.clone().invert(), G = basis(club ? A.a1 : A.across, A.palm).invert().premultiply(basis(along.clone().normalize(), palm.clone().normalize())), wrist = at.clone().sub((club ? A.a0 : A.grip).clone().applyQuaternion(G)); this.set(s + 'Shoulder', this.G.Spine2); this.J[s + 'Shoulder'].updateMatrixWorld(true); const sh = this.J[s + 'Arm'].getWorldPosition(V(0, 0, 0)).applyMatrix4(M), to = wrist.clone().sub(sh), dist = clamp(to.length(), 0.12, A.L1 + A.L2 - 0.012); to.normalize(); const side = s === 'Left' ? 1 : -1, pole = V(side * 0.7, -1, -0.7); pole.addScaledVector(to, -pole.dot(to)).normalize(); const c1 = clamp((A.L1 * A.L1 + dist * dist - A.L2 * A.L2) / (2 * A.L1 * dist), -1, 1), s1 = Math.sqrt(1 - c1 * c1), el = sh.clone().addScaledVector(to, c1 * A.L1).addScaledVector(pole, s1 * A.L1), u = el.clone().sub(sh).normalize(), f = sh.clone().addScaledVector(to, dist).sub(el).normalize(), hinge = u.clone().cross(f).normalize(); let Gf = basis(A.f, A.hinge).invert().premultiply(basis(f, hinge)); const tw = twist(G.clone().multiply(Gf.clone().invert()), f); Gf = new THREE.Quaternion().slerp(tw, 0.6).multiply(Gf); this.set(s + 'Arm', basis(A.u, A.hinge).invert().premultiply(basis(u, hinge))); this.set(s + 'ForeArm', Gf); this.set(s + 'Hand', G);
  }
  feel(type, turn = 60) { this.mood = type ? { type, t0: this.t, turn } : null; }
  /** Freezes the pose the backswing reached, so a half swing starts down from exactly there. */
  grab() { this.hold = { pose: this.pose(this.k), t: 0 }; }
  /** Puts the golfer at a ball: aim is the start line, h(x, z) the ground. */
  stand(x, z, aim, h) {
    const st = this.stance, a = Math.PI / 2 - aim, c = Math.cos(a), s = Math.sin(a), at = (lx, lz) => [x + (lx - st.bx) * c + (lz - st.bz) * s, z - (lx - st.bx) * s + (lz - st.bz) * c], y = h(x, z), o = at(0, 0); this.root.position.set(o[0], y, o[1]); this.root.rotation.y = a; const l = at(st.feet, 0), r = at(-st.feet, 0), lim = (v) => clamp(v, -0.22, 0.22); this.ground = { Left: lim(h(...l) - y), Right: lim(h(...r) - y) }; this.root.updateMatrixWorld(true);
  }
  headWorld(out) { return out.set(0, this.stance.len, 0).applyQuaternion(this.club.quaternion).add(this.club.position).applyMatrix4(this.root.matrixWorld); }
}
function mixPose(a, b, t) { return { h: a.h.clone().lerp(b.h, t), q: a.q.clone().slerp(b.q, t), p: a.p.clone().lerp(b.p, t), ...Object.fromEntries(['pt', 'ct', 'b', 's', 'rh', 'hd'].map((k) => [k, lerp(a[k], b[k], t)])) }; }
const seeded = (a) => () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
const quat = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
function basis(a, b) { const y = a.clone().normalize(), z = b.clone().addScaledVector(y, -b.dot(y)).normalize(), x = y.clone().cross(z); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
/** The part of a rotation that spins round an axis. */
function twist(q, a) { const d = q.x * a.x + q.y * a.y + q.z * a.z, t = new THREE.Quaternion(a.x * d, a.y * d, a.z * d, q.w); if (t.lengthSq() < 1e-8) return new THREE.Quaternion(); t.normalize(); if (t.w < 0) t.set(-t.x, -t.y, -t.z, -t.w); return t; }
