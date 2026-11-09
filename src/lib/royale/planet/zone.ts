// The storm on the planet: every circle is a spherical cap (centre direction + geodesic radius). The match
// starts with the whole globe safe; the caps close in on a random town. The game still reads cur/next as
// flat circles: they are re-projected into the simulation bubble every frame.
import * as THREE from "three";
import { Zone } from "../game/zone";
import { hashSeed, rng } from "../game/weapons";
import type { Frame, Planet } from "./data";

type Cap = { d: THREE.Vector3; r: number; wait: number; shrink: number; dps: number };

export class PlanetZone extends Zone {
  caps: Cap[] = [];
  curD = new THREE.Vector3(0, 1, 0);
  curR = 1e9;
  nextD = new THREE.Vector3(0, 1, 0);
  nextR = 1e9;
  private F: Frame | null = null;
  private ring: THREE.Mesh;
  private pos: Float32Array;
  private mat: THREE.ShaderMaterial;
  private readonly N = 256;

  constructor(seed: number, private P: Planet, starts: THREE.Vector3[]) {
    super(seed, []);
    const r = rng(hashSeed(seed, 404));
    const R = P.R;
    const plan: [number, number, number, number][] = [
      [150, 90, 3000, 1], [90, 70, 1700, 2], [75, 55, 950, 4], [60, 45, 500, 6], [45, 35, 240, 8], [35, 30, 90, 10], [25, 30, 0, 15],
    ];
    let c = (starts[Math.floor(r() * starts.length)] ?? new THREE.Vector3(0, 1, 0)).clone().normalize();
    let pr = Math.PI * R;
    for (const [wait, shrink, rad, dps] of plan) {
      const d = r() * Math.max(0, pr - rad) * (pr > 5000 ? 0.05 : 0.7);
      c = walk(c, r() * Math.PI * 2, d / R);
      this.caps.push({ d: c.clone(), r: rad, wait, shrink, dps });
      pr = rad;
    }
    this.phases = this.caps.map((k) => ({ wait: k.wait, shrink: k.shrink, r: k.r, x: 0, z: 0, dps: k.dps }));
    // the wall: a ring of quads standing on the cap's edge
    this.mat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        void main(){ float s = sin(vUv.y*40.0 + uTime*1.5 + vUv.x*900.0)*0.5+0.5;
        vec3 c = mix(vec3(0.45,0.15,0.85), vec3(0.85,0.35,1.0), s);
        gl_FragColor = vec4(c, (0.38 + 0.12*s) * (1.0 - smoothstep(0.75, 1.0, vUv.y))); }`,
    });
    const N = this.N;
    this.pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx: number[] = [];
    for (let k = 0; k <= N; k++) {
      uv.set([k / N, 0, k / N, 1], k * 4);
      if (k < N) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.ring = new THREE.Mesh(g, this.mat);
    this.ring.frustumCulled = false;
    this.ring.renderOrder = 3;
    (this as unknown as { mesh: THREE.Mesh }).mesh = this.ring;
  }

  setFrame(F: Frame) {
    this.F = F;
    this.project();
  }

  update(t: number) {
    this.mat.uniforms.uTime.value = t;
    let acc = 0;
    let pd = this.caps[0].d, prr = 1e9;
    let done = false;
    for (let i = 0; i < this.caps.length && !done; i++) {
      const p = this.caps[i];
      if (t < acc + p.wait) {
        this.curD.copy(pd); this.curR = prr;
        this.nextD.copy(p.d); this.nextR = p.r;
        this.phase = i; this.shrinking = false; this.timeLeft = acc + p.wait - t;
        this.label = "Storm closes in";
        this.dps = i === 0 ? 1 : this.caps[i - 1].dps;
        done = true;
        break;
      }
      acc += p.wait;
      if (t < acc + p.shrink) {
        const k = (t - acc) / p.shrink;
        this.curD.copy(pd).lerp(p.d, k).normalize();
        this.curR = Math.min(prr, Math.PI * this.P.R) + (p.r - Math.min(prr, Math.PI * this.P.R)) * k;
        this.nextD.copy(p.d); this.nextR = p.r;
        this.phase = i; this.shrinking = true; this.timeLeft = acc + p.shrink - t;
        this.label = "Storm shrinking"; this.dps = p.dps;
        done = true;
        break;
      }
      acc += p.shrink;
      pd = p.d; prr = p.r;
    }
    if (!done) {
      this.curD.copy(pd); this.curR = prr; this.nextD.copy(pd); this.nextR = prr;
      this.shrinking = false; this.timeLeft = 0; this.label = "Final storm";
    }
    this.buildRing();
    this.project();
  }

  /** geodesic distance (m) from the cap centre to a world point */
  distW(w: THREE.Vector3, d = this.curD) {
    return Math.acos(Math.max(-1, Math.min(1, _a.copy(w).normalize().dot(d)))) * this.P.R;
  }

  outsideW(w: THREE.Vector3) {
    return this.distW(w) > this.curR;
  }

  outside(x: number, z: number) {
    if (!this.F) return false;
    this.F.toWorld(x, 0, z, _b);
    return this.outsideW(_b);
  }

  private project() {
    const F = this.F;
    if (!F) return;
    const R = this.P.R;
    F.toLocal(_b.copy(this.curD).multiplyScalar(R), _a);
    this.cur = { x: _a.x, z: _a.z, r: this.curR };
    F.toLocal(_b.copy(this.nextD).multiplyScalar(R), _a);
    this.next = { x: _a.x, z: _a.z, r: this.nextR };
  }

  private buildRing() {
    const R = this.P.R;
    const ang = this.curR / R;
    this.ring.visible = ang < Math.PI * 0.98;
    if (!this.ring.visible) return;
    const c = this.curD;
    const u = _u.set(0, 1, 0).cross(c);
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    u.normalize();
    const v = _v.copy(c).cross(u).normalize();
    const N = this.N;
    for (let k = 0; k <= N; k++) {
      const th = (k / N) * Math.PI * 2;
      _a.copy(c).multiplyScalar(Math.cos(ang)).addScaledVector(u, Math.sin(ang) * Math.cos(th)).addScaledVector(v, Math.sin(ang) * Math.sin(th));
      const h = Math.max(0, this.P.height(_a));
      this.pos.set([_a.x * (R + h - 40), _a.y * (R + h - 40), _a.z * (R + h - 40), _a.x * (R + h + 900), _a.y * (R + h + 900), _a.z * (R + h + 900)], k * 6);
    }
    (this.ring.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** walk `ang` radians of arc from direction c, heading `bearing` */
export function walk(c: THREE.Vector3, bearing: number, ang: number) {
  const u = new THREE.Vector3(0, 1, 0).cross(c);
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
  u.normalize();
  const v = c.clone().cross(u).normalize();
  const t = u.multiplyScalar(Math.cos(bearing)).addScaledVector(v, Math.sin(bearing));
  return c.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t, Math.sin(ang)).normalize();
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
