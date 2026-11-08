// Dense ground foliage (grass tufts, leafy plants, bushes, ferns) scattered deterministically
// around the camera at runtime, so the jungle looks lush up close without bloating the map file.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Collision } from "./collision";
import type { World } from "./world";
import { bentCard, foliageMaterial, leafyPlant, tint } from "./vegetation";
import { leafTex, tuftTex, frondTex } from "./textures";

const STEP = 2.6;
const RADIUS = 95;

function tuft() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(1.3, 0.9);
    p.translate(0, 0.42, 0);
    p.rotateY((i / 3) * Math.PI);
    parts.push(tint(p, "#ffffff"));
  }
  return mergeGeometries(parts)!;
}

function fern() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const c = bentCard(1.6, 0.5, 0.9, 0.9, 4);
    c.rotateY((i / 7) * Math.PI * 2);
    parts.push(tint(c, "#ffffff"));
  }
  return mergeGeometries(parts)!;
}

function hash(x: number, z: number, k: number) {
  let h = (x * 374761393 + z * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export class Clutter {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[];
  private caps = [5200, 900, 900];
  private last = new THREE.Vector3(1e9, 0, 0);
  private roadMask: Uint8Array;
  private maskRes: number;
  private city: [number, number, number, number];

  constructor(private world: World, private col: Collision) {
    const geos = [tuft(), leafyPlant().leaves!, fern()];
    const mats = [foliageMaterial(tuftTex(), 0.08, 2.5), foliageMaterial(leafTex(), 0.05, 2.5), foliageMaterial(frondTex(), 0.06, 2.5)];
    this.meshes = geos.map((g, i) => {
      const m = new THREE.InstancedMesh(g, mats[i], this.caps[i]);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = i > 0;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    });
    // coarse road raster so plants stay off the tarmac
    this.maskRes = Math.ceil(world.size / 4);
    this.roadMask = new Uint8Array(this.maskRes * this.maskRes);
    for (const r of world.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, , az] = r.pts[i], [bx, , bz] = r.pts[i + 1];
        const L = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t <= L; t += 2) {
          const x = ax + ((bx - ax) * t) / L, z = az + ((bz - az) * t) / L;
          for (let ox = -r.w / 2 - 2; ox <= r.w / 2 + 2; ox += 2)
            for (let oz = -r.w / 2 - 2; oz <= r.w / 2 + 2; oz += 2) this.mark(x + ox, z + oz);
        }
      }
    }
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of world.buildings) if (b.poi === "city") { x0 = Math.min(x0, b.x - 30); z0 = Math.min(z0, b.z - 30); x1 = Math.max(x1, b.x + 30); z1 = Math.max(z1, b.z + 30); }
    this.city = [x0, z0, x1, z1];
  }

  private mark(x: number, z: number) {
    const ix = Math.floor((x + this.world.size / 2) / 4), iz = Math.floor((z + this.world.size / 2) / 4);
    if (ix >= 0 && iz >= 0 && ix < this.maskRes && iz < this.maskRes) this.roadMask[iz * this.maskRes + ix] = 1;
  }
  private onRoad(x: number, z: number) {
    const ix = Math.floor((x + this.world.size / 2) / 4), iz = Math.floor((z + this.world.size / 2) / 4);
    return ix >= 0 && iz >= 0 && ix < this.maskRes && iz < this.maskRes && this.roadMask[iz * this.maskRes + ix] === 1;
  }

  update(center: THREE.Vector3, visible: boolean) {
    this.group.visible = visible;
    if (!visible || center.distanceToSquared(this.last) < 14 * 14) return;
    this.last.copy(center);
    const counts = [0, 0, 0];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const [cx0, cz0, cx1, cz1] = this.city;
    const gx0 = Math.floor((center.x - RADIUS) / STEP), gx1 = Math.floor((center.x + RADIUS) / STEP);
    const gz0 = Math.floor((center.z - RADIUS) / STEP), gz1 = Math.floor((center.z + RADIUS) / STEP);
    for (let gz = gz0; gz <= gz1; gz++)
      for (let gx = gx0; gx <= gx1; gx++) {
        const h0 = hash(gx, gz, 1);
        const x = (gx + hash(gx, gz, 2)) * STEP, z = (gz + hash(gx, gz, 3)) * STEP;
        if ((x - center.x) ** 2 + (z - center.z) ** 2 > RADIUS * RADIUS) continue;
        if (x > cx0 && x < cx1 && z > cz0 && z < cz1) continue;
        const y = this.col.terrain(x, z);
        if (y < 2.2 || y > 330) continue;
        const slope = Math.abs(this.col.terrain(x + 1.5, z) - y) + Math.abs(this.col.terrain(x, z + 1.5) - y);
        if (slope > 1.4 || this.onRoad(x, z)) continue;
        let kind = -1;
        const jungle = y > 25 ? 1 : 0.6;
        if (h0 < 0.5) kind = 0;
        else if (h0 < 0.5 + 0.07 * jungle) kind = 1;
        else if (h0 < 0.5 + 0.11 * jungle) kind = 2;
        if (kind < 0 || counts[kind] >= this.caps[kind]) continue;
        let blocked = false;
        this.col.boxesIn(x - 0.5, z - 0.5, x + 0.5, z + 0.5, (i) => {
          const b = this.col.bmin;
          if (b[i * 6 + 4] > y + 0.15 && b[i * 6 + 1] < y + 1.5) blocked = true;
        });
        if (blocked) continue;
        q.setFromAxisAngle(up, hash(gx, gz, 4) * Math.PI * 2);
        const sc = kind === 0 ? 0.8 + hash(gx, gz, 5) * 0.7 : 0.7 + hash(gx, gz, 5) * 0.8;
        m4.compose(v.set(x, y - 0.05, z), q, s.set(sc, sc, sc));
        this.meshes[kind].setMatrixAt(counts[kind]++, m4);
      }
    this.meshes.forEach((m, i) => {
      m.count = counts[i];
      m.instanceMatrix.needsUpdate = true;
    });
  }
}
