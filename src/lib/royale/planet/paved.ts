// The paved ground you actually see: road, sidewalk, kerb and city lawn surfaces, taken from the street
// meshes themselves. The terrain is cut a little below every paved surface (so it never pokes through);
// collision asks here for the real surface, so feet and tyres rest on the asphalt, not under it.
import * as THREE from "three";

const COARSE = 48; // metres: triangles are binned at load, the fine grid of a bin is built on first use
const FINE = 3;
const NF = COARSE / FINE;
const TRI = 10; // three corners (x, y, z) and a lawn flag

type Bin = { tris: number[]; arr?: Float32Array; start?: Int32Array; idx?: Int32Array };
type Chart = { up: THREE.Vector3; e: THREE.Vector3; s: THREE.Vector3; cosR: number; bins: Map<number, Bin> };

const key = (cx: number, cz: number) => (cx + 2048) * 4096 + (cz + 2048);

export class Paved {
  private charts: Chart[] = [];
  /** charts near the last query (queries come in runs around one spot) */
  private near: Chart[] = [];
  private nearDir = new THREE.Vector3(0, 0, 0);
  count = 0;
  /** the last height() landed on a city lawn (grass can grow there) */
  lawn = false;

  constructor(private R: number) {}

  /** register one chart (a tangent plane bent onto the sphere with the exponential map) */
  chart(up: THREE.Vector3, e: THREE.Vector3, s: THREE.Vector3, radius: number) {
    const c: Chart = { up: up.clone(), e: e.clone(), s: s.clone(), cosR: Math.cos(Math.min(3, (radius + 90) / this.R)), bins: new Map() };
    this.charts.push(c);
    this.nearDir.set(0, 0, 0);
    return c;
  }

  /** add the upward faces of a mesh given in chart coordinates (x, height above sea level, z) */
  add(c: Chart, g: THREE.BufferGeometry, lawn = false) {
    const pos = g.getAttribute("position");
    const index = g.getIndex();
    const n = index ? index.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const a = index ? index.getX(t) : t, b = index ? index.getX(t + 1) : t + 1, d = index ? index.getX(t + 2) : t + 2;
      const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
      const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b);
      const dx = pos.getX(d), dy = pos.getY(d), dz = pos.getZ(d);
      // normal of the triangle: keep what you can stand on
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = dx - ax, vy = dy - ay, vz = dz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-9 || Math.abs(ny) / nl < 0.6) continue;
      const x0 = Math.floor(Math.min(ax, bx, dx) / COARSE), x1 = Math.floor(Math.max(ax, bx, dx) / COARSE);
      const z0 = Math.floor(Math.min(az, bz, dz) / COARSE), z1 = Math.floor(Math.max(az, bz, dz) / COARSE);
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const k = key(cx, cz);
          let bin = c.bins.get(k);
          if (!bin) c.bins.set(k, (bin = { tris: [] }));
          bin.tris.push(ax, ay, az, bx, by, bz, dx, dy, dz, lawn ? 1 : 0);
        }
      this.count++;
    }
  }

  private build(bin: Bin, cx: number, cz: number) {
    const arr = (bin.arr = Float32Array.from(bin.tris));
    bin.tris = [];
    const nt = arr.length / TRI;
    const ox = cx * COARSE, oz = cz * COARSE;
    const cnt = new Int32Array(NF * NF + 1);
    const span = (t: number) => {
      const o = t * TRI;
      const x0 = Math.max(0, Math.floor((Math.min(arr[o], arr[o + 3], arr[o + 6]) - ox) / FINE)), x1 = Math.min(NF - 1, Math.floor((Math.max(arr[o], arr[o + 3], arr[o + 6]) - ox) / FINE));
      const z0 = Math.max(0, Math.floor((Math.min(arr[o + 2], arr[o + 5], arr[o + 8]) - oz) / FINE)), z1 = Math.min(NF - 1, Math.floor((Math.max(arr[o + 2], arr[o + 5], arr[o + 8]) - oz) / FINE));
      return [x0, x1, z0, z1];
    };
    for (let t = 0; t < nt; t++) {
      const [x0, x1, z0, z1] = span(t);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) cnt[x * NF + z + 1]++;
    }
    for (let i = 0; i < NF * NF; i++) cnt[i + 1] += cnt[i];
    const idx = new Int32Array(cnt[NF * NF]);
    const fill = cnt.slice(0, NF * NF);
    for (let t = 0; t < nt; t++) {
      const [x0, x1, z0, z1] = span(t);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) idx[fill[x * NF + z]++] = t;
    }
    bin.start = cnt;
    bin.idx = idx;
  }

  /** height above sea level of the paved surface along a direction (unit vector), or -Infinity off the pavement */
  height(d: THREE.Vector3): number {
    if (!this.charts.length) return -Infinity;
    if (this.nearDir.dot(d) < 0.99995) {
      // ~17 m away from the last cache centre at this radius: refresh the list of charts that can contain us
      this.nearDir.copy(d);
      this.near = this.charts.filter((c) => c.up.dot(d) > c.cosR - 0.002);
    }
    let best = -Infinity;
    this.lawn = false;
    for (const c of this.near) {
      const cs = c.up.dot(d);
      if (cs < c.cosR) continue;
      // inverse exponential map: arc length along the great circle, in the chart's east / south axes
      const tx = d.x - c.up.x * cs, ty = d.y - c.up.y * cs, tz = d.z - c.up.z * cs;
      const sn = Math.sqrt(Math.max(0, 1 - cs * cs));
      const k = sn < 1e-9 ? this.R : (Math.acos(Math.min(1, cs)) * this.R) / sn;
      const x = (tx * c.e.x + ty * c.e.y + tz * c.e.z) * k, z = (tx * c.s.x + ty * c.s.y + tz * c.s.z) * k;
      const cx = Math.floor(x / COARSE), cz = Math.floor(z / COARSE);
      const bin = c.bins.get(key(cx, cz));
      if (!bin) continue;
      if (!bin.arr) this.build(bin, cx, cz);
      const fx = Math.min(NF - 1, Math.max(0, Math.floor((x - cx * COARSE) / FINE))), fz = Math.min(NF - 1, Math.max(0, Math.floor((z - cz * COARSE) / FINE)));
      const a = bin.arr!, st = bin.start!, ix = bin.idx!;
      for (let q = st[fx * NF + fz]; q < st[fx * NF + fz + 1]; q++) {
        const o = ix[q] * TRI;
        const ax = a[o], az = a[o + 2], bx = a[o + 3], bz = a[o + 5], ex = a[o + 6], ez = a[o + 8];
        const den = (bz - ez) * (ax - ex) + (ex - bx) * (az - ez);
        if (Math.abs(den) < 1e-9) continue;
        const w0 = ((bz - ez) * (x - ex) + (ex - bx) * (z - ez)) / den;
        const w1 = ((ez - az) * (x - ex) + (ax - ex) * (z - ez)) / den;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.002 || w1 < -0.002 || w2 < -0.002) continue;
        const y = w0 * a[o + 1] + w1 * a[o + 4] + w2 * a[o + 7];
        if (y > best) {
          best = y;
          this.lawn = a[o + 9] === 1;
        }
      }
    }
    return best;
  }
}
