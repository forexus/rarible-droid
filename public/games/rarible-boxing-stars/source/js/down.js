// On the canvas: a recorded fall, a man lying there breathing, and a recorded way back to his feet, fitted to this fighter and this ring.
import * as THREE from 'three'; import { Clip, lie } from './motion.js'; import { basis } from './pose.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), UP = V(0, 1, 0), q0 = new THREE.Quaternion();
// what may touch the floor, and how thick it is there
const PAD = [['Hips', 0.108], ['Spine1', 0.115], ['Spine2', 0.125], ['LeftUpLeg', 0.09], ['RightUpLeg', 0.09], ['LeftLeg', 0.062], ['RightLeg', 0.062], ['LeftFoot', 0.06], ['RightFoot', 0.06], ['LeftToeBase', 0.028], ['RightToeBase', 0.028]], CORE = ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];
export class Down {
  constructor(an, kind, mir) { this.an = an; this.R = an.R; this.kind = kind; this.mir = mir; this.clip = new Clip(kind, an.R, mir); this.t = 0; this.rev = kind !== 'back'; this.dur = this.rev ? 1.12 : 1.0; this.yaw = an.yaw; this.x = an.pos.x; this.z = an.pos.z; this.from = this.shot(an.M); this.end = this.clip.root(this.rev ? 0 : this.clip.len, V()); this.up = 0; this.shift = V(); }
  /** The pose of this moment, in the world. */
  shot(M) { const R = this.R, q = M ? q0.setFromRotationMatrix(M).clone() : null; return { G: R.G.map((g) => (q ? q.clone().multiply(g) : g.clone())), p: M ? R.P[0].clone().applyMatrix4(M) : R.P[0].clone() }; }
  /** Returns 0 while the recording has the body, up to 1 when he stands by himself again. */
  step(dt, F, O) {
    const R = this.R, c = this.clip; this.t += dt; let yaw = this.yaw, tau, w = ease(this.t / 0.24), out = 0; const p = V(), S = Math.sin, C = Math.cos;
    if (!this.up) { const u = clamp(this.t / this.dur, 0, 1); tau = this.rev ? c.len * (1 - u ** 1.45) : c.len * Math.min(1, u ** 1.1); c.root(tau, p); const k = ease(u) * 0.85; p.x -= this.end.x * k; p.z -= this.end.z * k; this.x = F.x; this.z = F.z; if (!this.hit && u > (this.rev ? 0.86 : 0.70)) { this.hit = 1; this.an.onThud?.('pel', 5); } if (!this.hit2 && u > 0.99) { this.hit2 = 1; this.an.onThud?.('head', 2.4); } }
    else { const u = clamp(this.t / this.up, 0, 1); tau = c.len * (u * 0.9 + 0.1 * ease(u)); c.root(tau, p); if (O) { const a = Math.atan2(O.pos.x - this.x, O.pos.z - this.z); yaw += wrap(a - this.yaw) * ease((u - 0.42) / 0.5); } const k = ease(u); F.x = this.x + (this.tx - this.x) * k; F.z = this.z + (this.tz - this.z) * k; F.yaw = yaw; w = ease(this.t / 0.42); out = ease((u - 0.84) / 0.16); this.x0 = F.x; this.z0 = F.z; }
    const X = this.up ? this.x0 : this.x, Z = this.up ? this.z0 : this.z, r = V(X + C(yaw) * p.x + S(yaw) * p.z, p.y, Z - S(yaw) * p.x + C(yaw) * p.z); c.pose(tau, yaw); const G = R.G, I = R.ix; G[I.LeftShoulder].copy(G[I.Spine2]); G[I.RightShoulder].copy(G[I.Spine2]);
    if (!this.up && this.t > this.dur) { const b = S(this.t * 2.3) * 0.012; q0.setFromAxisAngle(V(C(yaw), 0, -S(yaw)), b); for (const n of ['Spine1', 'Spine2']) G[I[n]].premultiply(q0); } // still breathing
    if (w < 1) { for (const n of CORE.concat('Hips')) { const i = I[n]; G[i].copy(q0.copy(this.from.G[i]).slerp(G[i], w)); } r.lerpVectors(this.from.p, r, w); }
    R.P[0].copy(r); this.fk(); this.ground(this.up ? 1 - out : Math.min(1, this.t / 0.2)); return out;
  }
  fk() { const R = this.R; for (const n of CORE) R.fk(R.ix[n]); for (const s of ['Left', 'Right']) this.arm(s); for (const s of ['Left', 'Right']) { const F = R.F[s]; R.P[F.n].copy(R.P[F.l]); R.G[F.n].copy(R.G[F.u]).slerp(R.G[F.l], 0.5); } }
  /** The hand of the recording is a bare one; the glove goes on in line with the forearm. */
  arm(s) { const R = this.R, A = R.A[s], d = R.P[A.h].clone().sub(R.P[A.f]).normalize(), b = V(0, 0, 1).applyQuaternion(R.handRest[s]).applyQuaternion(R.G[A.f]); b.addScaledVector(d, -b.dot(d)); R.G[A.h].copy(basis(d, b)).multiply(A.qh); R.rolls(s, R.P[A.f].clone().sub(R.P[A.a]).normalize()); }
  /** Lifts or lowers the whole man until the lowest part just touches, keeps him inside the ropes, and lays the gloves on the floor instead of in it. */
  ground(w) {
    const R = this.R, P = R.P, I = R.ix, k = R.k; let lo = 9; for (const [n, r] of PAD) lo = Math.min(lo, P[I[n]].y - r * k); const h = R.head(V()); lo = Math.min(lo, h.y - 0.098 * k); let sx = 0, sz = 0; for (const q of [h, P[0], P[I.LeftFoot], P[I.RightFoot]]) { const lx = 2.78; if (q.x > lx) sx = Math.min(sx, lx - q.x); if (q.x < -lx) sx = Math.max(sx, -lx - q.x); if (q.z > lx) sz = Math.min(sz, lx - q.z); if (q.z < -lx) sz = Math.max(sz, -lx - q.z); } this.shift.lerp(V(sx, 0, sz), 0.35); P[0].y -= lo * w; P[0].x += this.shift.x * w; P[0].z += this.shift.z * w; this.fk();
    for (const s of ['Left', 'Right']) { const A = R.A[s], g = R.glove(s, V()), r = 0.088 * k, el = P[A.f]; if (g.y < r || el.y < 0.05 * k) { const e = el.clone().sub(P[A.a].clone().add(g).multiplyScalar(0.5)); g.y = Math.max(g.y, r); const b = V(0, 0, 1).applyQuaternion(R.handRest[s]).applyQuaternion(R.G[A.h]); for (let i = 0; i < 5; i++) { R.reach(s, g, e, b); if (P[A.f].y >= 0.048 * k) break; e.normalize(); e.y += 0.5; } } }
  }
  /** From lying to standing: the recording is laid over the body as it lies now. */
  rise(d) {
    const R = this.R, th = lie(R), from = this.shot(), name = this.kind === 'back' ? 'rise' : this.kind; this.clip = new Clip(name, R, this.mir); this.from = from; const p = this.clip.root(0, V()); this.clip.pose(0, 0); R.P[0].copy(p); this.fk(); this.yaw = wrap(th - lie(R)); const S = Math.sin(this.yaw), C = Math.cos(this.yaw); this.x = from.p.x - (C * p.x + S * p.z); this.z = from.p.z - (C * p.z - S * p.x); this.tx = clamp(this.x, -2.3, 2.3); this.tz = clamp(this.z, -2.3, 2.3); this.up = d; this.t = 0; from.G.forEach((g, i) => R.G[i].copy(g)); R.P[0].copy(from.p); this.fk();
  }
  /** The last steps: from the recording into his own guard. The rig holds the guard in the frame of the fighter. */
  blend(from, w, F) { const R = this.R, q = new THREE.Quaternion().setFromAxisAngle(UP, F.yaw); R.G.forEach((g, i) => { g.premultiply(q); g.copy(q0.copy(from.G[i]).slerp(g, w)); }); const p = R.P[0].clone().applyQuaternion(q); p.x += F.x; p.z += F.z; R.P[0].lerpVectors(from.p, p, w); this.fk(); }
}
