// Merges every building box / staircase into chunked meshes, builds road ribbons and keycard doors.
import * as THREE from "three";
import { BOX, RAMP, type World } from "./world";
import { architectureMaterial, stylized } from "./materials";

const CH = 375;

export class Writer {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  sty: number[] = [];
  idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], color: THREE.Color, style: number, shade = 1) {
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(color.r * shade, color.g * shade, color.b * shade);
      this.sty.push(style);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: THREE.Color, style: number, skipBottom = true) {
    // +y
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], color, style === 2 || style === 1 ? 0 : style, 1.0);
    if (!skipBottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color, 0, 0.8);
    // +x / -x
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], color, style, 0.95);
    this.quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0], color, style, 0.95);
    // +z / -z
    this.quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], [0, 0, 1], color, style, 0.9);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1], color, style, 0.9);
  }
  geometry() {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aStyle", new THREE.Float32BufferAttribute(this.sty, 1));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

type ArchChunk = { x: number; z: number; shell: THREE.Mesh | null; detail: THREE.Mesh | null };

export class Architecture {
  readonly group = new THREE.Group();
  readonly doors = new Map<number, THREE.Mesh>();
  private chunks: ArchChunk[] = [];
  private mat = architectureMaterial();

  constructor(world: World, skipExterior: Set<number> = new Set()) {
    const skipBox = new Set<number>();
    for (const b of world.buildings) {
      if (!skipExterior.has(b.id)) continue;
      for (let i = b.b0; i < b.b1; i++) {
        const o = i * BOX;
        const sx = world.boxes[o + 3], sy = world.boxes[o + 4], sz = world.boxes[o + 5];
        // exterior walls (thin + tall) and roof trims are replaced by the model
        if ((Math.min(sx, sz) <= 0.4 && sy > 2.0) || (sy < 0.5 && world.boxes[o + 1] > b.top - 0.2 && world.boxes[o + 1] < b.top + 1.4 && Math.max(sx, sz) > b.w * 0.9)) skipBox.add(i);
      }
    }
    const pal = world.palette.map((p) => new THREE.Color(p.c));
    const doorSet = new Set(world.doors.map((d) => d.box));
    const n = Math.ceil(world.size / CH);
    const shells = new Map<number, Writer>();
    const details = new Map<number, Writer>();
    const get = (m: Map<number, Writer>, x: number, z: number) => {
      const cx = Math.max(0, Math.min(n - 1, Math.floor((x + world.size / 2) / CH)));
      const cz = Math.max(0, Math.min(n - 1, Math.floor((z + world.size / 2) / CH)));
      const k = cz * n + cx;
      let w = m.get(k);
      if (!w) m.set(k, (w = new Writer()));
      return w;
    };
    const B = world.boxes;
    const nb = B.length / BOX;
    for (let i = 0; i < nb; i++) {
      const o = i * BOX;
      const cx = B[o], cy = B[o + 1], cz = B[o + 2], sx = B[o + 3] / 2, sy = B[o + 4] / 2, sz = B[o + 5] / 2, c = B[o + 6];
      const kind = world.palette[c]?.k ?? 0;
      if (skipBox.has(i)) continue;
      if (doorSet.has(i)) {
        const g = new THREE.BoxGeometry(sx * 2, sy * 2, sz * 2);
        const m = new THREE.Mesh(g, stylized({ color: pal[c], emissive: new THREE.Color("#3a2a00") }));
        m.position.set(cx, cy, cz);
        m.castShadow = true;
        this.doors.set(i, m);
        this.group.add(m);
        continue;
      }
      let style = kind === 1 ? 1 : kind === 2 ? 3 : kind === 3 ? 4 : 0;
      const thin = Math.min(sx, sz) <= 0.2 && sy > 1.6;
      if (style === 0 && thin && (c === 0 || c === 1 || c === 3 || c === 4 || c === 5 || c === 6 || c === 12 || c === 9)) style = 2;
      const interior = sy < 0.2 && cy > 2.5 && (c === 27 || c === 13 || c === 7); // floor slabs
      const w = get(interior ? details : shells, cx, cz);
      w.box(cx - sx, cy - sy, cz - sz, cx + sx, cy + sy, cz + sz, pal[c], style, cy - sy > -5);
    }
    // stairs / gangways / bridge decks
    const R = world.ramps;
    const nr = R.length / RAMP;
    const tmp = new THREE.Vector3();
    for (let i = 0; i < nr; i++) {
      const o = i * RAMP;
      const ax = R[o], ay = R[o + 1], az = R[o + 2], bx = R[o + 3], by = R[o + 4], bz = R[o + 5], wd = R[o + 6] / 2, c = R[o + 7];
      const rk = world.palette[c]?.k ?? 0;
      if (rk === 8) continue; // bridge decks are drawn as one continuous mesh per bridge (buildBridges)
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const ux = dx / len, uz = dz / len;
      const px = -uz * wd, pz = ux * wd;
      const rise = by - ay;
      const stairs = len < 16 && Math.abs(rise) > 1 && rk !== 7;
      const w = get(stairs ? details : shells, (ax + bx) / 2, (az + bz) / 2);
      const col = pal[c];
      if (stairs) {
        const steps = Math.max(2, Math.round(Math.abs(rise) / 0.22));
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps, t1 = (s + 1) / steps;
          const yTop = ay + rise * (rise > 0 ? t1 : t0);
          const x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1;
          const shade = s % 2 ? 0.92 : 1;
          w.quad([x0 + px, yTop, z0 + pz], [x1 + px, yTop, z1 + pz], [x1 - px, yTop, z1 - pz], [x0 - px, yTop, z0 - pz], [0, 1, 0], col, 0, shade);
          const yPrev = ay + rise * (rise > 0 ? t0 : t1);
          const fx = rise > 0 ? x0 : x1, fz = rise > 0 ? z0 : z1;
          const nx = rise > 0 ? -ux : ux, nz = rise > 0 ? -uz : uz;
          w.quad([fx - px, yPrev - 0.02, fz - pz], [fx + px, yPrev - 0.02, fz + pz], [fx + px, yTop, fz + pz], [fx - px, yTop, fz - pz], [nx, 0, nz], col, 0, 0.85);
        }
        // underside
        w.quad([ax - px, ay - 0.25, az - pz], [bx - px, by - 0.25, bz - pz], [bx + px, by - 0.25, bz + pz], [ax + px, ay - 0.25, az + pz], [0, -1, 0], col, 0, 0.75);
      } else {
        const th = 0.5;
        tmp.set(-rise * ux, len, -rise * uz).normalize();
        w.quad([ax + px, ay, az + pz], [bx + px, by, bz + pz], [bx - px, by, bz - pz], [ax - px, ay, az - pz], [tmp.x, tmp.y, tmp.z], col, 0, 1);
        w.quad([ax - px, ay - th, az - pz], [ax - px, ay, az - pz], [bx - px, by, bz - pz], [bx - px, by - th, bz - pz], [-px / wd, 0, -pz / wd], col, 0, 0.85);
        w.quad([bx + px, by - th, bz + pz], [bx + px, by, bz + pz], [ax + px, ay, az + pz], [ax + px, ay - th, az + pz], [px / wd, 0, pz / wd], col, 0, 0.85);
        w.quad([ax + px, ay - th, az + pz], [ax - px, ay - th, az - pz], [bx - px, by - th, bz - pz], [bx + px, by - th, bz + pz], [0, -1, 0], col, 0, 0.7);
      }
    }
    const keys = new Set([...shells.keys(), ...details.keys()]);
    for (const k of keys) {
      const cx = k % n, cz = Math.floor(k / n);
      const ch: ArchChunk = { x: (cx + 0.5) * CH - world.size / 2, z: (cz + 0.5) * CH - world.size / 2, shell: null, detail: null };
      const s = shells.get(k)?.geometry();
      if (s) {
        ch.shell = new THREE.Mesh(s, this.mat);
        ch.shell.castShadow = ch.shell.receiveShadow = true;
        this.group.add(ch.shell);
      }
      const d = details.get(k)?.geometry();
      if (d) {
        ch.detail = new THREE.Mesh(d, this.mat);
        ch.detail.receiveShadow = true;
        ch.detail.castShadow = true;
        this.group.add(ch.detail);
      }
      this.chunks.push(ch);
    }
    this.group.add(buildRoads(world));
    this.group.add(buildBridges(world));
  }

  openDoor(box: number) {
    const m = this.doors.get(box);
    if (m) m.visible = false;
  }

  update(cam: THREE.Vector3, viewDist: number) {
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z) - CH * 0.71;
      if (c.shell) c.shell.visible = d < viewDist;
      if (c.detail) c.detail.visible = d < 420;
    }
  }
}

