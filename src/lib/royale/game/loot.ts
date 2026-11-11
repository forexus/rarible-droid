// World loot: deterministic per-match rolls (same seed on every client), chests, drops, nearby rendering.
import * as THREE from "three";
import { LOOTN, type World } from "../world/world";
import { ammoBoxModel, chestModel, toon, weaponModel } from "./models";
import {
  AMMO_COLOR, AMMO_PICKUP, CONSUMABLES, def, hashSeed, makeWeapon, randomWeapon, RARITY, rng,
  type AmmoType, type Consumable, type WeaponItem,
} from "./weapons";

export type Item =
  | { t: "w"; w: WeaponItem }
  | { t: "a"; a: AmmoType; n: number }
  | { t: "c"; c: Consumable; n: number };

export type GroundItem = { id: string; x: number; y: number; z: number; item: Item };
export type Chest = { id: string; i: number; x: number; y: number; z: number; tier: number; ammo: boolean; open: boolean };

const AMMO_TYPES: AmmoType[] = ["light", "medium", "heavy", "shells", "rockets"];
const CONS: Consumable[] = ["bandage", "bandage", "medkit", "shieldsmall", "shieldsmall", "shieldbig", "grenade"];
const GRID = 50;

export function itemName(it: Item) {
  if (it.t === "w") return `${RARITY[it.w.rarity].name} ${def(it.w.def).name}`;
  if (it.t === "a") return `${it.n} ${it.a} ammo`;
  return `${it.n > 1 ? it.n + " " : ""}${CONSUMABLES[it.c].name}`;
}
export function itemColor(it: Item) {
  if (it.t === "w") return RARITY[it.w.rarity].color;
  if (it.t === "a") return AMMO_COLOR[it.a];
  return CONSUMABLES[it.c].color;
}

export class Loot {
  readonly group = new THREE.Group();
  items = new Map<string, GroundItem>();
  chests: Chest[] = [];
  private cells = new Map<number, string[]>();
  private chestCells = new Map<number, number[]>();
  private active = new Map<string, THREE.Object3D>();
  private activeChests = new Map<number, THREE.Object3D>();
  private taken = new Set<string>();
  private dropCounter = 0;

  constructor(private world: World, seed: number) {
    const L = world.loot;
    const n = L.length / LOOTN;
    for (let i = 0; i < n; i++) {
      const o = i * LOOTN;
      const x = L[o], y = L[o + 1], z = L[o + 2], tier = L[o + 3], kind = L[o + 4];
      if (kind === 1 || kind === 2) {
        const c: Chest = { id: "c" + i, i: this.chests.length, x, y, z, tier, ammo: kind === 2, open: false };
        this.chests.push(c);
        this.addCell(this.chestCells, x, z, c.i);
        continue;
      }
      const r = rng(hashSeed(seed, i, 7));
      const roll = r();
      if (roll < 0.06) continue; // empty spot keeps things varied
      if (roll < 0.62) {
        const w = randomWeapon(r, tier);
        this.add({ id: "f" + i, x, y, z, item: { t: "w", w } });
        this.add({ id: "f" + i + "a", x: x + 0.7, y, z: z + 0.3, item: { t: "a", a: def(w.def).ammo, n: AMMO_PICKUP[def(w.def).ammo] } });
      } else if (roll < 0.82) {
        const a = AMMO_TYPES[Math.floor(r() * AMMO_TYPES.length)];
        this.add({ id: "f" + i, x, y, z, item: { t: "a", a, n: AMMO_PICKUP[a] } });
      } else {
        const c = CONS[Math.floor(r() * CONS.length)];
        this.add({ id: "f" + i, x, y, z, item: { t: "c", c, n: c === "bandage" ? 5 : c === "grenade" ? 2 : 1 } });
      }
    }
    this.seed = seed;
  }
  private seed: number;

  private key(x: number, z: number) {
    return Math.floor(x / GRID) * 100000 + Math.floor(z / GRID);
  }
  private addCell<T>(m: Map<number, T[]>, x: number, z: number, v: T) {
    const k = this.key(x, z);
    const a = m.get(k);
    if (a) a.push(v); else m.set(k, [v]);
  }

