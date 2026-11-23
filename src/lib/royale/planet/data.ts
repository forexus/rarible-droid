// The walk-around planet: data written by tools/royale/globe3d.py.
// Positions are 3D with the planet centre at the origin. A "frame" for a unit direction D has its
// origin on the sea-level sphere at R*D, x = east, y = up (metres above sea level), z = south.
import * as THREE from "three";
import { asset, setAssetVersion } from "../assets";

export type Part = {
  kind: string; poi?: string; d: [number, number, number]; base?: number; top?: number; w?: number; dd?: number; rot?: number;
  floors?: number; pad?: [number, number] | null; door?: number;
  /** rotation of the building around its up axis (radians, x toward z) */
  yaw?: number;
  /** Blender model file holding mesh "b<index>" (blender_city.py) */
  model?: string;
  /** collision only: the visible mesh is part of a road chart */
  hidden?: number;
  /** CityBuilder kit instance: model name, rotated 90 degrees (0/1), uniform scale */
  kit?: [string, number, number];
  /** a gas station (gets a paved forecourt) */
  gas?: number;
  /** extra colliders that only the model draws (roof gear, chimneys): cx, cy, cz, sx, sy, sz */
  deco?: number[][];
  /** cx, cy, cz, sx, sy, sz, colour (local frame) */
  boxes: number[][];
  /** ax, ay, az, bx, by, bz, width, colour (local frame) */
  ramps: number[][];
};
export type PlanetPoi = { id: string; name: string; d: [number, number, number]; lon: number; lat: number; r: number; tier: number; desc: string };
export type PlanetRoad = { w: number; kind: string; cls?: string; pts: [number, number, number, number][]; bridge: number[]; mesh?: number };
export type PlanetData = {
  R: number; N: number; hmin: number; hmax: number;
  faces: [number[], number[], number[]][];
  palette: { c: string; k: number }[];
  pois: PlanetPoi[];
  roads: PlanetRoad[];
  bridges: { w: number; pts: [number, number, number, number][] }[];
  /** city junction plates: centre + outline (unit directions), at height y */
  junctions: { c: number[]; poly: number[][]; y: number }[];
  /** painted city road surfaces draped over each city pad */
  decals?: { poi: string; d: number[]; half: number; y: number; file: string; tiles?: number; tilem?: number; files?: string[] }[];
  /** Blender-built cities: street mesh file, lamps [x, z, yaw] and traffic lights [x, z, yaw, arm] in the city plane */
  roadmesh?: { chart: number; d: number[]; R: number; file: string; lamps: number[][]; lights: number[][] }[];
  citymesh?: { poi: string; d: number[]; pad: number; R: number; streets: string; lamps: number[][]; lights: number[][]; props?: Record<string, number[][]> }[];
  /** battle royale: boss lairs and parked vehicles (yaw in the spawn's own frame; "part" = inside a part, p in its frame) */
  bosses?: { id: string; name: string; poi: string; hp: number; style: "magma" | "pirate" | "mech"; d: number[]; y: number }[];
  vehicles?: { type: string; d?: number[]; y?: number; yaw: number; locked: boolean; part?: number; p?: number[] }[];
  /** gas stations: forecourt centre (direction) and its height; vehicles stopping there get repaired */
  gas?: { d: number[]; y: number }[];
  parts: Part[];
  loot: { part: number; p: number[]; tier: number; kind: number }[];
  /** dx, dy, dz, type, scale */
  trees: number[][];
  lava: { d: number[]; y: number; r: number };
  heights: Float32Array; // 6 * M * M
};

const CARVE = 24;
const cellKey = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
const carveKey = (x: number, y: number, z: number) => cellKey(Math.floor(x / CARVE), Math.floor(y / CARVE), Math.floor(z / CARVE));
const _c = new THREE.Vector3();

export class Planet {
  readonly R: number;
  readonly N: number;
  readonly M: number;
  readonly faces: { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }[];
  /** paved surfaces (roads, sidewalks, city lawns) once the street meshes are loaded */
  paved: { height(d: THREE.Vector3): number; lawn: boolean } | null = null;
  constructor(public data: PlanetData) {
    this.R = data.R;
    this.N = data.N;
    this.M = data.N + 1;
    this.faces = data.faces.map(([n, u, v]) => ({ n: new THREE.Vector3(...n), u: new THREE.Vector3(...u), v: new THREE.Vector3(...v) }));
  }

