// Kinematic collision world: terrain heightfield + axis-aligned boxes (walls, floors, rocks, tree trunks)
// + sloped "ramps" (every staircase, gangway and bridge deck). Spatial hash for fast queries.
import { BOX, RAMP, TREEN, type World, terrainHeight } from "./world";

const CELL = 16;

export type RayHit = { dist: number; nx: number; ny: number; nz: number; kind: "terrain" | "box" | "water" | "none"; box: number };

export class Collision {
  readonly world: World;
  // box min/max: 6 floats
  bmin: Float32Array;
  readonly n: number;
  private grid = new Map<number, number[]>();
  private rgrid = new Map<number, number[]>();
  private stamp: Uint32Array;
  private rstamp: Uint32Array;
  private tick = 1;
  disabled = new Set<number>();
  /** extra dynamic boxes (vehicles parked etc. not used for now) */

  constructor(world: World) {
    this.world = world;
    const nb = world.boxes.length / BOX;
    const nt = world.trees.length / TREEN;
    this.n = nb + nt;
    this.bmin = new Float32Array(this.n * 6);
    for (let i = 0; i < nb; i++) {
      const o = i * BOX;
      const cx = world.boxes[o], cy = world.boxes[o + 1], cz = world.boxes[o + 2];
      const sx = world.boxes[o + 3] / 2, sy = world.boxes[o + 4] / 2, sz = world.boxes[o + 5] / 2;
      this.setBox(i, cx - sx, cy - sy, cz - sz, cx + sx, cy + sy, cz + sz);
    }
    for (let t = 0; t < nt; t++) {
      const o = t * TREEN;
      const x = world.trees[o], y = world.trees[o + 1], z = world.trees[o + 2], ty = world.trees[o + 3], s = world.trees[o + 4];
      const r = ty === 2 ? 0 : ty === 3 ? 1.05 * s : 0.35 * s;
      const h = ty === 0 ? 9 * s : ty === 1 ? 7 * s : ty === 3 ? 1.5 * s : 0;
      this.setBox(nb + t, x - r, y - 1, z - r, x + r, y + h, z + r);
    }
    for (let i = 0; i < this.n; i++) {
      if (this.bmin[i * 6 + 3] - this.bmin[i * 6] <= 0) continue;
      this.insert(this.grid, i, this.bmin[i * 6], this.bmin[i * 6 + 2], this.bmin[i * 6 + 3], this.bmin[i * 6 + 5]);
    }
    const nr = world.ramps.length / RAMP;
    for (let i = 0; i < nr; i++) {
      const o = i * RAMP;
      const r = world.ramps;
      const w = r[o + 6] / 2 + 1;
      this.insert(this.rgrid, i, Math.min(r[o], r[o + 3]) - w, Math.min(r[o + 2], r[o + 5]) - w, Math.max(r[o], r[o + 3]) + w, Math.max(r[o + 2], r[o + 5]) + w);
    }
    this.stamp = new Uint32Array(this.n);
    this.rstamp = new Uint32Array(nr);
  }

  private setBox(i: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const b = this.bmin;
    b[i * 6] = x0; b[i * 6 + 1] = y0; b[i * 6 + 2] = z0; b[i * 6 + 3] = x1; b[i * 6 + 4] = y1; b[i * 6 + 5] = z1;
  }

