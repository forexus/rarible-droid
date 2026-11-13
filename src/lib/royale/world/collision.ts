// Kinematic collision world: terrain heightfield + axis-aligned boxes (walls, floors, rocks, tree trunks)
// + sloped "ramps" (every staircase, gangway and bridge deck). Spatial hash for fast queries.
import { BOX, RAMP, TREEN, type World, terrainHeight } from "./world";

const CELL = 16;
const ROCK = 8;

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
  /** boulders as the shape they are drawn with: x, y (origin), z, scale, then the rock's own x and z axes in this frame */
  private rocks: Float32Array;
  private kgrid = new Map<number, number[]>();
  disabled = new Set<number>();
  /** rotated boxes: per box [cx, cz, cos, sin, halfX, halfZ]; rot[i*6+4] = 0 marks an axis-aligned box */
  rot: Float32Array;
  /** extra dynamic boxes (vehicles parked etc. not used for now) */

  constructor(world: World) {
    this.world = world;
    const nb = world.boxes.length / BOX;
    const nt = world.trees.length / TREEN;
    this.n = nb + nt;
    this.bmin = new Float32Array(this.n * 6);
    this.rot = new Float32Array(this.n * 6);
    const yaw = (world as World & { boxYaw?: Float32Array }).boxYaw;
    const rocks = (world as World & { rocks?: Float32Array }).rocks;
    for (let i = 0; i < nb; i++) {
      const o = i * BOX;
      const cx = world.boxes[o], cy = world.boxes[o + 1], cz = world.boxes[o + 2];
      const sx = world.boxes[o + 3] / 2, sy = world.boxes[o + 4] / 2, sz = world.boxes[o + 5] / 2;
      const a = yaw ? yaw[i] : 0;
      if (Math.abs(a) > 1e-3) {
        const c = Math.cos(a), sn = Math.sin(a);
        const r = this.rot;
        r[i * 6] = cx; r[i * 6 + 1] = cz; r[i * 6 + 2] = c; r[i * 6 + 3] = sn; r[i * 6 + 4] = sx; r[i * 6 + 5] = sz;
        const ex = Math.abs(c) * sx + Math.abs(sn) * sz, ez = Math.abs(sn) * sx + Math.abs(c) * sz;
        this.setBox(i, cx - ex, cy - sy, cz - ez, cx + ex, cy + sy, cz + ez);
      } else this.setBox(i, cx - sx, cy - sy, cz - sz, cx + sx, cy + sy, cz + sz);
    }
    for (let t = 0; t < nt; t++) {
      const o = t * TREEN;
      const x = world.trees[o], y = world.trees[o + 1], z = world.trees[o + 2], ty = world.trees[o + 3], s = world.trees[o + 4];
      // boulders: where the rock's real shape is known (rocks, below) only its solid core is a box; you stand on the dome
      const r = ty === 2 ? 0 : ty === 3 ? (rocks ? 0.6 : 0.85) * s : 0.35 * s;
      const h = ty === 0 ? 9 * s : ty === 1 ? 7 * s : ty === 3 ? (rocks ? 0.8 : 1.1) * s - 0.15 : ty === 4 ? 4.5 * s : 0;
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
    if (rocks)
      for (let i = 0; i < rocks.length / ROCK; i++) {
        const o = i * ROCK, rr = rocks[o + 3] * 1.6;
        this.insert(this.kgrid, i, rocks[o] - rr, rocks[o + 2] - rr, rocks[o] + rr, rocks[o + 2] + rr);
      }
    this.rocks = rocks ?? new Float32Array(0);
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

  /** rotated box? then write its local (x, z) into _lc and return true */
  private local(i: number, x: number, z: number) {
    const r = this.rot, o = i * 6;
    if (r[o + 4] === 0) return false;
    const dx = x - r[o], dz = z - r[o + 1];
    _lc[0] = dx * r[o + 2] + dz * r[o + 3];
    _lc[1] = -dx * r[o + 3] + dz * r[o + 2];
    return true;
  }
  private footprint(i: number, x: number, z: number, radius: number) {
    if (this.local(i, x, z)) {
      const r = this.rot, o = i * 6;
      return Math.abs(_lc[0]) <= r[o + 4] + radius && Math.abs(_lc[1]) <= r[o + 5] + radius;
    }
    const b = this.bmin, o = i * 6;
    return !(x + radius < b[o] || x - radius > b[o + 3] || z + radius < b[o + 2] || z - radius > b[o + 5]);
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

  /** top of boulder i at (x,z): the same bumpy dome the mesh is made from, or -Infinity beside it */
  rockHeight(i: number, x: number, z: number) {
    const k = this.rocks, o = i * ROCK, s = k[o + 3];
    const dx = (x - k[o]) / s, dz = (z - k[o + 2]) / s;
    const u = dx * k[o + 4] + dz * k[o + 5], w = dx * k[o + 6] + dz * k[o + 7];
    if (u * u + w * w > 2.4) return -Infinity;
    let n = 1, y0 = 0;
    for (let it = 0; it < 4; it++) {
      const x0 = u / n, z0 = w / n, q = 1.44 - x0 * x0 - z0 * z0;
      if (q <= 0) return -Infinity;
      y0 = Math.sqrt(q);
      n = 1 + 0.18 * Math.sin(x0 * 3.1) * Math.cos(z0 * 2.7) + 0.1 * Math.sin(y0 * 5.3);
    }
    return k[o + 1] + (n * y0 * 0.75 + 0.5) * 0.85 * s;
  }
  private rocksIn(x: number, z: number, cb: (i: number) => void) {
    const a = this.kgrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (a) for (const i of a) cb(i);
  }

  /**
   * Highest walkable surface below y + stepUp at (x,z). Uses a small footprint radius so you can stand on edges.
   */
  ground(x: number, z: number, y: number, stepUp = 0.55, radius = 0.25): number {
    let best = this.terrain(x, z);
    const lim = y + stepUp;
    this.boxesIn(x - radius, z - radius, x + radius, z + radius, (i) => {
      const b = this.bmin, o = i * 6;
      if (!this.footprint(i, x, z, radius)) return;
      const top = b[o + 4];
      if (top <= lim && top > best) best = top;
    });
    this.rampsIn(x, z, (i) => {
      const h = this.rampHeight(i, x, z, 0.1);
      if (h <= lim && h > best) best = h;
    });
    if (this.rocks.length)
      this.rocksIn(x, z, (i) => {
        const h = this.rockHeight(i, x, z);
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
        if (this.local(i, p.x, p.z)) {
          const r = this.rot;
          const hx = r[o + 4], hz = r[o + 5], lx = _lc[0], lz = _lc[1];
          const qx = Math.max(-hx, Math.min(lx, hx)), qz = Math.max(-hz, Math.min(lz, hz));
          let ddx = lx - qx, ddz = lz - qz;
          const dd2 = ddx * ddx + ddz * ddz;
          if (dd2 >= radius * radius) return;
          let nx = lx, nz = lz;
          if (dd2 < 1e-8) {
            const m = Math.min(lx + hx, hx - lx, lz + hz, hz - lz);
            if (m === lx + hx) nx = -hx - radius; else if (m === hx - lx) nx = hx + radius; else if (m === lz + hz) nz = -hz - radius; else nz = hz + radius;
          } else {
            const d = Math.sqrt(dd2);
            ddx /= d; ddz /= d;
            nx = qx + ddx * radius;
            nz = qz + ddz * radius;
          }
          p.x = r[o] + nx * r[o + 2] - nz * r[o + 3];
          p.z = r[o + 1] + nx * r[o + 3] + nz * r[o + 2];
          hit = moved = true;
          return;
        }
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
    // boulders: where the rock face is too tall to step onto, slide back out along the radius
    if (this.rocks.length)
      this.rocksIn(p.x, p.z, (i) => {
        const k = this.rocks, o = i * ROCK;
        if (k[o + 1] >= p.y + height) return;
        let dx = p.x - k[o], dz = p.z - k[o + 2];
        const d = Math.hypot(dx, dz) || 1e-3;
        dx /= d; dz /= d;
        for (let it = 0; it < 40; it++) {
          let tall = false;
          for (const [ox, oz] of [[0, 0], [-dx * radius, -dz * radius]]) if (this.rockHeight(i, p.x + ox, p.z + oz) > p.y + stepUp) tall = true;
          if (!tall) break;
          p.x += dx * 0.08;
          p.z += dz * 0.08;
          hit = true;
        }
      });
    return hit;
  }

  /** lowest box bottom above y at (x,z) (for head bumps) */
  ceiling(x: number, z: number, y: number, radius = 0.25): number {
    let best = Infinity;
    this.boxesIn(x - radius, z - radius, x + radius, z + radius, (i) => {
      const b = this.bmin, o = i * 6;
      if (!this.footprint(i, x, z, radius)) return;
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
            const R6 = this.rot;
            if (R6[o + 4] !== 0) {
              const c = R6[o + 2], sn = R6[o + 3];
              const lox = (ox - R6[o]) * c + (oz - R6[o + 1]) * sn, loz = -(ox - R6[o]) * sn + (oz - R6[o + 1]) * c;
              const ldx = dx * c + dz * sn, ldz = -dx * sn + dz * c;
              const rr = rayBox(lox, oy, loz, ldx, dy, ldz, -R6[o + 4], b[o + 1], -R6[o + 5], R6[o + 4], b[o + 4], R6[o + 5]);
              if (rr >= 0 && rr < hit.dist) {
                hit.dist = rr; hit.kind = "box"; hit.box = i;
                const px = lox + ldx * rr, py = oy + dy * rr, pz = loz + ldz * rr, e = 0.01;
                const lnx = Math.abs(px + R6[o + 4]) < e ? -1 : Math.abs(px - R6[o + 4]) < e ? 1 : 0;
                const lnz = Math.abs(pz + R6[o + 5]) < e ? -1 : Math.abs(pz - R6[o + 5]) < e ? 1 : 0;
                hit.nx = lnx * c - lnz * sn; hit.nz = lnx * sn + lnz * c;
                hit.ny = Math.abs(py - b[o + 1]) < e ? -1 : Math.abs(py - b[o + 4]) < e ? 1 : 0;
              }
              continue;
            }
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
      if (y <= b[o + 1] || y >= b[o + 4]) return;
      if (this.local(i, x, z)) {
        if (Math.abs(_lc[0]) < this.rot[o + 4] && Math.abs(_lc[1]) < this.rot[o + 5]) r = true;
      } else if (x > b[o] && x < b[o + 3] && z > b[o + 2] && z < b[o + 5]) r = true;
    });
    return r;
  }
}

const _lc = new Float32Array(2);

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