  /** terrain height above sea level along a direction (any length) */
  height(d: THREE.Vector3): number {
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
    let f: number;
    if (ax >= ay && ax >= az) f = d.x > 0 ? 0 : 1;
    else if (ay >= az) f = d.y > 0 ? 2 : 3;
    else f = d.z > 0 ? 4 : 5;
    const F = this.faces[f];
    const t = d.dot(F.n);
    const u = d.dot(F.u) / t, v = d.dot(F.v) / t;
    const N = this.N, M = this.M;
    const fi = ((v + 1) / 2) * N, fj = ((u + 1) / 2) * N;
    const i = Math.max(0, Math.min(N - 1, Math.floor(fi))), j = Math.max(0, Math.min(N - 1, Math.floor(fj)));
    const ti = Math.max(0, Math.min(1, fi - i)), tj = Math.max(0, Math.min(1, fj - j));
    const h = this.data.heights, o = f * M * M;
    // Catmull-Rom over the 4 x 4 samples around the point: the ground curves between samples instead of
    // folding along the grid, so ridges, cliffs and the shoreline are rounded. Kept inside the range of the
    // four nearest samples (plus a little), so a flat road bed or building plot stays flat.
    const i0 = i > 0 ? i - 1 : 0, i2 = i + 1, i3 = i + 2 < M ? i + 2 : M - 1;
    const j0 = j > 0 ? j - 1 : 0, j2 = j + 1, j3 = j + 2 < M ? j + 2 : M - 1;
    const wj0 = ((-tj + 2) * tj - 1) * tj * 0.5, wj1 = ((3 * tj - 5) * tj * tj + 2) * 0.5, wj2 = ((-3 * tj + 4) * tj + 1) * tj * 0.5, wj3 = (tj - 1) * tj * tj * 0.5;
    const wi0 = ((-ti + 2) * ti - 1) * ti * 0.5, wi1 = ((3 * ti - 5) * ti * ti + 2) * 0.5, wi2 = ((-3 * ti + 4) * ti + 1) * ti * 0.5, wi3 = (ti - 1) * ti * ti * 0.5;
    const row = (r: number) => h[r + j0] * wj0 + h[r + j] * wj1 + h[r + j2] * wj2 + h[r + j3] * wj3;
    const hv = row(o + i0 * M) * wi0 + row(o + i * M) * wi1 + row(o + i2 * M) * wi2 + row(o + i3 * M) * wi3;
    const a = h[o + i * M + j], b = h[o + i * M + j2], c = h[o + i2 * M + j], e = h[o + i2 * M + j2];
    const lo = Math.min(a, b, c, e), hi = Math.max(a, b, c, e), m = (hi - lo) * 0.12;
    return hv < lo - m ? lo - m : hv > hi + m ? hi + m : hv;
  }

