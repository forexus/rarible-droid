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
  citymesh?: { poi: string; d: number[]; pad: number; R: number; streets: string; lamps: number[][]; lights: number[][] }[];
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

export class Planet {
  readonly R: number;
  readonly N: number;
  readonly M: number;
  readonly faces: { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }[];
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
  return new Planet({ ...json, heights });
}
