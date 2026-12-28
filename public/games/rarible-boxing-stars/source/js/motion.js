// Recorded movement of real boxers (CMU Graphics Lab Motion Capture Database, free to use): punches as changes on top of the
// guard, breathing-and-bouncing loops, and whole-body falls and get-ups. Baked by tools/motion (see README).
import * as THREE from 'three';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** Which recording drives which punch: body and arm may come from different ones. gain: size of the body movement, wide: size of the swing. */
export const DRIVE = { j: { b: 'j', gain: 0.9 }, c: { b: 'c', gain: 0.82, wide: 0.8 }, lh: { b: 'lh', gain: 0.85, wide: 0.9 }, rh: { b: 'rh', a: 'lh', gain: 0.9, wide: 0.9 }, lu: { b: 'lh1', a: 'ru', gain: 0.8, wide: 0.36, tall: 1.1, drop: 0.10, dip: 0.09 }, ru: { b: 'ru', gain: 0.85, wide: 0.36, tall: 1.1, drop: 0.10, dip: 0.06 }, ov: { b: 'ov', gain: 0.95, wide: 0.6, bow: 10 }, bo: { b: 'ck', gain: 0.8, wide: 0.7, tall: 1.2, dip: 0.05 }, gz: { b: 'lh', gain: 1.0, wide: 1.0 }, su: { b: 'c2', gain: 1.25, wide: 0.8, bow: 8 }, sh: { b: 'lh1', a: 'lh1', gain: 0.85, wide: 0.9, drop: 0.20, dip: 0.08 }, ck: { b: 'ck', gain: 0.85, wide: 0.45, tall: 1.3, dip: 0.09 }, hm: { b: 'hm', gain: 1.05, wide: 0.8 } };
export let MO = null;
export async function loadMotion(url) { const b = await (await fetch(url)).arrayBuffer(), n = new Uint32Array(b, 0, 1)[0], head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), d = { head, _: head._ }; for (const k in head) if (k !== '_') d[k] = new (head[k].t === 'h' ? Int16Array : Float32Array)(b, 4 + n + head[k].o, head[k].n); setMotion(d); }
export function setMotion(d) {
  const h = d._, m = { p: {}, i: {}, b: {}, na: h.na, nb: h.nb, bones: h.bones }; const ang = new Set(['py', 'pp', 'pr', 'cy', 'cp', 'cr', 'hy', 'hp', 'hr', 'lfL', 'lfR', 'ywL', 'ywR']);
  for (const k in d) { if (k[1] !== ':') continue; const n = k.slice(2), a = d[k], q = d.head[k]; if (k[0] === 'p') { const N = h.na + h.nb - 1, o = { pre: q.pre, post: q.post, h: q.h, c: {} }; h.keys.forEach((c, i) => { const s = ang.has(c) ? 1 / 50 : 1 / 8000, f = new Float32Array(N); for (let j = 0; j < N; j++) f[j] = a[i * N + j] * s; o.c[c] = f; }); m.p[n] = o; } else if (k[0] === 'i') { const N = q.n2, o = { d: q.d, n: N, c: [] }; for (let i = 0; i < 18; i++) { const s = i < 9 ? 1 / 50 : 1 / 8000, f = new Float32Array(N); for (let j = 0; j < N; j++) f[j] = a[i * N + j] * s; o.c.push(f); } m.i[n] = o; } else if (k[0] === 'b') m.b[n] = { fps: q.fps, f: q.f, rest: q.rest.map((r) => r && V(...r)), q: a, r: d['r:' + n] }; }
  MO = m;
}
const cub = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
/** u: −1 start of the punch, 0 contact, 1 back in the guard. */
export function at(f, u) { const A = MO.na - 1, B = MO.nb - 1, x = u < 0 ? (clamp(u, -1, 0) + 1) * A : A + clamp(u, 0, 1) * B, i = Math.min(f.length - 2, Math.floor(x)), t = x - i, n = f.length - 1; return cub(f[Math.max(0, i - 1)], f[i], f[i + 1], f[Math.min(n, i + 2)], t); }
export function loop(o, i, t) { const f = o.c[i], n = o.n, x = ((t / o.d) % 1 + 1) % 1 * n, k = Math.floor(x), w = x - k; return cub(f[(k - 1 + n) % n], f[k % n], f[(k + 1) % n], f[(k + 2) % n], w); }
// ---- whole-body clips on this skeleton ----
const MAP = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'], q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), QY = new THREE.Quaternion(), UP = V(0, 1, 0);
const NEXT = { Arm: 'ForeArm', ForeArm: 'Hand', UpLeg: 'Leg', Leg: 'Foot', Foot: 'ToeBase' }, swap = (n) => (n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n);
export class Clip {
  /** A recording on a rig, mirrored when asked. The standing man of the clip has his feet at the origin and looks along +z. */
  constructor(name, rig, mir) { const c = this.c = MO.b[name]; this.R = rig; this.m = mir; this.len = (c.f - 1) / c.fps; this.s = (rig.F.Left.L1 + rig.F.Left.L2) / 0.86; this.src = MAP.map((n) => MAP.indexOf(mir ? swap(n) : n)); this.fix = MAP.map((n, i) => { const s = n.replace(/^(Left|Right)/, ''), r = c.rest[this.src[i]]; if (!NEXT[s] || !r) return null; const side = n.slice(0, n.length - s.length), a = rig.J[rig.ix[side + NEXT[s]]].clone().sub(rig.J[rig.ix[n]]).normalize(), b = r.clone(); if (mir) b.x *= -1; return new THREE.Quaternion().setFromUnitVectors(a, b); }); }
  root(t, o) { const c = this.c, x = clamp(t * c.fps, 0, c.f - 1.001), i = Math.floor(x), w = x - i, r = c.r, g = (j) => (r[i * 3 + j] * (1 - w) + r[i * 3 + 3 + j] * w) / 8000 * this.s; return o.set(this.m ? -g(0) : g(0), g(1), g(2)); }
  /** Turns every bone to where the recording has it at time t, the whole man turned by yaw. Only directions; positions follow from the root. */
  pose(t, yaw) { const c = this.c, x = clamp(t * c.fps, 0, c.f - 1.001), f = Math.floor(x), w = x - f, G = this.R.G, I = this.R.ix, B = MAP.length; QY.setFromAxisAngle(UP, yaw); MAP.forEach((n, i) => { const s = this.src[i], a = (f * B + s) * 4, b = a + B * 4, q = c.q; q1.set(q[a], q[a + 1], q[a + 2], q[a + 3]).normalize(); q2.set(q[b], q[b + 1], q[b + 2], q[b + 3]).normalize(); q1.slerp(q2, w); if (this.m) { q1.y *= -1; q1.z *= -1; } if (this.fix[i]) q1.multiply(this.fix[i]); G[I[n]].copy(QY).multiply(q1); }); }
}
/** Direction from pelvis to head on the canvas, for lining up a lying body with the start of a get-up. */
export function lie(R) { const h = R.P[R.ix.Head], p = R.P[0]; return Math.atan2(h.x - p.x, h.z - p.z); }
