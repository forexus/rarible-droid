// The camera: follows the fight from the side or over the shoulder, cuts to shots, leans in on big punches and shakes when they land.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export class Director {
  constructor(cam) { this.cam = cam; this.p = V(4, 1.4, 0); this.l = V(0, 1, 0); this.f = 32; this.ang = 0; this.mid = V(); this.D = 4; this.sep = 1.2; this.tr = 0; this.lean = 0; this.t = 0; this.shift = 0; this.want = 0; this.mode = 'fight'; this.pref = 'auto'; this.bend = 0; }
  get upright() { return this.cam.aspect < 0.95; }
  get back() { return this.pref === 'auto' ? this.upright : this.pref === 'back'; }
  hit(k) { this.tr = Math.min(1, this.tr + k); } push(k) { this.lean = Math.max(this.lean, k); }
  /** A move from one framing to another: { p, l, f } → { p, l, f }. */
  shot(a, b, d = 3, o = {}) { this.mode = 'shot'; this.s = { a, b, d, t: 0, ...o }; if (o.follow) this.s.o = { x: o.follow.x, z: o.follow.z }; }
  orbit(o) { this.mode = 'orbit'; this.o = { a: 0, w: 0.25, r: 2.4, h: 0.8, y: 0.4, f: 34, ...o }; }
  fight(cut) { this.mode = 'fight'; if (cut) this.cut = 1; }
  update(dt, me, op, U) {
    this.t += dt; const k = (w) => 1 - Math.exp(-dt * w), c = this.cam, up = this.upright; let p = this.p, l = this.l, f = this.f; this.want = 0;
    const dx = op.x - me.x, dz = op.z - me.z, d = Math.hypot(dx, dz) || 1e-3, a = Math.atan2(dx, dz), hard = this.cut; this.ang = hard ? a : this.ang + clamp(wrap(a - this.ang), -1.2, 1.2) * k(this.back ? 5.5 : 3.4); this.sep += (d - this.sep) * (hard ? 1 : k(3.5)); this.mid.lerp(V((me.x + op.x) / 2, 0, (me.z + op.z) / 2), hard ? 1 : k(7)); this.lean *= Math.exp(-dt * 3.4); this.bend += (((this.edge || 0)) - this.bend) * k(3);
    if (this.mode === 'fight') {
      const s = Math.sin(this.ang), q = Math.cos(this.ang);
      if (!this.back) { f = up ? 40 : 30; const th = Math.tan(f * Math.PI / 360), hv = lerp(2.02, 2.34, clamp((this.sep - 0.75) / 1.5, 0, 1)), hw = this.sep / 2 + 0.62; let D = Math.max(hv / 2 / th, hw / (th * c.aspect)); D *= 1 - this.lean * 0.16; this.D += (D - this.D) * (hard ? 1 : k(5)); p = V(this.mid.x - q * this.D, 1.36, this.mid.z + s * this.D); l = V(this.mid.x, up ? 1.0 : 1.12, this.mid.z); const R = Math.max(Math.abs(p.x), Math.abs(p.z)); if (R > 5.55) { const e = 5.55 / R, o = p.clone(); p.x *= e; p.z *= e; f *= clamp(o.distanceTo(l) / p.distanceTo(l), 1, 1.35); } this.want = up ? 0.26 : 0.02; }
      else { const h = (me.k || 1), D = (up ? 1.62 : 1.80) + this.sep * 0.08 - this.lean * 0.20, o = up ? 0.66 : 0.62; f = up ? 56 : 42; const mx = me.x + (this.mid.x - me.x) * 0.10, mz = me.z + (this.mid.z - me.z) * 0.10; p = V(mx - s * D - q * o, (up ? 2.16 : 1.98) * h, mz - q * D + s * o); l = V(mx + s * (this.sep * 0.62) + q * 0.02, up ? 1.10 : 1.17, mz + q * (this.sep * 0.62) - s * 0.02); this.want = up ? 0.20 : 0.0; if (!hard) { p.lerp(this.p, 1 - k(16)); l.lerp(this.l, 1 - k(14)); } }
    } else if (this.mode === 'shot') { const S = this.s; S.t += dt; const e = S.lin ? clamp(S.t / S.d, 0, 1) : ease(S.t / S.d); p = V(...S.a.p).lerp(V(...S.b.p), e); l = V(...S.a.l).lerp(V(...S.b.l), e); f = lerp(S.a.f, S.b.f, e); if (S.o) { const m = V(S.follow.x - S.o.x, 0, S.follow.z - S.o.z); p.add(m); l.add(m); } if (up) f = Math.min(74, f * 1.42); this.want = S.shift ?? 0; }
    else { const o = this.o; o.a += o.w * dt; const g = o.at || this.mid, r = o.r * (up ? 1.12 : 1); if (o.y1 !== undefined) { o.w1 = (o.w1 || 0) + dt; if (o.w1 > 1.0) { o.y += (o.y1 - o.y) * k(1.5); if (o.h1) o.h += (o.h1 - o.h) * k(1.0); } } p = V(g.x + Math.sin(o.a) * r, o.h, g.z + Math.cos(o.a) * r); l = V(g.x, o.y, g.z); f = up ? Math.min(74, o.f * 1.4) : o.f; this.want = o.shift ?? 0; }
    this.p.copy(p); this.l.copy(l); this.f = f; this.shift += (this.want - this.shift) * (hard ? 1 : k(6)); this.cut = 0; this.sx = (this.sx || 0) + ((this.sxT || 0) - (this.sx || 0)) * k(6);
    // hand-held life, and the shake of a landed punch
    this.tr = Math.max(0, this.tr - dt * 2.1); const t = this.t, q2 = this.tr * this.tr, n = (a, b) => Math.sin(t * a + b) * 0.6 + Math.sin(t * a * 2.3 + b * 3) * 0.4; c.position.copy(p).add(V(n(0.9, 1) * 0.012 + n(41, 2) * 0.05 * q2, n(1.1, 4) * 0.010 + n(47, 5) * 0.05 * q2, n(0.8, 7) * 0.012 + n(38, 1) * 0.05 * q2)); c.position.y = Math.max(0.16, c.position.y); c.lookAt(l.x + n(43, 3) * 0.022 * q2, l.y + n(37, 9) * 0.03 * q2, l.z + n(39, 6) * 0.022 * q2); c.rotateZ(n(33, 2) * 0.028 * q2 + (this.roll || 0)); c.fov = f; c.updateProjectionMatrix(); if (Math.abs(this.shift) > 0.001 || this.sx) { c.projectionMatrix.elements[9] = -this.shift; c.projectionMatrix.elements[8] = -(this.sx || 0); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
  }
}