  private insert(g: Map<number, number[]>, i: number, x0: number, z0: number, x1: number, z1: number) {
    const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL), cz0 = Math.floor(z0 / CELL), cz1 = Math.floor(z1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = key(cx, cz);
        let a = g.get(k);
        if (!a) g.set(k, (a = []));
        a.push(i);
      }
  }

  /** visit boxes overlapping an xz rectangle (each once) */
  boxesIn(x0: number, z0: number, x1: number, z1: number, cb: (i: number) => void) {
    const t = ++this.tick;
    const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL), cz0 = Math.floor(z0 / CELL), cz1 = Math.floor(z1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const a = this.grid.get(key(cx, cz));
        if (!a) continue;
        for (const i of a) {
          if (this.stamp[i] === t) continue;
          this.stamp[i] = t;
          if (this.disabled.has(i)) continue;
          cb(i);
        }
      }
  }

  private rampsIn(x: number, z: number, cb: (i: number) => void) {
    const t = ++this.tick;
    const a = this.rgrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return;
    for (const i of a) {
      if (this.rstamp[i] === t) continue;
      this.rstamp[i] = t;
      cb(i);
    }
  }

  terrain(x: number, z: number) {
    return terrainHeight(this.world, x, z);
  }

  /** surface height of a ramp at (x,z) or -Infinity */
  rampHeight(i: number, x: number, z: number, pad = 0) {
    const r = this.world.ramps;
    const o = i * RAMP;
    const ax = r[o], ay = r[o + 1], az = r[o + 2], bx = r[o + 3], by = r[o + 4], bz = r[o + 5], w = r[o + 6] / 2 + pad;
    const dx = bx - ax, dz = bz - az;
    const L2 = dx * dx + dz * dz;
    if (L2 < 1e-6) return -Infinity;
    const t = ((x - ax) * dx + (z - az) * dz) / L2;
    if (t < -0.02 || t > 1.02) return -Infinity;
    const tc = Math.max(0, Math.min(1, t));
    const px = ax + dx * tc - x, pz = az + dz * tc - z;
    if (px * px + pz * pz > w * w) return -Infinity;
    return ay + (by - ay) * tc;
  }

  /**
   * Highest walkable surface below y + stepUp at (x,z). Uses a small footprint radius so you can stand on edges.
   */
  ground(x: number, z: number, y: number, stepUp = 0.55, radius = 0.25): number {
    let best = this.terrain(x, z);
    const lim = y + stepUp;
    this.boxesIn(x - radius, z - radius, x + radius, z + radius, (i) => {
      const b = this.bmin, o = i * 6;
      if (x + radius < b[o] || x - radius > b[o + 3] || z + radius < b[o + 2] || z - radius > b[o + 5]) return;
      const top = b[o + 4];
      if (top <= lim && top > best) best = top;
    });
    this.rampsIn(x, z, (i) => {
      const h = this.rampHeight(i, x, z, 0.1);
      if (h <= lim && h > best) best = h;
    });
    return best;
  }

  /** push a vertical cylinder out of boxes. Mutates p (x,z). Returns true if blocked. */
  pushOut(p: { x: number; y: number; z: number }, radius: number, height: number, stepUp = 0.55): boolean {
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      this.boxesIn(p.x - radius, p.z - radius, p.x + radius, p.z + radius, (i) => {
        const b = this.bmin, o = i * 6;
        if (b[o + 4] <= p.y + stepUp || b[o + 1] >= p.y + height) return;
        const cx = Math.max(b[o], Math.min(p.x, b[o + 3]));
        const cz = Math.max(b[o + 2], Math.min(p.z, b[o + 5]));
        let dx = p.x - cx, dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) return;
        if (d2 < 1e-8) {
          // centre inside the box: push along the shallowest axis
          const l = p.x - b[o], r = b[o + 3] - p.x, f = p.z - b[o + 2], k = b[o + 5] - p.z;
          const m = Math.min(l, r, f, k);
          if (m === l) p.x = b[o] - radius; else if (m === r) p.x = b[o + 3] + radius; else if (m === f) p.z = b[o + 2] - radius; else p.z = b[o + 5] + radius;
        } else {
          const d = Math.sqrt(d2);
          dx /= d; dz /= d;
          p.x = cx + dx * radius;
          p.z = cz + dz * radius;
        }
        hit = moved = true;
      });
      if (!moved) break;
    }
    return hit;
  }

  /** lowest box bottom above y at (x,z) (for head bumps) */
  ceiling(x: number, z: number, y: number, radius = 0.25): number {
    let best = Infinity;
    this.boxesIn(x - radius, z - radius, x + radius, z + radius, (i) => {
      const b = this.bmin, o = i * 6;
      if (x + radius < b[o] || x - radius > b[o + 3] || z + radius < b[o + 2] || z - radius > b[o + 5]) return;
      if (b[o + 1] >= y && b[o + 1] < best) best = b[o + 1];
    });
    return best;
  }

  /** ray vs boxes (grid walk) + terrain + optional water. dir must be normalised. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, water = false): RayHit {
    const hit: RayHit = { dist: maxDist, nx: 0, ny: 1, nz: 0, kind: "none", box: -1 };
    // boxes: walk cells along the ray
    const step = CELL * 0.5;
    const t = ++this.tick;
    const b = this.bmin;
    for (let s = 0; s <= hit.dist + step; s += step) {
      const x = ox + dx * s, z = oz + dz * s;
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let ix = cx - 1; ix <= cx + 1; ix++)
        for (let iz = cz - 1; iz <= cz + 1; iz++) {
          const a = this.grid.get(key(ix, iz));
          if (!a) continue;
          for (const i of a) {
            if (this.stamp[i] === t || this.disabled.has(i)) continue;
            this.stamp[i] = t;
            const o = i * 6;
            const r = rayBox(ox, oy, oz, dx, dy, dz, b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5]);
            if (r >= 0 && r < hit.dist) {
              hit.dist = r;
              hit.kind = "box";
              hit.box = i;
              const px = ox + dx * r, py = oy + dy * r, pz = oz + dz * r;
              const e = 0.01;
              hit.nx = Math.abs(px - b[o]) < e ? -1 : Math.abs(px - b[o + 3]) < e ? 1 : 0;
              hit.ny = Math.abs(py - b[o + 1]) < e ? -1 : Math.abs(py - b[o + 4]) < e ? 1 : 0;
              hit.nz = Math.abs(pz - b[o + 2]) < e ? -1 : Math.abs(pz - b[o + 5]) < e ? 1 : 0;
            }
          }
        }
      if (s > hit.dist) break;
    }
    // ramps (treated as thin slabs)
    const rs = Math.min(hit.dist, 200);
    for (let s = 0; s < rs; s += 1) {
      const x = ox + dx * s, y = oy + dy * s, z = oz + dz * s;
      let found = false;
      this.rampsIn(x, z, (i) => {
        const h = this.rampHeight(i, x, z);
        if (h > -1e9 && y < h && y > h - 0.4 && s < hit.dist) {
          hit.dist = s; hit.kind = "box"; hit.nx = 0; hit.ny = 1; hit.nz = 0; found = true;
        }
      });
      if (found) break;
    }
    // terrain: march then refine
    let prev = 0;
    const tstep = 2;
    for (let s = 0; s < hit.dist; s += tstep) {
      const x = ox + dx * s, y = oy + dy * s, z = oz + dz * s;
      const h = this.terrain(x, z);
      if (y < h) {
        let lo = prev, hi = s;
        for (let k = 0; k < 8; k++) {
          const m = (lo + hi) / 2;
          if (oy + dy * m < this.terrain(ox + dx * m, oz + dz * m)) hi = m; else lo = m;
        }
        hit.dist = hi;
        hit.kind = "terrain";
        const hx = ox + dx * hi, hz = oz + dz * hi;
        const gx = this.terrain(hx + 1, hz) - this.terrain(hx - 1, hz);
        const gz = this.terrain(hx, hz + 1) - this.terrain(hx, hz - 1);
        const l = Math.hypot(gx, 2, gz);
        hit.nx = -gx / l; hit.ny = 2 / l; hit.nz = -gz / l;
        break;
      }
      prev = s;
    }
    if (water && dy < 0 && oy > 0) {
      const tw = -oy / dy;
      if (tw < hit.dist) {
        hit.dist = tw; hit.kind = "water"; hit.nx = 0; hit.ny = 1; hit.nz = 0;
      }
    }
    return hit;
  }

  /** is there a clear line between two points (for AI vision) */
  los(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    const h = this.raycast(ax, ay, az, dx / d, dy / d, dz / d, d);
    return h.kind === "none" || h.dist >= d - 0.3;
  }

  /** is (x,y,z) inside a box (e.g. spawning) */
  inside(x: number, y: number, z: number) {
    let r = false;
    this.boxesIn(x, z, x, z, (i) => {
      const b = this.bmin, o = i * 6;
      if (x > b[o] && x < b[o + 3] && y > b[o + 1] && y < b[o + 4] && z > b[o + 2] && z < b[o + 5]) r = true;
    });
    return r;
  }
}

function key(cx: number, cz: number) {
  return (cx + 4096) * 8192 + (cz + 4096);
}

export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  let tmin = -Infinity, tmax = Infinity;
  if (Math.abs(dx) < 1e-9) { if (ox < x0 || ox > x1) return -1; } else {
    let a = (x0 - ox) / dx, b = (x1 - ox) / dx; if (a > b) [a, b] = [b, a];
    tmin = Math.max(tmin, a); tmax = Math.min(tmax, b);
  }
  if (Math.abs(dy) < 1e-9) { if (oy < y0 || oy > y1) return -1; } else {
    let a = (y0 - oy) / dy, b = (y1 - oy) / dy; if (a > b) [a, b] = [b, a];
    tmin = Math.max(tmin, a); tmax = Math.min(tmax, b);
  }
  if (Math.abs(dz) < 1e-9) { if (oz < z0 || oz > z1) return -1; } else {
    let a = (z0 - oz) / dz, b = (z1 - oz) / dz; if (a > b) [a, b] = [b, a];
    tmin = Math.max(tmin, a); tmax = Math.min(tmax, b);
  }
  if (tmax < Math.max(tmin, 0)) return -1;
  return tmin >= 0 ? tmin : -1;
}
