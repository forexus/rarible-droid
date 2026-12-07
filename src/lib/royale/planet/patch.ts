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
    const s = d.multiplyScalar(this.planet.R + this.planet.ground(d));
    return this.f.toLocal(s, _l).y;
  }
  /** on a slope the feet rest on the uphill edge of the footprint, so a body never sinks into the hillside */
  ground(x: number, z: number, y: number, stepUp = 0.55, radius = 0.25) {
    let g = super.ground(x, z, y, stepUp, radius);
    if (radius <= 0.6) {
      const r = 0.3;
      const t = Math.max(this.terrain(x + r, z), this.terrain(x - r, z), this.terrain(x, z + r), this.terrain(x, z - r));
      if (t > g && t < g + 0.6) g = t;
    }
    return g;
  }
}
const _w = new THREE.Vector3();
const _l = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);

export class Patch {
  frame: Frame;
  col: Collision;
  /** door boxes in this patch: patch box index -> part index */
  doors = new Map<number, number>();
  /** the flat World the collision (and the battle royale simulation) sees */
  world: World;

  constructor(public planet: Planet, dir: THREE.Vector3, openDoors: Set<number> = new Set(), radius = PATCH_R) {
    this.frame = new Frame(dir, planet.R);
    const R = planet.R;
    const F = this.frame;
    const boxes: number[] = [], ramps: number[] = [], trees: number[] = [], yaws: number[] = [];
    const cosLim = Math.cos((radius + 80) / R);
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
    const rocks: number[] = [];
    const q = new THREE.Quaternion(), qy = new THREE.Quaternion(), ex = new THREE.Vector3(), ez = new THREE.Vector3();
    planet.data.trees.forEach((t, id) => {
      tmp.set(t[0], t[1], t[2]);
      if (tmp.dot(F.u) < Math.cos(radius / R)) return;
      planet.surface(tmp, a, -0.1);
      F.toLocal(a, b);
      trees.push(b.x, b.y, b.z, t[3], t[4]);
      if (t[3] === 3) {
        // the boulder exactly as PlanetTrees draws it: sunk 0.25 m, turned by its index
        q.setFromUnitVectors(_Y, tmp.normalize());
        q.multiply(qy.setFromAxisAngle(_Y, (id * 2.399) % (Math.PI * 2)));
        ex.set(1, 0, 0).applyQuaternion(q);
        ez.set(0, 0, 1).applyQuaternion(q);
        rocks.push(b.x, b.y - 0.15, b.z, t[4], ex.dot(F.e), ex.dot(F.s), ez.dot(F.e), ez.dot(F.s));
      }
    });
    // POIs, the keycard bunker and the boss lairs in patch coordinates
    const pois = planet.data.pois.map((q) => {
      F.toLocal(tmp.set(q.d[0], q.d[1], q.d[2]).multiplyScalar(R), a);
      // the tangent plane folds the far side of the globe back over the centre: push those POIs away
      if (tmp.normalize().dot(F.u) < Math.cos(1.0)) a.set(1e7, 0, 1e7);
      return { id: q.id, name: q.name, x: a.x, z: a.z, r: q.r, tier: q.tier, desc: q.desc };
    });
    const doorsList: World["doors"] = [];
    let bunker = { x: 0, y: -9999, z: 0, door: -1 };
    for (const bi of doorBoxes) {
      const o = bi * 7;
      bunker = { x: boxes[o], y: boxes[o + 1], z: boxes[o + 2], door: bi };
      doorsList.push({ id: "bunker", box: bi, keycard: true, name: "Command Bunker" });
    }
    const bosses = (planet.data.bosses ?? []).map((b) => {
      F.toLocal(tmp.set(b.d[0], b.d[1], b.d[2]).normalize().multiplyScalar(R + b.y), a);
      return { id: b.id, name: b.name, x: a.x, y: a.y, z: a.z, hp: b.hp, poi: b.poi, style: b.style };
    });
    const world = {
      size: 1e7, res: 2, hmin: 0, hmax: 1, lava: -999, heights: new Float32Array(4), palette: planet.data.palette, pois, roads: [],
      boxes: Float32Array.from(boxes), ramps: Float32Array.from(ramps), buildings: [], doors: doorsList, bunker,
      bosses, vehicles: [], loot: new Float32Array(0), trees: Float32Array.from(trees), features: [],
      boxYaw: Float32Array.from(yaws), rocks: Float32Array.from(rocks),
    } as unknown as World;
    this.world = world;
    this.col = new PatchCollision(world, planet, F);
    for (const i of doorBoxes) if (openDoors.has(this.doors.get(i)!)) this.col.disabled.add(i);
  }
}
