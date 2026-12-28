// The skeleton at rest and the solver that puts hands and feet where the boxing wants them.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), D = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const E = new THREE.Euler(), M = new THREE.Matrix4(), a1 = V(), a2 = V(), a3 = V(), q1 = Q(), q2 = Q();
export const eul = (x, y, z, o = Q()) => o.setFromEuler(E.set(x * D, y * D, z * D, 'YXZ'));
/** Rotation whose y axis is d and whose z axis leans to b. */
export function basis(d, b, o = Q()) { const y = a1.copy(d).normalize(), x = a2.crossVectors(y, b).normalize(), z = a3.crossVectors(x, y); return o.setFromRotationMatrix(M.makeBasis(x, y, z)); }
export class Rig {
  constructor(own, f) {
    const h = own._; this.names = h.names; this.parent = h.parent; const n = this.names.length, a = own.J; this.J = [...Array(n)].map((_, i) => V(a[i * 3], a[i * 3 + 1], a[i * 3 + 2])); this.mid = { Left: V(...a.slice(n * 3, n * 3 + 3)), Right: V(...a.slice(n * 3 + 3, n * 3 + 6)) }; this.ix = Object.fromEntries(this.names.map((q, i) => [q, i])); this.k = f.h / 180; this._q = Q(); this.gs = this.k;
    this.G = this.J.map(() => Q()); this.P = this.J.map((j) => j.clone()); const H = own.H, I = this.ix, J = this.J; this.hc = V(H[0], H[1], H[2]).sub(J[I.Head]); this.mouth = V(H[3], H[4], H[5]).sub(J[I.Head]); this.off = J.map((j, i) => (this.parent[i] < 0 ? V() : j.clone().sub(J[this.parent[i]])));
    let lo = 0; const sp = own['shoe/P']; for (let i = 1; i < sp.length; i += 3) lo = Math.min(lo, sp[i] / 24000 + 1); this.sole = -lo; this.handRest = {}; this.A = {}; this.F = {};
    for (const s of ['Left', 'Right']) {
      const y = this.mid[s].clone().sub(J[I[s + 'Hand']]).normalize(), z = V(0, 1, 0.3); this.handRest[s] = basis(y, z); const S = J[I[s + 'Arm']], L = J[I[s + 'ForeArm']], W = J[I[s + 'Hand']], a0 = L.clone().sub(S), b0 = W.clone().sub(L), n0 = V().crossVectors(a0, b0).normalize(); this.A[s] = { L1: a0.length(), L2: b0.length(), a0: a0.clone().normalize(), b0: b0.clone().normalize(), n0, qa: basis(a0, n0).invert(), qb: basis(b0, n0).invert(), qh: this.handRest[s].clone().invert(), sh: I[s + 'Shoulder'], a: I[s + 'Arm'], f: I[s + 'ForeArm'], h: I[s + 'Hand'], ar: I[s + 'ArmRoll'], fr: I[s + 'ForeArmRoll'], e: I[s + 'Elbow'] };
      const h = J[I[s + 'UpLeg']], k = J[I[s + 'Leg']], c = J[I[s + 'Foot']], t = J[I[s + 'ToeBase']], u0 = k.clone().sub(h), v0 = c.clone().sub(k), yw = Math.atan2(t.x - c.x, t.z - c.z), p0 = V(Math.sin(yw) * 0.5, 0, 1), m0 = V().crossVectors(p0, u0).normalize(); this.F[s] = { L1: u0.length(), L2: v0.length(), qa: basis(u0, m0).invert(), qb: basis(v0, m0).invert(), yw, ball: V(t.x - c.x, 0, t.z - c.z).length(), ay: c.y, ty: t.y, u: I[s + 'UpLeg'], l: I[s + 'Leg'], f: I[s + 'Foot'], t: I[s + 'ToeBase'], n: I[s + 'Knee'], hip: h.clone().sub(J[I.Hips]) };
    }
    this.hipY = J[I.Hips].y; this.top = H[9];
  }
  fk(i) { const p = this.parent[i]; this.P[i].copy(this.off[i]).applyQuaternion(this.G[p]).add(this.P[p]); }
  /** Model space: he faces +z, his left is +x. o: pelvis (px,py,pz), degrees for pelvis/chest/head, two arms and two feet. */
  solve(o) {
    const I = this.ix, G = this.G, k = this.k; G[0].copy(eul(o.pp, o.py, o.pr, q1)); this.P[0].set(o.x * k, this.hipY + this.sole - o.dy * k, o.z * k); const ch = eul(o.cp, o.cy, o.cr, q2).clone(), hd = eul(o.hp, o.hy, o.hr).clone();
    for (const [n, t] of [['Spine', 0.25], ['Spine1', 0.62], ['Spine2', 1]]) { const i = I[n]; this.fk(i); G[i].copy(G[0]).slerp(ch, t); } this.fk(I.Neck); G[I.Neck].copy(ch).slerp(hd, 0.45); this.fk(I.Head); G[I.Head].copy(hd);
    for (const s of ['Left', 'Right']) this.arm(s, o[s], ch); for (const s of ['Left', 'Right']) this.leg(s, o['f' + s]);
  }
  /** h.p is the middle of the glove. The glove sits on the forearm, so forearm and glove are one bone for the solver: a wrist never folds. h.b: where the back of the hand looks, h.e: where the elbow goes. */
  arm(s, h, ch) {
    const A = this.A[s], G = this.G, P = this.P, sg = s === 'Left' ? 1 : -1; this.fk(A.sh); G[A.sh].copy(ch).multiply(eul(0, -sg * h.cf, sg * h.cu, q1)); this.fk(A.a); this.reach(s, h.p, h.e, h.b);
  }
  /** Shoulder joint is placed; puts the glove on p with the elbow towards e. */
  reach(s, p0, e0, b0) {
    const A = this.A[s], G = this.G, P = this.P, S = P[A.a], Lg = A.L2 + 0.082 * this.gs, to = V().copy(p0).sub(S); let L = to.length(); L = clamp(L, Math.abs(A.L1 - Lg) + 0.07 * this.k, (A.L1 + Lg) * 0.995); to.normalize();
    const e = Math.acos(clamp((A.L1 * A.L1 + L * L - Lg * Lg) / (2 * A.L1 * L), -1, 1)), p = V().copy(e0).addScaledVector(to, -e0.dot(to)); if (p.lengthSq() < 1e-6) p.set(0, -1, 0).addScaledVector(to, to.y); p.normalize(); const el = S.clone().addScaledVector(to, Math.cos(e) * A.L1).addScaledVector(p, Math.sin(e) * A.L1), a = el.clone().sub(S).normalize(), gl = S.clone().addScaledVector(to, L), b = gl.sub(el).normalize(), n = V().crossVectors(p, to).normalize(), W = el.clone().addScaledVector(b, A.L2);
    G[A.a].copy(basis(a, n)).multiply(A.qa); P[A.f].copy(el); G[A.f].copy(basis(b, n)).multiply(A.qb); P[A.h].copy(W); const bk = V().copy(b0).addScaledVector(b, -b0.dot(b)); if (bk.lengthSq() < 0.02) bk.copy(p); G[A.h].copy(basis(b, bk, Q())).multiply(A.qh); this.rolls(s, a);
  }
  /** The bones in between: half of the twist of the hand goes into the forearm, the shoulder does not wring, the elbow turns half way. */
  rolls(s, a) {
    const A = this.A[s], G = this.G, P = this.P, r = q1.copy(G[A.f]).invert().multiply(G[A.h]); let tw = 2 * Math.atan2(r.x * A.b0.x + r.y * A.b0.y + r.z * A.b0.z, r.w); if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI; P[A.fr].copy(P[A.f]); G[A.fr].copy(G[A.f]).multiply(q2.setFromAxisAngle(A.b0, clamp(tw, -1.9, 1.9)));
    const l = a.clone().applyQuaternion(q1.copy(G[A.sh]).invert()); P[A.ar].copy(P[A.a]); G[A.ar].copy(G[A.sh]).multiply(q2.setFromUnitVectors(A.a0, l)); P[A.e].copy(P[A.f]); G[A.e].copy(G[A.a]).slerp(G[A.f], 0.5);
  }
  /** f: ball of the foot on the canvas (x,y,z), yaw, heel lift in degrees, knee turn. */
  leg(s, f) {
    const F = this.F[s], G = this.G, P = this.P; this.fk(F.u); const y = f.yaw * D, ql = f.lift * D, c = Math.cos(ql), n = Math.sin(ql), up = F.ay + this.sole - 0.012, bk = F.ball, ay = up * c + bk * n, az = -bk * c + up * n, T = V(f.x + Math.sin(y) * az, f.y + ay, f.z + Math.cos(y) * az), S = P[F.u], to = T.clone().sub(S); let L = to.length(); const mx = (F.L1 + F.L2) * 0.997; if (L > mx) { T.copy(S).addScaledVector(to, mx / L); L = mx; } to.normalize();
    const e = Math.acos(clamp((F.L1 * F.L1 + L * L - F.L2 * F.L2) / (2 * F.L1 * L), -1, 1)), ky = y + (f.knee || 0) * D, p = V(Math.sin(ky), 0.12, Math.cos(ky)); p.addScaledVector(to, -p.dot(to)).normalize(); const kn = S.clone().addScaledVector(to, Math.cos(e) * F.L1).addScaledVector(p, Math.sin(e) * F.L1), m = V().crossVectors(p, to).normalize();
    G[F.u].copy(basis(kn.clone().sub(S), m)).multiply(F.qa); P[F.l].copy(kn); G[F.l].copy(basis(T.clone().sub(kn), m)).multiply(F.qb); P[F.n].copy(kn); G[F.n].copy(G[F.u]).slerp(G[F.l], 0.5); P[F.f].copy(T); G[F.f].copy(eul(0, f.yaw - F.yw / D, 0)).multiply(this.fx(F, f.lift)); this.fk(F.t); G[F.t].copy(eul(0, f.yaw - F.yw / D, 0)).multiply(this.fx(F, Math.max(0, f.lift * 0.12 - (f.air || 0))));
  }
  fx(F, a) { return q2.setFromAxisAngle(V(Math.cos(F.yw), 0, -Math.sin(F.yw)), a * D); }
  /** Model-space point of the head: 0 centre, 1 mouth. */
  head(o = V()) { return o.copy(this.hc).applyQuaternion(this.G[this.ix.Head]).add(this.P[this.ix.Head]); }
  glove(s, o = V()) { const A = this.A[s]; return o.set(0, 0.082 * this.gs, 0).applyQuaternion(this.handRest[s]).applyQuaternion(this.G[A.h]).add(this.P[A.h]); }
}
