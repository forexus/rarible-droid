// Ground cover near the player: grass tufts, scrub and loose stones, grown in small tiles that follow the
// player around the planet. Nothing here is stored in the map: every tile is derived from the terrain
// (height, slope) and kept off roads, plots and the cities, so it is the same every time you come back.
import * as THREE from "three";
import { NOISE_GLSL, shared, stylized } from "../world/materials";
import { boulder, foliageMaterial, leafyPlant } from "../world/vegetation";
import { leafTex, rockTex } from "../world/textures";
import { Frame, type Planet } from "./data";

const TILE = 3; // height-map cells per tile side (about 15.6 m)
const PER = 34; // tufts per tile side
const RANGE = 62; // metres

type Tile = { meshes: THREE.InstancedMesh[]; center: THREE.Vector3 };
type Seg = { a: THREE.Vector3; b: THREE.Vector3; r: number };
/** ground a tuft must stay off: a rectangle (centre, its two axes, half sizes) or a circle (hz = 0) */
type Plot = { p: THREE.Vector3; ex: THREE.Vector3; ez: THREE.Vector3; hx: number; hz: number };

function bladeTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 52; k++) {
    const x = 8 + rnd() * 240, h = 44 + rnd() * 80, w = 3 + rnd() * 3.5, lean = (rnd() - 0.5) * 40;
    const grad = g.createLinearGradient(0, 128, 0, 128 - h);
    const v = 0.72 + rnd() * 0.28;
    grad.addColorStop(0, `rgb(${110 * v},${118 * v},${96 * v})`);
    grad.addColorStop(0.55, `rgb(${205 * v},${212 * v},${170 * v})`);
    grad.addColorStop(1, `rgb(${255 * v},${250 * v},${196 * v})`);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x - w / 2, 128);
    g.quadraticCurveTo(x - w / 2 + lean * 0.35, 128 - h * 0.6, x + lean, 128 - h);
    g.quadraticCurveTo(x + w / 2 + lean * 0.4, 128 - h * 0.55, x + w / 2, 128);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function tuftGeometry() {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.3, cx = Math.cos(a) * 0.36, cz = Math.sin(a) * 0.36;
    const b = pos.length / 3;
    // the tops splay outward a little so a tuft still reads from above
    const ox = -Math.sin(a) * 0.16 * (k - 1), oz = Math.cos(a) * 0.16 * (k - 1);
    pos.push(-cx, 0, -cz, cx, 0, cz, cx + ox, 0.4, cz + oz, -cx + ox, 0.4, -cz + oz);
    uv.push(k * 0.31, 0, k * 0.31 + 0.5, 0, k * 0.31 + 0.5, 1, k * 0.31, 1);
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export class PlanetGrass {
  readonly group = new THREE.Group();
  private tiles = new Map<string, Tile>();
  private want: string[] = [];
  private tuft = tuftGeometry();
  private mat: THREE.MeshStandardMaterial;
  private bush = leafyPlant().leaves!;
  private bushMat = foliageMaterial(leafTex(), 0.03, 0);
  private stone = boulder().trunk!;
  private stoneMat = stylized({ map: rockTex(), vertexColors: true, roughness: 0.92 });
  private eye = new THREE.Vector3(0, 1e6, 0);
  private grid = new Map<number, Seg[]>();
  private cities: { d: THREE.Vector3; r: number }[] = [];
  private plots = new Map<number, Plot[]>();
  private t = 0;

  constructor(private P: Planet) {
    const tex = bladeTexture();
    tex.wrapS = THREE.RepeatWrapping;
    this.mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
    const jd = (() => {
      const lo = (-72 * Math.PI) / 180, la = (12 * Math.PI) / 180;
      return new THREE.Vector3(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    })();
    this.mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = shared.time;
      s.uniforms.uR = { value: P.R };
      s.uniforms.uJ = { value: jd };
      s.uniforms.uEye = { value: this.eye };
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>\nuniform float uTime; uniform float uR; uniform vec3 uJ; uniform vec3 uEye; varying vec3 vGCol; varying float vGY;\n${NOISE_GLSL}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          // the tuft takes the colour the ground has under its root (same recipe as the terrain shader)
          vec3 vWP = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec3 tUp = normalize(vWP);
          vec3 tw = abs(tUp); tw /= (tw.x + tw.y + tw.z);
          #define TNO(sc) (rrNoise(vWP.xz * sc) * tw.y + rrNoise(vWP.xy * sc) * tw.z + rrNoise(vWP.yz * sc) * tw.x)
          #define TFB(sc) (rrFbm(vWP.xz * sc) * tw.y + rrFbm(vWP.xy * sc) * tw.z + rrFbm(vWP.yz * sc) * tw.x)
          float nL = TNO(0.011) * 0.65 + TNO(0.031) * 0.35;
          float nM = TFB(0.075);
          float nS = TNO(0.55);
          float jungle = clamp(1.0 - acos(clamp(dot(tUp, uJ), -1.0, 1.0)) * uR / 650.0, 0.0, 1.0);
          vec3 grass = mix(vec3(0.21, 0.40, 0.13), vec3(0.40, 0.55, 0.20), smoothstep(0.28, 0.72, nL));
          grass = mix(grass, vec3(0.58, 0.55, 0.27), smoothstep(0.56, 0.82, nM) * 0.45);
          grass = mix(grass, vec3(0.11, 0.33, 0.12), jungle * 0.7);
          vGCol = grass * (0.88 + 0.24 * nS);
          vGY = uv.y;
          float gK = 1.0 - smoothstep(${(RANGE * 0.62).toFixed(1)}, ${(RANGE * 0.94).toFixed(1)}, distance(vWP, uEye));
          // thin out on the bare soil patches
          gK *= 1.0 - smoothstep(0.66, 0.80, nM) * (1.0 - jungle) * 0.9;
          transformed *= gK;
          float gPh = vWP.x * 0.31 + vWP.z * 0.27 + vWP.y * 0.19;
          float gW = uv.y * uv.y * (0.05 + 0.04 * sin(uTime * 0.7 + gPh * 0.13));
          transformed.x += sin(uTime * 1.9 + gPh) * gW;
          transformed.z += cos(uTime * 1.5 + gPh * 1.3) * gW;`);
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vGCol; varying float vGY;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          diffuseColor.rgb *= vGCol * mix(1.25, 1.75, vGY);`);
    };
    this.mat.customProgramCacheKey = () => "planetGrass1";
    this.index();
  }

  private key3(x: number, y: number, z: number) {
    return ((Math.floor(x / 32) + 512) * 1024 + (Math.floor(y / 32) + 512)) * 1024 + (Math.floor(z / 32) + 512);
  }

  /** everything grass must stay off: roads with their verges, building plots, the cities */
  private index() {
    const P = this.P, R = P.R;
    for (const r of P.data.roads) {
      const rad = r.w / 2 + (r.cls === "street" ? 4.2 : 1.6);
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = new THREE.Vector3(r.pts[i][0], r.pts[i][1], r.pts[i][2]).normalize().multiplyScalar(R);
        const b = new THREE.Vector3(r.pts[i + 1][0], r.pts[i + 1][1], r.pts[i + 1][2]).normalize().multiplyScalar(R);
        const seg = { a, b, r: rad };
        const n = Math.max(1, Math.ceil(a.distanceTo(b) / 16));
        const seen = new Set<number>();
        for (let k = 0; k <= n; k++) {
          const x = a.x + ((b.x - a.x) * k) / n, y = a.y + ((b.y - a.y) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++)
              for (let dz = -1; dz <= 1; dz++) {
                const key = this.key3(x + dx * 16, y + dy * 16, z + dz * 16);
                if (seen.has(key)) continue;
                seen.add(key);
                let l = this.grid.get(key);
                if (!l) this.grid.set(key, (l = []));
                l.push(seg);
              }
        }
      }
    }
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
    for (const j of P.data.junctions ?? []) {
      const c = new THREE.Vector3(j.c[0], j.c[1], j.c[2]).normalize().multiplyScalar(R);
      let rad = 6;
      for (const q of j.poly) rad = Math.max(rad, c.distanceTo(new THREE.Vector3(q[0], q[1], q[2]).normalize().multiplyScalar(R)) + 1.5);
      this.addPlot({ p: c, ex: X, ez: Z, hx: rad, hz: 0 });
    }
    const pf = new Frame();
    for (const p of P.data.parts) {
      if (p.kind === "bridge") continue;
      pf.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), R, p.yaw ?? 0);
      const ex = pf.e.clone(), ez = pf.s.clone();
      if (p.w && p.dd) {
        // a building: its footprint and a strip of trodden ground around it
        const odd = (p.rot ?? 0) % 2 === 1;
        this.addPlot({ p: pf.o.clone(), ex, ez, hx: (odd ? p.dd : p.w) / 2 + 1.1, hz: (odd ? p.w : p.dd) / 2 + 1.1 });
      } else for (const b of p.boxes ?? []) this.addPlot({ p: pf.toWorld(b[0], 0, b[2]), ex, ez, hx: b[3] / 2 + 0.25, hz: b[5] / 2 + 0.25 });
    }
    for (const g of P.data.gas ?? []) this.addPlot({ p: new THREE.Vector3(g.d[0], g.d[1], g.d[2]).normalize().multiplyScalar(R), ex: X, ez: Z, hx: 24, hz: 0 });
    for (const c of P.data.citymesh ?? []) {
      const poi = P.data.pois.find((q) => q.id === c.poi);
      this.cities.push({ d: new THREE.Vector3(c.d[0], c.d[1], c.d[2]).normalize(), r: c.R + 50 });
    }
  }

  private addPlot(pl: Plot) {
    const r = pl.hz ? Math.hypot(pl.hx, pl.hz) : pl.hx, p = pl.p;
    const n = Math.ceil(r / 32);
    const seen = new Set<number>();
    for (let dx = -n; dx <= n; dx++)
      for (let dy = -n; dy <= n; dy++)
        for (let dz = -n; dz <= n; dz++) {
          const key = this.key3(p.x + dx * 32, p.y + dy * 32, p.z + dz * 32);
          if (seen.has(key)) continue;
          seen.add(key);
          let l = this.plots.get(key);
          if (!l) this.plots.set(key, (l = []));
          l.push(pl);
        }
  }

  private dirAt(f: number, i: number, j: number, out: THREE.Vector3) {
    const F = this.P.faces[f];
    return out.copy(F.n).addScaledVector(F.u, -1 + (2 * j) / this.P.N).addScaledVector(F.v, -1 + (2 * i) / this.P.N).normalize();
  }

  private tileOf(d: THREE.Vector3) {
    const P = this.P;
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
    const f = ax >= ay && ax >= az ? (d.x > 0 ? 0 : 1) : ay >= az ? (d.y > 0 ? 2 : 3) : d.z > 0 ? 4 : 5;
    const F = P.faces[f];
    const t = d.dot(F.n);
    const fi = ((d.dot(F.v) / t + 1) / 2) * P.N, fj = ((d.dot(F.u) / t + 1) / 2) * P.N;
    const n = P.N / TILE;
    return `${f},${Math.max(0, Math.min(Math.ceil(n) - 1, Math.floor(fi / TILE)))},${Math.max(0, Math.min(Math.ceil(n) - 1, Math.floor(fj / TILE)))}`;
  }

  private build(key: string): Tile {
    const P = this.P, R = P.R;
    const [f, ti, tj] = key.split(",").map(Number);
    let s = (f * 73856093) ^ (ti * 19349663) ^ (tj * 83492791);
    const rnd = () => {
      s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0;
      return ((s >>> 0) % 100000) / 100000;
    };
    const d = new THREE.Vector3(), e = new THREE.Vector3(), w = new THREE.Vector3(), p = new THREE.Vector3(), ab = new THREE.Vector3(), ap = new THREE.Vector3();
    const center = new THREE.Vector3();
    this.dirAt(f, (ti + 0.5) * TILE, (tj + 0.5) * TILE, d);
    P.surface(d, center);
    const out: Tile = { meshes: [], center };
    // in a city, grass grows only on the lawns of the street mesh
    const near = this.cities.filter((c) => Math.acos(Math.min(1, c.d.dot(d))) * R < c.r + 14);
    if (near.length && !P.paved) return out;
    const q = new THREE.Quaternion(), qy = new THREE.Quaternion(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4(), col = new THREE.Color();
    const Y = new THREE.Vector3(0, 1, 0);
    const tm: THREE.Matrix4[] = [], tc: THREE.Color[] = [], bm: THREE.Matrix4[] = [], sm: THREE.Matrix4[] = [];
    const cell = (2 * Math.PI * R) / 4 / P.N;
    for (let a = 0; a < PER; a++)
      for (let b = 0; b < PER; b++) {
        const r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd();
        const i = (ti + (a + r1) / PER) * TILE, j = (tj + (b + r2) / PER) * TILE;
        this.dirAt(f, i, j, d);
        let h = P.height(d);
        if (h < 3.2 || h > 170) continue;
        const city = near.length > 0 && near.some((c) => Math.acos(Math.min(1, c.d.dot(d))) * R < c.r);
        if (city) {
          const ph = P.paved!.height(d);
          if (!(ph > h - 1) || !P.paved!.lawn) continue;
          h = ph + 0.03;
        }
        this.dirAt(f, i + 0.3, j, e);
        const s1 = (P.height(e) - h) / (0.3 * cell);
        this.dirAt(f, i, j + 0.3, e);
        const s2 = (P.height(e) - h) / (0.3 * cell);
        const slope = Math.hypot(s1, s2);
        if (slope > 0.46) continue;
        w.copy(d).multiplyScalar(R);
        let ok = true;
        const segs = this.grid.get(this.key3(w.x, w.y, w.z));
        if (segs)
          for (const g of segs) {
            ab.copy(g.b).sub(g.a);
            const t = Math.max(0, Math.min(1, ap.copy(w).sub(g.a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
            if (ap.copy(g.a).addScaledVector(ab, t).distanceToSquared(w) < g.r * g.r) { ok = false; break; }
          }
        if (!ok) continue;
        const pl = this.plots.get(this.key3(w.x, w.y, w.z));
        if (pl)
          for (const g of pl) {
            ap.copy(w).sub(g.p);
            if (g.hz ? Math.abs(ap.dot(g.ex)) < g.hx && Math.abs(ap.dot(g.ez)) < g.hz : ap.lengthSq() < g.hx * g.hx) { ok = false; break; }
          }
        if (!ok) continue;
        p.copy(d).multiplyScalar(R + h - 0.03);
        // lean with the slope: up is the terrain normal, roughly
        e.copy(d).multiplyScalar(1).normalize();
        q.setFromUnitVectors(Y, e);
        qy.setFromAxisAngle(Y, r3 * Math.PI * 2);
        q.multiply(qy);
        if (city) {
          // a mown lawn: short, even, the green of the turf under it
          const wid = 0.7 + r4 * 0.5, hgt = 0.4 + r3 * 0.3;
          tm.push(m4.clone().compose(p, q, sc.set(wid, hgt, wid)));
          const v = 0.5 + r1 * 0.14;
          tc.push(col.clone().setRGB(v * 0.62, v * 0.9, v * 0.5));
          continue;
        }
        if (r5 > 0.994 && slope < 0.3) {
          const k = 0.45 + r4 * 0.5;
          bm.push(new THREE.Matrix4().compose(p, q, sc.set(k, k * 0.8, k)));
          continue;
        }
        if (r5 < 0.006) {
          const k = 0.1 + r4 * 0.22;
          sm.push(new THREE.Matrix4().compose(p.addScaledVector(d, -0.05), q, sc.set(k, k * 0.7, k)));
          continue;
        }
        if (h < 4.6 && r4 > (h - 3.2) / 1.4) continue; // grass thins out toward the beach
        const tall = r5 > 0.93;
        const wid = (0.75 + r4 * 0.6) * (tall ? 1.15 : 1), hgt = (0.6 + r3 * 0.7) * (tall ? 2.0 : 1) * (1 - Math.min(0.45, slope * 0.8));
        tm.push(m4.clone().compose(p, q, sc.set(wid, hgt, wid)));
        const v = 0.86 + r1 * 0.28;
        tc.push(tall ? col.clone().setRGB(v * 1.12, v * 1.04, v * 0.8) : col.clone().setRGB(v, v, v * (0.92 + r2 * 0.16)));
      }
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], cs?: THREE.Color[]) => {
      if (!ms.length) return;
      const im = new THREE.InstancedMesh(geo, mat, ms.length);
      ms.forEach((m, k) => {
        im.setMatrixAt(k, m);
        if (cs) im.setColorAt(k, cs[k]);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = false;
      im.receiveShadow = true;
      im.frustumCulled = false;
      this.group.add(im);
      out.meshes.push(im);
    };
    inst(this.tuft, this.mat, tm, tc);
    inst(this.bush, this.bushMat, bm);
    inst(this.stone, this.stoneMat, sm);
    return out;
  }

  /** call every frame; `player` is the world position the cover is centred on, `alt` its height above ground */
  update(dt: number, player: THREE.Vector3, alt: number) {
    const P = this.P;
    this.group.visible = alt < 140;
    if (!this.group.visible) return;
    this.eye.copy(player);
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.2;
      const up = player.clone().normalize();
      const ex = new THREE.Vector3(1, 0, 0);
      if (Math.abs(up.x) > 0.8) ex.set(0, 1, 0);
      ex.addScaledVector(up, -ex.dot(up)).normalize();
      const ez = new THREE.Vector3().crossVectors(up, ex);
      const want = new Map<string, number>();
      const d = new THREE.Vector3();
      const stepM = 7;
      const n = Math.ceil(RANGE / stepM);
      for (let a = -n; a <= n; a++)
        for (let b = -n; b <= n; b++) {
          const dist = Math.hypot(a, b) * stepM;
          if (dist > RANGE) continue;
          d.copy(up).multiplyScalar(P.R).addScaledVector(ex, a * stepM).addScaledVector(ez, b * stepM).normalize();
          const k = this.tileOf(d);
          const prev = want.get(k);
          if (prev === undefined || dist < prev) want.set(k, dist);
        }
      for (const [k, t] of this.tiles)
        if (!want.has(k) && t.center.distanceTo(player) > RANGE + 30) {
          for (const m of t.meshes) {
            this.group.remove(m);
            m.dispose();
          }
          this.tiles.delete(k);
        }
      this.want = [...want.entries()].filter(([k]) => !this.tiles.has(k)).sort((a, b) => a[1] - b[1]).map(([k]) => k);
    }
    // grow a couple of tiles per frame, nearest first
    for (let k = 0; k < 2 && this.want.length; k++) {
      const key = this.want.shift()!;
      if (!this.tiles.has(key)) this.tiles.set(key, this.build(key));
    }
  }
}
