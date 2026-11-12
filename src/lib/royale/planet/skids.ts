// Tyre marks: pairs of dark streaks laid on the roads where somebody braked hard or drifted out of a bend.
// Built once from the road centre lines, as thin ribbons a few centimetres above the asphalt.
import * as THREE from "three";
import type { Planet } from "./data";

export class TyreMarks {
  readonly group = new THREE.Group();
  private chunks: { center: THREE.Vector3; mesh: THREE.Mesh }[] = [];

  constructor(P: Planet) {
    const mat = new THREE.MeshBasicMaterial({ color: "#050505", transparent: true, vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -80, fog: true });
    // vertex colour carries the opacity (alpha), colour stays black
    mat.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "diffuseColor.a *= vColor.r;");
    };
    const buckets = new Map<string, { pos: number[]; col: number[]; idx: number[]; c: THREE.Vector3; n: number }>();
    let seed = 99;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3();
    for (const r of P.data.roads) {
      if (r.pts.length < 6) continue;
      // arc length along the centre line
      const W = r.pts.map((q) => new THREE.Vector3(q[0], q[1], q[2]).normalize().multiplyScalar(P.R + q[3]));
      const L: number[] = [0];
      for (let i = 1; i < W.length; i++) L.push(L[i - 1] + W[i].distanceTo(W[i - 1]));
      const total = L[L.length - 1];
      const at = (s: number, out: THREE.Vector3, tan: THREE.Vector3) => {
        let i = 1;
        while (i < L.length - 1 && L[i] < s) i++;
        const k = (s - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]);
        out.copy(W[i - 1]).lerp(W[i], k);
        tan.copy(W[i]).sub(W[i - 1]).normalize();
      };
      let s = 22 + rnd() * 60;
      while (s < total - 48) {
        const len = 7 + rnd() * 22;
        const lane = (rnd() < 0.5 ? -1 : 1) * r.w * 0.24 * (0.7 + rnd() * 0.5);
        const drift = (rnd() - 0.5) * 1.6, strength = 0.35 + rnd() * 0.5, track = 1.45 + rnd() * 0.25;
        at(s, a, t);
        const key = `${Math.round((a.x / P.R) * 6)},${Math.round((a.y / P.R) * 6)},${Math.round((a.z / P.R) * 6)}`;
        let bk = buckets.get(key);
        if (!bk) buckets.set(key, (bk = { pos: [], col: [], idx: [], c: new THREE.Vector3(), n: 0 }));
        bk.c.add(a);
        bk.n++;
        for (const wheel of [-0.5, 0.5]) {
          const n = Math.ceil(len / 1.2);
          const base = bk.pos.length / 3;
          for (let k = 0; k <= n; k++) {
            const u = k / n;
            at(s + u * len, b, t);
            up.copy(b).normalize();
            side.crossVectors(t, up).normalize();
            const off = lane + wheel * track + drift * u * u;
            const fade = Math.min(1, u * 5) * Math.min(1, (1 - u) * 2.2) * strength * (0.75 + 0.25 * Math.sin(u * 37 + wheel * 9));
            for (const e of [-0.11, 0.11]) {
              p.copy(b).addScaledVector(side, off + e).addScaledVector(up, 0.05);
              bk.pos.push(p.x, p.y, p.z);
              bk.col.push(fade, fade, fade);
            }
            if (k < n) {
              const i0 = base + k * 2;
              bk.idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
            }
          }
        }
        s += len + 45 + rnd() * 150;
      }
    }
    for (const bk of buckets.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(bk.pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(bk.col, 3));
      g.setIndex(bk.idx);
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = 1;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.chunks.push({ center: bk.c.multiplyScalar(1 / bk.n), mesh });
    }
  }

  update(player: THREE.Vector3) {
    for (const c of this.chunks) c.mesh.visible = c.center.distanceTo(player) < 900;
  }
}