  add(g: GroundItem) {
    if (this.taken.has(g.id)) return;
    this.items.set(g.id, g);
    this.addCell(this.cells, g.x, g.z, g.id);
  }

  /** items produced when a chest opens (deterministic so every client agrees) */
  chestContents(c: Chest): GroundItem[] {
    const r = rng(hashSeed(this.seed, c.i, 99));
    const out: GroundItem[] = [];
    const at = (k: number) => ({ x: c.x + Math.cos(k * 2.1) * 1.1, y: c.y, z: c.z + Math.sin(k * 2.1) * 1.1 });
    if (c.ammo) {
      for (let k = 0; k < 2; k++) {
        const a = AMMO_TYPES[Math.floor(r() * AMMO_TYPES.length)];
        out.push({ id: c.id + "_" + k, ...at(k), item: { t: "a", a, n: AMMO_PICKUP[a] * 2 } });
      }
      return out;
    }
    const w = randomWeapon(r, c.tier, c.tier >= 3 ? 1 : 0);
    out.push({ id: c.id + "_0", ...at(0), item: { t: "w", w } });
    const a = def(w.def).ammo;
    out.push({ id: c.id + "_1", ...at(1), item: { t: "a", a, n: AMMO_PICKUP[a] * 2 } });
    const cc = CONS[Math.floor(r() * CONS.length)];
    out.push({ id: c.id + "_2", ...at(2), item: { t: "c", c: cc, n: cc === "bandage" ? 5 : cc === "grenade" ? 3 : 1 } });
    return out;
  }

  openChest(idx: number) {
    const c = this.chests[idx];
    if (!c || c.open) return [];
    c.open = true;
    const m = this.activeChests.get(idx);
    if (m) {
      this.group.remove(m);
      this.activeChests.delete(idx);
    }
    const items = this.chestContents(c);
    for (const it of items) this.add(it);
    return items;
  }

  take(id: string) {
    this.taken.add(id);
    this.items.delete(id);
    const m = this.active.get(id);
    if (m) {
      this.group.remove(m);
      this.active.delete(id);
    }
  }

  newDropId(owner: string) {
    return `d_${owner}_${++this.dropCounter}_${Math.floor(Math.random() * 1e6)}`;
  }

  /** boss reward: mythic + legendary weapons and the keycard */
  bossDrop(bossId: string, x: number, y: number, z: number): GroundItem[] {
    const r = rng(hashSeed(this.seed, bossId.length * 31 + bossId.charCodeAt(0), 5));
    const pool = ["scar", "heavy50", "minigun", "homing", "handcannon", "burst", "pdw", "drum"];
    const m = makeWeapon(pool[Math.floor(r() * pool.length)], 5, r);
    const l = randomWeapon(r, 4, 1);
    return [
      { id: bossId + "_key", x, y, z, item: { t: "c", c: "keycard", n: 1 } },
      { id: bossId + "_m", x: x + 1.5, y, z, item: { t: "w", w: m } },
      { id: bossId + "_l", x: x - 1.5, y, z, item: { t: "w", w: l } },
      { id: bossId + "_h", x, y, z: z + 1.5, item: { t: "c", c: "shieldbig", n: 2 } },
    ];
  }

