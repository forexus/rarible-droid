// Chunked LOD terrain with toon shading, biome vertex colours and crack-hiding skirts.
import * as THREE from "three";
import type { World } from "./world";
import { terrainMaterial } from "./materials";

const CHUNK_CELLS = 64;
const LODS = [1, 2, 4, 8, 16];

type Chunk = { cx: number; cz: number; mesh: THREE.Mesh; lod: number; geos: (THREE.BufferGeometry | null)[] };

export class Terrain {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];
  private world: World;
  private n: number;
  private cell: number;
  private mat: THREE.MeshStandardMaterial;
  private colors: Float32Array;

  constructor(world: World) {
    this.world = world;
    this.cell = world.size / (world.res - 1);
    this.n = (world.res - 1) / CHUNK_CELLS;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of world.buildings) if (b.poi === "city") { x0 = Math.min(x0, b.x - 30); z0 = Math.min(z0, b.z - 30); x1 = Math.max(x1, b.x + 30); z1 = Math.max(z1, b.z + 30); }
    this.mat = terrainMaterial(isFinite(x0) ? new THREE.Vector4(x0, z0, x1, z1) : undefined);
    this.colors = this.buildColors();
    for (let cz = 0; cz < this.n; cz++)
      for (let cx = 0; cx < this.n; cx++) {
        const mesh = new THREE.Mesh(undefined, this.mat);
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        mesh.visible = false;
        this.group.add(mesh);
        this.chunks.push({ cx, cz, mesh, lod: -1, geos: LODS.map(() => null) });
      }
  }

  /** biome colour per heightmap sample */
  private buildColors() {
    const { res, heights: h } = this.world;
    const c = new Float32Array(res * res * 3);
    const sand = new THREE.Color("#e8d4a2"), wetSand = new THREE.Color("#c9ad7a"), grass = new THREE.Color("#7aa94a"),
      lush = new THREE.Color("#4f8a3a"), jungle = new THREE.Color("#2d6232"), rock = new THREE.Color("#7f766a"),
      ash = new THREE.Color("#4b4442"), reef = new THREE.Color("#d8c89a"), deep = new THREE.Color("#1d4f5c"), dirt = new THREE.Color("#a98656");
    const tmp = new THREE.Color();
    for (let z = 0; z < res; z++)
      for (let x = 0; x < res; x++) {
        const i = z * res + x;
        const y = h[i];
        const gx = h[z * res + Math.min(res - 1, x + 1)] - h[z * res + Math.max(0, x - 1)];
        const gz = h[Math.min(res - 1, z + 1) * res + x] - h[Math.max(0, z - 1) * res + x];
        const slope = Math.hypot(gx, gz) / (2 * this.cell);
        const n = hash2(x, z);
        if (y < -0.2) tmp.copy(reef).lerp(deep, Math.min(1, -y / 25));
        else if (y < 1.2) tmp.copy(wetSand).lerp(sand, y / 1.2);
        else if (y < 3.2) tmp.copy(sand).lerp(grass, (y - 1.2) / 2);
        else if (y < 60) tmp.copy(grass).lerp(lush, Math.min(1, (y - 3.2) / 40 + n * 0.3));
        else tmp.copy(lush).lerp(jungle, Math.min(1, (y - 60) / 80 + n * 0.2));
        if (y > 260) tmp.lerp(rock, Math.min(1, (y - 260) / 80));
        if (y > 420) tmp.lerp(ash, Math.min(1, (y - 420) / 60));
        if (slope > 0.55 && y > 2) tmp.lerp(slope > 1.1 ? rock : dirt, Math.min(1, (slope - 0.55) * 1.6));
        tmp.multiplyScalar(0.94 + n * 0.12);
        c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
      }
    return c;
  }

  private buildGeo(cx: number, cz: number, step: number) {
    const { res, heights: h, size } = this.world;
    const seg = CHUNK_CELLS / step;
    const vn = (seg + 1) * (seg + 1);
    const skirt = seg * 4 + 4;
    const pos = new Float32Array((vn + skirt * 2) * 3);
    const col = new Float32Array((vn + skirt * 2) * 3);
    const idx: number[] = [];
    const x0 = cx * CHUNK_CELLS, z0 = cz * CHUNK_CELLS;
    let v = 0;
    for (let j = 0; j <= seg; j++)
      for (let i = 0; i <= seg; i++) {
        const gx = x0 + i * step, gz = z0 + j * step;
        const k = gz * res + gx;
        pos[v * 3] = gx * this.cell - size / 2;
        pos[v * 3 + 1] = h[k];
        pos[v * 3 + 2] = gz * this.cell - size / 2;
        col[v * 3] = this.colors[k * 3]; col[v * 3 + 1] = this.colors[k * 3 + 1]; col[v * 3 + 2] = this.colors[k * 3 + 2];
        v++;
      }
    for (let j = 0; j < seg; j++)
      for (let i = 0; i < seg; i++) {
        const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
        idx.push(a, c, d, a, d, b);
      }
    // skirts
    const edge: number[] = [];
    for (let i = 0; i <= seg; i++) edge.push(i);
    for (let j = 1; j <= seg; j++) edge.push(j * (seg + 1) + seg);
    for (let i = seg - 1; i >= 0; i--) edge.push(seg * (seg + 1) + i);
    for (let j = seg - 1; j >= 1; j--) edge.push(j * (seg + 1));
    edge.push(0);
    const base = v;
    for (const e of edge) {
      pos[v * 3] = pos[e * 3]; pos[v * 3 + 1] = pos[e * 3 + 1] - 12 * step; pos[v * 3 + 2] = pos[e * 3 + 2];
      col[v * 3] = col[e * 3]; col[v * 3 + 1] = col[e * 3 + 1]; col[v * 3 + 2] = col[e * 3 + 2];
      v++;
    }
    for (let k = 0; k < edge.length - 1; k++) {
      const a = edge[k], b = edge[k + 1], c = base + k, d = base + k + 1;
      idx.push(a, c, b, b, c, d, a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(col.subarray(0, v * 3), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  update(cam: THREE.Vector3, viewDist: number) {
    const span = CHUNK_CELLS * this.cell;
    for (const c of this.chunks) {
      const mx = (c.cx + 0.5) * span - this.world.size / 2;
      const mz = (c.cz + 0.5) * span - this.world.size / 2;
      const d = Math.max(0, Math.hypot(mx - cam.x, mz - cam.z) - span * 0.7);
      if (d > viewDist) {
        c.mesh.visible = false;
        continue;
      }
      const hh = Math.max(0, cam.y - 150) * 1.2;
      const e = d + hh;
      const lod = e < 450 ? 0 : e < 1100 ? 1 : e < 2200 ? 2 : e < 4000 ? 3 : 4;
      if (lod !== c.lod) {
        let g = c.geos[lod];
        if (!g) g = c.geos[lod] = this.buildGeo(c.cx, c.cz, LODS[lod]);
        c.mesh.geometry = g;
        c.lod = lod;
        // free very detailed geometry when far
        if (lod >= 3 && c.geos[0]) {
          c.geos[0].dispose();
          c.geos[0] = null;
        }
      }
      c.mesh.visible = true;
    }
  }
}

function hash2(x: number, z: number) {
  let h = (x * 374761393 + z * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
