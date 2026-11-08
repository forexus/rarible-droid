// The storm: deterministic shrinking circles from the match seed.
import * as THREE from "three";
import { hashSeed, rng } from "./weapons";

export type ZonePhase = { wait: number; shrink: number; r: number; x: number; z: number; dps: number };

export class Zone {
  phases: ZonePhase[] = [];
  readonly mesh: THREE.Mesh;
  private wallMat: THREE.ShaderMaterial;
  cur = { x: 0, z: 0, r: 9000 };
  next = { x: 0, z: 0, r: 9000 };
  phase = 0;
  label = "";
  timeLeft = 0;
  shrinking = false;
  dps = 1;

  constructor(seed: number, land: { x: number; z: number }[]) {
    const r = rng(hashSeed(seed, 404));
    const plan: [number, number, number, number][] = [
      [150, 90, 3200, 1], [90, 70, 1800, 2], [75, 55, 1000, 4], [60, 45, 520, 6], [45, 35, 250, 8], [35, 30, 90, 10], [25, 30, 0, 15],
    ];
    // first circle centres on a random POI so the storm is always over land
    const start = land[Math.floor(r() * land.length)] ?? { x: 0, z: 0 };
    let px = start.x * 0.6, pz = start.z * 0.6, pr = 8500;
    for (const [wait, shrink, rad, dps] of plan) {
      const a = r() * Math.PI * 2;
      const d = r() * Math.max(0, pr - rad) * (pr > 8000 ? 0.15 : 0.7);
      const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      this.phases.push({ wait, shrink, r: rad, x, z, dps });
      px = x; pz = z; pr = rad;
    }
    this.wallMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: "varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW;
        void main(){ float s = sin(vW.y*0.05 + uTime*1.5 + vUv.x*120.0)*0.5+0.5;
        vec3 c = mix(vec3(0.45,0.15,0.85), vec3(0.85,0.35,1.0), s);
        gl_FragColor = vec4(c, 0.38 + 0.12*s); }`,
    });
    const g = new THREE.CylinderGeometry(1, 1, 1800, 128, 1, true);
    g.translate(0, 600, 0);
    this.mesh = new THREE.Mesh(g, this.wallMat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** t = seconds since the match went live */
  update(t: number) {
    this.wallMat.uniforms.uTime.value = t;
    let acc = 0;
    let prev = { x: 0, z: 0, r: 9000 };
    for (let i = 0; i < this.phases.length; i++) {
      const p = this.phases[i];
      this.dps = p.dps;
      if (t < acc + p.wait) {
        this.cur = prev;
        this.next = { x: p.x, z: p.z, r: p.r };
        this.phase = i;
        this.shrinking = false;
        this.timeLeft = acc + p.wait - t;
        this.label = "Storm closes in";
        this.dps = i === 0 ? 1 : this.phases[i - 1].dps;
        return this.apply();
      }
      acc += p.wait;
      if (t < acc + p.shrink) {
        const k = (t - acc) / p.shrink;
        this.cur = { x: prev.x + (p.x - prev.x) * k, z: prev.z + (p.z - prev.z) * k, r: prev.r + (p.r - prev.r) * k };
        this.next = { x: p.x, z: p.z, r: p.r };
        this.phase = i;
        this.shrinking = true;
        this.timeLeft = acc + p.shrink - t;
        this.label = "Storm shrinking";
        return this.apply();
      }
      acc += p.shrink;
      prev = { x: p.x, z: p.z, r: p.r };
    }
    this.cur = prev;
    this.next = prev;
    this.shrinking = false;
    this.timeLeft = 0;
    this.label = "Final storm";
    this.apply();
  }

  private apply() {
    this.mesh.position.set(this.cur.x, 0, this.cur.z);
    const r = Math.max(0.5, this.cur.r);
    this.mesh.scale.set(r, 1, r);
  }

  outside(x: number, z: number) {
    return Math.hypot(x - this.cur.x, z - this.cur.z) > this.cur.r;
  }
}