  forEachNear(x: number, z: number, r: number, cb: (g: GroundItem) => void) {
    const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID), z0 = Math.floor((z - r) / GRID), z1 = Math.floor((z + r) / GRID);
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const a = this.cells.get(cx * 100000 + cz);
        if (!a) continue;
        for (let k = a.length - 1; k >= 0; k--) {
          const g = this.items.get(a[k]);
          if (!g) {
            a.splice(k, 1);
            continue;
          }
          if ((g.x - x) ** 2 + (g.z - z) ** 2 <= r * r) cb(g);
        }
      }
  }

  chestsNear(x: number, z: number, r: number, cb: (c: Chest) => void) {
    const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID), z0 = Math.floor((z - r) / GRID), z1 = Math.floor((z + r) / GRID);
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const a = this.chestCells.get(cx * 100000 + cz);
        if (!a) continue;
        for (const i of a) {
          const c = this.chests[i];
          if (!c.open && (c.x - x) ** 2 + (c.z - z) ** 2 <= r * r) cb(c);
        }
      }
  }

  /** move every pickup and chest by a rigid transform (the planet mode re-centres its simulation bubble) */
  remap(m: THREE.Matrix4) {
    const v = new THREE.Vector3();
    this.cells.clear();
    for (const g of this.items.values()) {
      v.set(g.x, g.y, g.z).applyMatrix4(m);
      g.x = v.x; g.y = v.y; g.z = v.z;
      this.addCell(this.cells, g.x, g.z, g.id);
    }
    this.chestCells.clear();
    for (const c of this.chests) {
      v.set(c.x, c.y, c.z).applyMatrix4(m);
      c.x = v.x; c.y = v.y; c.z = v.z;
      this.addCell(this.chestCells, c.x, c.z, c.i);
    }
    for (const o of this.active.values()) this.group.remove(o);
    for (const o of this.activeChests.values()) this.group.remove(o);
    this.active.clear();
    this.activeChests.clear();
  }

  /** keep meshes only for loot near the camera */
  update(cam: THREE.Vector3, t: number) {
    const keep = new Set<string>();
    this.forEachNear(cam.x, cam.z, 80, (g) => {
      if (Math.abs(g.y - cam.y) > 60) return;
      keep.add(g.id);
      if (!this.active.has(g.id)) {
        const m = this.itemMesh(g.item);
        m.position.set(g.x, g.y, g.z);
        this.group.add(m);
        this.active.set(g.id, m);
      }
    });
    for (const [id, m] of this.active) {
      if (!keep.has(id)) {
        this.group.remove(m);
        this.active.delete(id);
      } else {
        const spin = m.userData.spin as THREE.Object3D | undefined;
        if (spin) {
          spin.rotation.y = t * 1.4;
          spin.position.y = 0.55 + Math.sin(t * 2 + m.position.x) * 0.08;
        }
      }
    }
    const keepC = new Set<number>();
    this.chestsNear(cam.x, cam.z, 120, (c) => {
      keepC.add(c.i);
      if (!this.activeChests.has(c.i)) {
        const m = c.ammo ? ammoBoxModel() : chestModel();
        m.position.set(c.x, c.y, c.z);
        m.rotation.y = c.i * 1.7;
        this.group.add(m);
        this.activeChests.set(c.i, m);
      }
    });
    for (const [i, m] of this.activeChests) {
      if (!keepC.has(i)) {
        this.group.remove(m);
        this.activeChests.delete(i);
      } else if (!this.chests[i].ammo) {
        m.children[2].scale.setScalar(1 + Math.sin(t * 4) * 0.03);
      }
    }
  }

  private itemMesh(it: Item) {
    const root = new THREE.Group();
    const spin = new THREE.Group();
    root.add(spin);
    root.userData.spin = spin;
    const color = itemColor(it);
    if (it.t === "w") {
      const w = weaponModel(def(it.w.def).cls, color, it.w.def);
      w.scale.setScalar(1.5);
      w.rotation.y = Math.PI / 2;
      spin.add(w);
      if (it.w.rarity >= 2) {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.35, it.w.rarity >= 4 ? 14 : 5, 8, 1, true),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
        );
        beam.position.y = it.w.rarity >= 4 ? 7 : 2.5;
        root.add(beam);
      }
    } else if (it.t === "a") {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.3), toon(color));
      spin.add(b);
    } else {
      const g = it.c === "keycard" ? new THREE.BoxGeometry(0.6, 0.38, 0.05) : it.c === "grenade" ? new THREE.SphereGeometry(0.2, 10, 8) : new THREE.CylinderGeometry(0.16, 0.2, 0.42, 10);
      spin.add(new THREE.Mesh(g, toon(color, it.c === "keycard" ? "#6a6400" : undefined)));
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    root.add(ring);
    return root;
  }
}