  /**
   * Height of the drawn terrain: the terrain, pressed down under every building floor. On a slope the
   * hillside would otherwise rise through the ground floor of a house built into it.
   */
  terrainHeight(d: THREE.Vector3): number {
    const h = this.height(d);
    if (!this.carve) this.buildCarve();
    const q = _c.copy(d).normalize();
    const R = this.R;
    const list = this.carve!.get(carveKey(q.x * R, q.y * R, q.z * R));
    if (!list) return h;
    let out = h;
    const C = this.carveData;
    for (const o of list) {
      if (q.x * C[o] + q.y * C[o + 1] + q.z * C[o + 2] < 0.9) continue;
      const px = R * (q.x * C[o + 3] + q.y * C[o + 4] + q.z * C[o + 5]) - C[o + 9];
      const pz = R * (q.x * C[o + 6] + q.y * C[o + 7] + q.z * C[o + 8]) - C[o + 10];
      if (Math.abs(px) < C[o + 11] && Math.abs(pz) < C[o + 12] && C[o + 13] < out) out = C[o + 13];
    }
    return out;
  }
  private carve: Map<number, number[]> | null = null;
  private carveData: number[] = [];
  private buildCarve() {
    this.carve = new Map();
    const C = this.carveData;
    const f = new Frame();
    const w = new THREE.Vector3();
    for (const p of this.data.parts) {
      if (!p.boxes?.length || !p.d) continue;
      f.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), this.R, p.yaw ?? 0);
      for (const b of p.boxes) {
        // floor slabs: thin, at least a room wide
        if (b[4] > 0.35 || Math.min(b[3], b[5]) < 1.6) continue;
        const o = C.length;
        C.push(f.u.x, f.u.y, f.u.z, f.e.x, f.e.y, f.e.z, f.s.x, f.s.y, f.s.z, b[0], b[2], b[3] / 2 - 0.12, b[5] / 2 - 0.12, b[1] - b[4] / 2 - 0.35);
        f.toWorld(b[0], 0, b[2], w);
        const r = Math.hypot(b[3], b[5]) / 2 + 1;
        for (let x = Math.floor((w.x - r) / CARVE); x <= Math.floor((w.x + r) / CARVE); x++)
          for (let y = Math.floor((w.y - r) / CARVE); y <= Math.floor((w.y + r) / CARVE); y++)
            for (let z = Math.floor((w.z - r) / CARVE); z <= Math.floor((w.z + r) / CARVE); z++) {
              const k = cellKey(x, y, z);
              let l = this.carve.get(k);
              if (!l) this.carve.set(k, (l = []));
              l.push(o);
            }
      }
    }
  }

  /** the ground you stand on: the terrain, or the paved surface lying just above it */
  ground(d: THREE.Vector3): number {
    const h = this.height(d);
    if (!this.paved) return h;
    const p = this.paved.height(_g.copy(d).normalize());
    return p > h && p < h + 2.2 ? p : h;
  }

  /** surface point (world) along a direction */
  surface(d: THREE.Vector3, out = new THREE.Vector3(), lift = 0) {
    out.copy(d).normalize();
    return out.multiplyScalar(this.R + this.height(out) + lift);
  }

  poiAt(p: THREE.Vector3) {
    const d = _t.copy(p).normalize();
    let best: PlanetPoi | null = null, bd = Infinity;
    for (const q of this.data.pois) {
      const ang = Math.acos(Math.max(-1, Math.min(1, d.x * q.d[0] + d.y * q.d[1] + d.z * q.d[2]))) * this.R;
      if (ang < q.r * 1.3 && ang < bd) { bd = ang; best = q; }
    }
    return best;
  }
}
const _t = new THREE.Vector3();
const _g = new THREE.Vector3();

/** local frame (east, up, south) of a direction, matching globe3d.py */
export class Frame {
  readonly o = new THREE.Vector3();
  readonly e = new THREE.Vector3();
  readonly u = new THREE.Vector3();
  readonly s = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  constructor(d?: THREE.Vector3 | number[], R = 1, yaw = 0) {
    if (d) this.set(Array.isArray(d) ? new THREE.Vector3(d[0], d[1], d[2]) : d, R, yaw);
  }
  set(d: THREE.Vector3, R: number, yaw = 0) {
    this.u.copy(d).normalize();
    this.e.set(0, 1, 0).cross(this.u);
    if (this.e.lengthSq() < 1e-10) this.e.set(1, 0, 0);
    this.e.normalize();
    // south = -(up x east)
    this.s.copy(this.u).cross(this.e).negate();
    if (yaw) {
      // local x points along cos(yaw) * east + sin(yaw) * south
      const c = Math.cos(yaw), sn = Math.sin(yaw);
      const e = this.e.clone(), s = this.s.clone();
      this.e.copy(e).multiplyScalar(c).addScaledVector(s, sn);
      this.s.copy(e).multiplyScalar(-sn).addScaledVector(s, c);
    }
    this.o.copy(this.u).multiplyScalar(R);
    this.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(this.e, this.u, this.s));
    return this;
  }
  toWorld(x: number, y: number, z: number, out = new THREE.Vector3()) {
    return out.copy(this.o).addScaledVector(this.e, x).addScaledVector(this.u, y).addScaledVector(this.s, z);
  }
  toLocal(w: THREE.Vector3, out = new THREE.Vector3()) {
    const dx = w.x - this.o.x, dy = w.y - this.o.y, dz = w.z - this.o.z;
    return out.set(dx * this.e.x + dy * this.e.y + dz * this.e.z, dx * this.u.x + dy * this.u.y + dz * this.u.z, dx * this.s.x + dy * this.s.y + dz * this.s.z);
  }
  dirToWorld(x: number, y: number, z: number, out = new THREE.Vector3()) {
    return out.set(0, 0, 0).addScaledVector(this.e, x).addScaledVector(this.u, y).addScaledVector(this.s, z);
  }
  dirToLocal(w: THREE.Vector3, out = new THREE.Vector3()) {
    return out.set(w.dot(this.e), w.dot(this.u), w.dot(this.s));
  }
  matrix(out = new THREE.Matrix4()) {
    return out.makeBasis(this.e, this.u, this.s).setPosition(this.o);
  }
}