export function roadTexture() {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 256;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#4a4d55";
  g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = Math.random() < 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.05)";
    g.fillRect(Math.random() * 64, Math.random() * 256, 2, 2);
  }
  g.fillStyle = "#e9e6dc";
  g.fillRect(2, 0, 2, 256);
  g.fillRect(60, 0, 2, 256);
  g.fillStyle = "#fbf000";
  g.fillRect(30, 0, 4, 150);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildRoads(world: World) {
  const grp = new THREE.Group();
  const tex = roadTexture();
  // one depth offset per layer so overlapping ribbons at junctions never z-fight: main roads draw over streets
  const mats = [0, 1, 2, 3].map((k) => stylized({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 - k, polygonOffsetUnits: -4 - k * 2 }));
  let ri = 0;
  for (const r of world.roads) {
    const mat = mats[(r as { kind?: string }).kind === "street" ? 0 : 1 + (ri++ % 3)];
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    let dist = 0;
    const p = r.pts;
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[2] - a[2];
      const l = Math.hypot(tx, tz) || 1;
      tx /= l; tz /= l;
      const nx = -tz * r.w / 2, nz = tx * r.w / 2;
      if (i > 0) dist += Math.hypot(p[i][0] - p[i - 1][0], p[i][2] - p[i - 1][2]);
      const y = p[i][1] + 0.18;
      pos.push(p[i][0] + nx, y, p[i][2] + nz, p[i][0] - nx, y, p[i][2] - nz);
      uv.push(0, dist / 18, 1, dist / 18);
      if (i > 0) {
        const k = (i - 1) * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    grp.add(m);
  }
  return grp;
}

/** continuous bridge decks (top, sides, underside) following each bridge's centreline, no gaps at bends */
function buildBridges(world: World) {
  const w = new Writer();
  const col = new THREE.Color("#8d8a84");
  const under = new THREE.Color("#6e6b66");
  for (const f of world.features) {
    if (f.type !== "bridge" || f.pts.length < 2) continue;
    const P = f.pts;
    const half = f.w / 2;
    const L: number[][] = [], Rr: number[][] = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[2] - a[2];
      const l = Math.hypot(tx, tz) || 1;
      tx /= l; tz /= l;
      const y = P[i][1] - 0.05;
      L.push([P[i][0] - tz * half, y, P[i][2] + tx * half]);
      Rr.push([P[i][0] + tz * half, y, P[i][2] - tx * half]);
    }
    const th = 1.1;
    for (let i = 0; i < P.length - 1; i++) {
      const l0 = L[i], l1 = L[i + 1], r0 = Rr[i], r1 = Rr[i + 1];
      const dn = (p: number[]) => [p[0], p[1] - th, p[2]];
      w.quad(l0, l1, r1, r0, [0, 1, 0], col, 0, 1);
      w.quad(dn(l0), l0, l1, dn(l1), [-(r0[0] - l0[0]) / f.w, 0, -(r0[2] - l0[2]) / f.w], col, 0, 0.85);
      w.quad(dn(r1), r1, r0, dn(r0), [(r0[0] - l0[0]) / f.w, 0, (r0[2] - l0[2]) / f.w], col, 0, 0.85);
      w.quad(dn(l0), dn(r0), dn(r1), dn(l1), [0, -1, 0], under, 0, 0.7);
    }
  }
  const g = w.geometry();
  const grp = new THREE.Group();
  if (g) {
    const mat = architectureMaterial();
    mat.side = THREE.DoubleSide;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    grp.add(m);
  }
  return grp;
}
