// Collision on the sphere: around the player we build a flat "patch" in a local frame. Every building,
// bridge segment, wall and tree within PATCH_R is transformed into that frame (neighbouring frames agree
// to about a degree, so boxes stay axis-aligned), and terrain comes from the sphere. The stock
// Collision class and character controller then work unchanged in patch coordinates.
import * as THREE from "three";
import { Collision } from "../world/collision";
import type { World } from "../world/world";
import { Frame, type Planet } from "./data";

export const PATCH_R = 230;
export const REANCHOR = 40;

class PatchCollision extends Collision {
  constructor(world: World, private planet: Planet, private f: Frame) {
    super(world);
  }
  terrain(x: number, z: number) {
    const w = this.f.toWorld(x, 0, z, _w);
    const d = w.normalize();
    const s = d.multiplyScalar(this.planet.R + this.planet.height(d));
    return this.f.toLocal(s, _l).y;
  }
}
const _w = new THREE.Vector3();
const _l = new THREE.Vector3();

export class Patch {
  frame: Frame;
  col: Collision;
  /** door boxes in this patch: patch box index -> part index */
  doors = new Map<number, number>();

  constructor(public planet: Planet, dir: THREE.Vector3, openDoors: Set<number> = new Set()) {
    this.frame = new Frame(dir, planet.R);
    const R = planet.R;
    const F = this.frame;
    const boxes: number[] = [], ramps: number[] = [], trees: number[] = [], yaws: number[] = [];
    const cosLim = Math.cos((PATCH_R + 80) / R);
    const pf = new Frame();
    const tmp = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), pd = new THREE.Vector3();
    const doorBoxes: number[] = [];
    planet.data.parts.forEach((p, pi) => {
      pd.set(p.d[0], p.d[1], p.d[2]);
      if (pd.dot(F.u) < cosLim) return;
      pf.set(pd, R, p.yaw ?? 0);
      // yaw of the part's x axis inside the patch frame: boxes become oriented boxes there
      const yaw = Math.atan2(pf.e.dot(F.s), pf.e.dot(F.e));
      p.boxes.forEach((bx, bi) => {
        pf.toWorld(bx[0], bx[1], bx[2], tmp);
        F.toLocal(tmp, a);
        boxes.push(a.x, a.y, a.z, bx[3], bx[4], bx[5], bx[6]);
        yaws.push(yaw);
        if (p.door === bi) {
          doorBoxes.push(boxes.length / 7 - 1);
          this.doors.set(boxes.length / 7 - 1, pi);
        }
      });
      for (const bx of p.deco ?? []) {
        pf.toWorld(bx[0], bx[1], bx[2], tmp);
        F.toLocal(tmp, a);
        boxes.push(a.x, a.y, a.z, bx[3], bx[4], bx[5], 0);
        yaws.push(yaw);
      }
      for (const r of p.ramps) {
        pf.toWorld(r[0], r[1], r[2], tmp);
        F.toLocal(tmp, a);
        pf.toWorld(r[3], r[4], r[5], tmp);
        F.toLocal(tmp, b);
        ramps.push(a.x, a.y, a.z, b.x, b.y, b.z, r[6], r[7]);
      }
    });
    for (const t of planet.data.trees) {
      tmp.set(t[0], t[1], t[2]);
      if (tmp.dot(F.u) < Math.cos(PATCH_R / R)) continue;
      planet.surface(tmp, a, -0.1);
      F.toLocal(a, b);
      trees.push(b.x, b.y, b.z, t[3], t[4]);
    }
    const world = {
      size: 1e7, res: 2, hmin: 0, hmax: 1, lava: -999, heights: new Float32Array(4), palette: planet.data.palette, pois: [], roads: [],
      boxes: Float32Array.from(boxes), ramps: Float32Array.from(ramps), buildings: [], doors: [], bunker: { x: 0, y: 0, z: 0, door: -1 },
      bosses: [], vehicles: [], loot: new Float32Array(0), trees: Float32Array.from(trees), features: [],
      boxYaw: Float32Array.from(yaws),
    } as unknown as World;
    this.col = new PatchCollision(world, planet, F);
    for (const i of doorBoxes) if (openDoors.has(this.doors.get(i)!)) this.col.disabled.add(i);
  }
}