export async function loadPlanet(onProgress?: (p: number) => void): Promise<Planet> {
  const json = await fetch(asset("planet/planet.json"), { cache: "no-cache" }).then((r) => r.json());
  setAssetVersion(json.build);
  const img = await fetch(asset("planet/heights.png")).then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" }));
  onProgress?.(0.5);
  const cv = document.createElement("canvas");
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, img.width, img.height).data;
  const heights = new Float32Array(img.width * img.height);
  const span = json.hmax - json.hmin;
  for (let i = 0; i < heights.length; i++) heights[i] = json.hmin + (((px[i * 4] << 8) | px[i * 4 + 1]) / 65535) * span;
  json.trees = clearRoads(json);
  return new Planet({ ...json, heights });
}

/** drop every tree and boulder standing on a road, its sidewalks, a junction or a forecourt */
function clearRoads(json: PlanetData): number[][] {
  const R = json.R, CELL = 40;
  const grid = new Map<number, number[]>();
  const segs: number[] = [];
  const key = (x: number, y: number, z: number) => ((Math.floor(x / CELL) + 512) * 1024 + (Math.floor(y / CELL) + 512)) * 1024 + (Math.floor(z / CELL) + 512);
  const put = (k: number, i: number) => {
    const l = grid.get(k);
    if (l) { if (l[l.length - 1] !== i) l.push(i); } else grid.set(k, [i]);
  };
  const seg = (a: number[], b: number[], rad: number) => {
    const i = segs.length / 7;
    const la = Math.hypot(a[0], a[1], a[2]) / R, lb = Math.hypot(b[0], b[1], b[2]) / R;
    segs.push(a[0] / la, a[1] / la, a[2] / la, b[0] / lb, b[1] / lb, b[2] / lb, rad);
    const o = i * 7, n = Math.max(1, Math.ceil(Math.hypot(segs[o + 3] - segs[o], segs[o + 4] - segs[o + 1], segs[o + 5] - segs[o + 2]) / 12));
    for (let k = 0; k <= n; k++) {
      const x = segs[o] + ((segs[o + 3] - segs[o]) * k) / n, y = segs[o + 1] + ((segs[o + 4] - segs[o + 1]) * k) / n, z = segs[o + 2] + ((segs[o + 5] - segs[o + 2]) * k) / n;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) put(key(x + dx * rad, y + dy * rad, z + dz * rad), i);
    }
  };
  for (const r of json.roads) for (let i = 0; i + 1 < r.pts.length; i++) seg(r.pts[i], r.pts[i + 1], r.w / 2 + 3.6);
  for (const j of json.junctions ?? []) for (let i = 0; i < j.poly.length; i++) seg(j.c, j.poly[i], 3);
  for (const g of json.gas ?? []) seg(g.d, g.d, 20);
  return json.trees.filter((t) => {
    const x = t[0] * R, y = t[1] * R, z = t[2] * R;
    const l = grid.get(key(x, y, z));
    if (!l) return true;
    const extra = t[3] === 3 ? 1.3 * t[4] : t[3] === 2 ? 0.4 : 0.9;
    for (const i of l) {
      const o = i * 7;
      const bx = segs[o + 3] - segs[o], by = segs[o + 4] - segs[o + 1], bz = segs[o + 5] - segs[o + 2];
      const u = Math.max(0, Math.min(1, ((x - segs[o]) * bx + (y - segs[o + 1]) * by + (z - segs[o + 2]) * bz) / Math.max(1e-6, bx * bx + by * by + bz * bz)));
      const rr = segs[o + 6] + extra;
      if ((segs[o] + bx * u - x) ** 2 + (segs[o + 1] + by * u - y) ** 2 + (segs[o + 2] + bz * u - z) ** 2 < rr * rr) return false;
    }
    return true;
  });
}
