// Procedural stylised models: droid characters (with animation), weapons, vehicles, loot.
import * as THREE from "three";
import { asset, packed } from "../assets";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { cutMaterial } from "../world/materials";
import { stylized } from "../world/materials";
import { def, RARITY, type WeaponClass } from "./weapons";
import type { VehicleType } from "../world/world";

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function toon(color: string, emissive?: string) {
  const k = color + (emissive ?? "");
  let m = matCache.get(k);
  if (!m) {
    m = stylized({ color, });
    if (emissive) m.emissive = new THREE.Color(emissive);
    matCache.set(k, m);
  }
  return m;
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

// ------------------------------------------------------------------------------------------------
// Droid character
// ------------------------------------------------------------------------------------------------
export type Rig = {
  root: THREE.Group;
  body: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group; foreL: THREE.Group; foreR: THREE.Group;
  legL: THREE.Group; legR: THREE.Group; shinL: THREE.Group; shinR: THREE.Group;
  hand: THREE.Group;
  glider: THREE.Group;
  weapon: THREE.Object3D | null;
  weaponId: string;
  phase: number;
  scale: number;
};

export type AnimState = {
  speed: number;      // horizontal m/s
  crouch: boolean;
  air: boolean;
  swim: boolean;
  sky: boolean;
  glide: boolean;
  aim: number;        // pitch radians
  firing: boolean;
  dead: boolean;
  driving: boolean;
};

export function makeDroid(color: string, accent = "#fbf000", scale = 1): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const shell = toon(color);
  const dark = toon("#2b2e36");
  const visor = toon(accent, accent === "#fbf000" ? "#5a5600" : "#300000");
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  body.add(hips);
  hips.add(mesh(new THREE.BoxGeometry(0.42, 0.2, 0.26), dark));
  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);
  torso.add(mesh(new THREE.CapsuleGeometry(0.29, 0.3, 4, 12), shell, 0, 0.32, 0));
  torso.add(mesh(new THREE.BoxGeometry(0.36, 0.16, 0.1), visor, 0, 0.42, -0.2)); // chest stripe
  torso.add(mesh(new THREE.BoxGeometry(0.34, 0.42, 0.18), dark, 0, 0.32, 0.25)); // backpack
  const head = new THREE.Group();
  head.position.y = 0.78;
  torso.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.3, 20, 14), shell, 0, 0.12, 0));
  head.add(mesh(new THREE.BoxGeometry(0.42, 0.13, 0.14), visor, 0, 0.14, -0.22));
  head.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22), dark, 0.12, 0.38, 0));
  head.add(mesh(new THREE.SphereGeometry(0.035), visor, 0.12, 0.5, 0));
  const limb = (len: number, r: number, m: THREE.Material) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CapsuleGeometry(r, len, 3, 8), m, 0, -len / 2, 0));
    return g;
  };
  const armL = limb(0.28, 0.075, shell), armR = limb(0.28, 0.075, shell);
  armL.position.set(-0.33, 0.55, 0); armR.position.set(0.33, 0.55, 0);
  torso.add(armL, armR);
  const foreL = limb(0.26, 0.065, dark), foreR = limb(0.26, 0.065, dark);
  foreL.position.y = foreR.position.y = -0.36;
  armL.add(foreL); armR.add(foreR);
  const hand = new THREE.Group();
  hand.position.y = -0.36;
  foreR.add(hand);
  const legL = limb(0.36, 0.09, dark), legR = limb(0.36, 0.09, dark);
  legL.position.set(-0.13, -0.05, 0); legR.position.set(0.13, -0.05, 0);
  hips.add(legL, legR);
  const shinL = limb(0.34, 0.08, shell), shinR = limb(0.34, 0.08, shell);
  shinL.position.y = shinR.position.y = -0.45;
  legL.add(shinL); legR.add(shinR);
  shinL.add(mesh(new THREE.BoxGeometry(0.16, 0.08, 0.26), dark, 0, -0.45, -0.04));
  shinR.add(mesh(new THREE.BoxGeometry(0.16, 0.08, 0.26), dark, 0, -0.45, -0.04));
  // glider
  const glider = new THREE.Group();
  const wing = new THREE.Mesh(new THREE.ConeGeometry(2.2, 1.2, 3, 1), toon(accent));
  wing.rotation.x = Math.PI / 2;
  wing.scale.set(1, 1, 0.12);
  wing.position.set(0, 2.3, 0);
  glider.add(wing);
  glider.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.3), dark, -0.5, 1.6, 0), mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.3), dark, 0.5, 1.6, 0));
  glider.visible = false;
  root.add(glider);
  root.scale.setScalar(scale * 1.3);
  return { root, body, hips, torso, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, hand, glider, weapon: null, weaponId: "", phase: 0, scale };
}

export function setRigWeapon(rig: Rig, id: string, rarity: number) {
  if (rig.weaponId === id + rarity) return;
  if (rig.weapon) rig.hand.remove(rig.weapon);
  rig.weapon = null;
  rig.weaponId = id + rarity;
  if (!id) return;
  const w = weaponModel(def(id).cls, RARITY[rarity]?.color ?? "#ccc");
  w.rotation.x = -Math.PI / 2;
  w.position.set(0, -0.05, -0.05);
  rig.hand.add(w);
  rig.weapon = w;
}

const lerp = THREE.MathUtils.lerp;

export function animateRig(rig: Rig, s: AnimState, dt: number) {
  const k = Math.min(1, dt * 12);
  rig.phase += dt * (s.swim ? 3 : Math.min(14, 2 + s.speed * 1.7));
  const p = rig.phase;
  const walk = Math.min(1, s.speed / 3);
  const swing = Math.sin(p) * 0.75 * walk;
  rig.glider.visible = s.glide;
  if (s.dead) {
    rig.body.rotation.x = lerp(rig.body.rotation.x, -Math.PI / 2, k * 0.5);
    rig.body.position.y = lerp(rig.body.position.y, 0.25, k * 0.5);
    return;
  }
  rig.body.rotation.x = lerp(rig.body.rotation.x, s.sky ? -1.2 : s.swim ? -1.1 : s.glide ? -0.2 : 0, k);
  rig.body.position.y = lerp(rig.body.position.y, s.crouch ? -0.35 : s.swim ? -0.6 : s.driving ? -0.45 : 0, k);
  rig.hips.position.y = 0.95 + (s.air || s.swim ? 0 : Math.abs(Math.sin(p)) * 0.05 * walk);
  if (s.sky) {
    rig.armL.rotation.set(0, 0, 1.2); rig.armR.rotation.set(0, 0, -1.2);
    rig.legL.rotation.x = 0.3 + Math.sin(p * 0.6) * 0.15; rig.legR.rotation.x = 0.3 - Math.sin(p * 0.6) * 0.15;
    return;
  }
  if (s.swim) {
    rig.armL.rotation.set(Math.sin(p) * 1.4 + 1.4, 0, 0.2); rig.armR.rotation.set(-Math.sin(p) * 1.4 + 1.4, 0, -0.2);
    rig.legL.rotation.x = Math.sin(p * 2) * 0.4; rig.legR.rotation.x = -Math.sin(p * 2) * 0.4;
    return;
  }
  const crouchBend = s.crouch ? 0.9 : 0;
  rig.legL.rotation.x = lerp(rig.legL.rotation.x, (s.driving ? 1.4 : swing) + crouchBend * 0.6, k);
  rig.legR.rotation.x = lerp(rig.legR.rotation.x, (s.driving ? 1.4 : -swing) + crouchBend * 0.6, k);
  rig.shinL.rotation.x = lerp(rig.shinL.rotation.x, -((s.driving ? 1.4 : Math.max(0, -Math.sin(p)) * walk * 1.1) + crouchBend), k);
  rig.shinR.rotation.x = lerp(rig.shinR.rotation.x, -((s.driving ? 1.4 : Math.max(0, Math.sin(p)) * walk * 1.1) + crouchBend), k);
  // upper body aims the weapon
  const armed = !!rig.weapon;
  rig.torso.rotation.x = lerp(rig.torso.rotation.x, armed ? s.aim * 0.5 : 0, k);
  rig.head.rotation.x = lerp(rig.head.rotation.x, s.aim * 0.4, k);
  if (armed) {
    const kick = s.firing ? Math.sin(p * 9) * 0.06 : 0;
    rig.armR.rotation.set(1.45 + s.aim * 0.6 + kick, 0, 0.1);
    rig.foreR.rotation.set(0.1, 0, 0);
    rig.armL.rotation.set(1.35 + s.aim * 0.6, 0, -0.5);
    rig.foreL.rotation.set(0.3, 0, 0);
  } else {
    rig.armR.rotation.set(-swing * 0.8, 0, 0.08);
    rig.armL.rotation.set(swing * 0.8, 0, -0.08);
    rig.foreR.rotation.set(0.3 * walk, 0, 0);
    rig.foreL.rotation.set(0.3 * walk, 0, 0);
  }
  if (rig.weapon) rig.weapon.visible = !s.driving;
}

// ------------------------------------------------------------------------------------------------
// Weapons
// ------------------------------------------------------------------------------------------------
const weaponCache = new Map<string, THREE.Group>();
export function weaponModel(cls: WeaponClass, color: string) {
  const k = cls + color;
  const c = weaponCache.get(k);
  if (c) return c.clone();
  const g = new THREE.Group();
  const metal = toon("#30343c");
  const acc = toon(color, color);
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material = metal) => g.add(mesh(new THREE.BoxGeometry(sx, sy, sz), m, x, y, z));
  // weapons point toward -z, grip at origin
  switch (cls) {
    case "pistol": box(0.06, 0.1, 0.24, 0, 0.06, -0.06); box(0.05, 0.14, 0.07, 0, -0.03, 0.02, acc); break;
    case "smg": box(0.07, 0.11, 0.46, 0, 0.06, -0.12); box(0.05, 0.18, 0.06, 0, -0.06, -0.12, acc); box(0.05, 0.12, 0.06, 0, -0.03, 0.04); break;
    case "ar": box(0.07, 0.12, 0.8, 0, 0.06, -0.2); box(0.06, 0.2, 0.08, 0, -0.07, -0.2, acc); box(0.06, 0.12, 0.22, 0, 0.03, 0.26, acc); box(0.04, 0.06, 0.2, 0, 0.15, -0.15); break;
    case "shotgun": box(0.08, 0.1, 0.85, 0, 0.06, -0.25); box(0.07, 0.07, 0.3, 0, -0.01, -0.35, acc); box(0.07, 0.13, 0.25, 0, 0.02, 0.24, toon("#7a5232")); break;
    case "dmr": box(0.07, 0.11, 0.95, 0, 0.06, -0.28); box(0.05, 0.08, 0.3, 0, 0.17, -0.1, acc); box(0.06, 0.13, 0.25, 0, 0.02, 0.28); break;
    case "sniper": box(0.07, 0.1, 1.25, 0, 0.06, -0.4); box(0.07, 0.09, 0.36, 0, 0.18, -0.12, acc); box(0.06, 0.13, 0.28, 0, 0.02, 0.3, toon("#6a4a2a")); break;
    case "lmg": box(0.11, 0.15, 1.0, 0, 0.06, -0.25); box(0.16, 0.16, 0.18, 0, -0.06, -0.15, acc); box(0.07, 0.13, 0.25, 0, 0.03, 0.3); break;
    case "launcher": {
      const t = mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.1, 10), toon("#4d5a3a"), 0, 0.12, -0.2);
      t.rotation.x = Math.PI / 2;
      g.add(t);
      box(0.06, 0.16, 0.06, 0, -0.02, 0, acc);
      box(0.06, 0.16, 0.06, 0, -0.02, -0.3, acc);
      break;
    }
  }
  weaponCache.set(k, g);
  return g.clone();
}

// ------------------------------------------------------------------------------------------------
// Loot pickups
// ------------------------------------------------------------------------------------------------
export function chestModel() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(1.2, 0.6, 0.75), toon("#8b5a2b"), 0, 0.3, 0));
  const lid = mesh(new THREE.BoxGeometry(1.24, 0.25, 0.8), toon("#a86d33"), 0, 0.72, 0);
  g.add(lid);
  g.add(mesh(new THREE.BoxGeometry(1.26, 0.1, 0.82), toon("#fbf000", "#6a6400"), 0, 0.6, 0));
  g.add(mesh(new THREE.BoxGeometry(0.18, 0.2, 0.05), toon("#fbf000", "#6a6400"), 0, 0.55, -0.41));
  return g;
}

export function ammoBoxModel() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.9, 0.45, 0.5), toon("#5d6b3e"), 0, 0.23, 0));
  g.add(mesh(new THREE.BoxGeometry(0.92, 0.08, 0.52), toon("#c9c35a"), 0, 0.42, 0));
  return g;
}

// ------------------------------------------------------------------------------------------------
// Vehicles (all face -z)
// ------------------------------------------------------------------------------------------------
export type VehicleModel = { group: THREE.Group; wheels: THREE.Object3D[]; steer?: THREE.Object3D[]; rotor?: THREE.Object3D; tail?: THREE.Object3D; turret?: THREE.Object3D; barrel?: THREE.Object3D; seat: THREE.Vector3 };

function wheel(r: number, w: number) {
  const g = new THREE.Group();
  const t = mesh(new THREE.CylinderGeometry(r, r, w, 12), toon("#22252b"));
  t.rotation.z = Math.PI / 2;
  g.add(t);
  const hub = mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w + 0.02, 8), toon("#c9ccd3"));
  hub.rotation.z = Math.PI / 2;
  g.add(hub);
  return g;
}

const CAR_COLORS = ["#ff4d4d", "#3fa4ff", "#fbf000", "#ffffff", "#5fd35a", "#ff8a1f", "#c06bff", "#2b2e36"];
const SUPERCAR_COLORS = ["#fbf000", "#c8102e", "#f4f4f2", "#14306b", "#141414", "#2f7d5b"];

/** imported car models (converted with tools/royale/blender_vehicle.py) */
const carGltf = new Map<string, THREE.Object3D>();
export async function loadCarModels() {
  const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
  const loader = new GLTFLoader().setDRACOLoader(draco);
  await Promise.all(
    [["maserati", asset(packed ? "vehicles/maserati.gltf.json" : "vehicles/maserati.glb")]].map(async ([id, url]) => {
      try {
        const g = await loader.loadAsync(url);
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          m.receiveShadow = true;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mm) => {
            const sm = mm as THREE.MeshStandardMaterial;
            if (/glass/.test(sm.name)) { sm.transparent = true; sm.opacity = Math.min(sm.opacity, 0.55); sm.roughness = 0.05; sm.metalness = 0.4; }
            if (sm.name === "paint") { sm.metalness = 0.55; sm.roughness = 0.22; }
            if (sm.name === "chrome" || sm.name === "silver") { sm.metalness = 0.95; sm.roughness = 0.18; }
            cutMaterial(sm);
          });
        });
        carGltf.set(id, g.scene);
      } catch {
        /* keep the procedural stand-in */
      }
    }),
  );
  draco.dispose();
}

function importedCar(id: string, seed: number): VehicleModel | null {
  const src = carGltf.get(id);
  if (!src) return null;
  const obj = src.clone(true);
  const paint = new THREE.Color(SUPERCAR_COLORS[seed % SUPERCAR_COLORS.length]);
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (Array.isArray(m.material)) m.material = m.material.map((mm) => recolor(mm as THREE.MeshStandardMaterial, paint));
    else m.material = recolor(m.material as THREE.MeshStandardMaterial, paint);
  });
  const group = new THREE.Group();
  group.add(obj);
  const wheels: THREE.Object3D[] = [];
  const steer: THREE.Object3D[] = [];
  for (const k of ["FL", "FR", "RL", "RR"]) {
    const w = obj.getObjectByName("wheel_" + k);
    if (!w) continue;
    // steer on a parent pivot, spin on the wheel itself
    const pivot = new THREE.Group();
    pivot.position.copy(w.position);
    w.parent!.add(pivot);
    w.position.set(0, 0, 0);
    pivot.add(w);
    wheels.push(w);
    if (k[0] === "F") steer.push(pivot);
  }
  return { group, wheels, steer, seat: new THREE.Vector3(-0.38, 0.2, 0.2) };
}

function recolor(m: THREE.MeshStandardMaterial, c: THREE.Color) {
  if (m.name !== "paint") return m;
  const n = m.clone();
  n.color.copy(c);
  cutMaterial(n);
  return n;
}

export function vehicleModel(type: VehicleType, seed = 0): VehicleModel {
  const g = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const paint = toon(CAR_COLORS[seed % CAR_COLORS.length]);
  const dark = toon("#2b2e36");
  const glass = toon("#9fd8ff", "#1a3a50");
  const add = (o: THREE.Object3D) => (g.add(o), o);
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material) => add(mesh(new THREE.BoxGeometry(sx, sy, sz), m, x, y, z));
  const wheelsAt = (r: number, w: number, xs: number, y: number, zs: number[]) => {
    for (const z of zs) for (const x of [-xs, xs]) {
      const wh = wheel(r, w);
      wh.position.set(x, y, z);
      g.add(wh);
      wheels.push(wh);
    }
  };
  if (type === "maserati") {
    const imported = importedCar("maserati", seed);
    if (imported) return imported;
    type = "sports";
  }
  let seat = new THREE.Vector3(0, 0.6, 0);
  const res: VehicleModel = { group: g, wheels, seat };
  switch (type) {
    case "car":
      box(2, 0.7, 4.3, 0, 0.75, 0, paint); box(1.8, 0.65, 2.2, 0, 1.4, 0.2, glass); box(1.82, 0.08, 2.0, 0, 1.75, 0.2, paint);
      box(1.6, 0.12, 0.08, 0, 0.8, -2.16, toon("#fffbe0", "#888855")); wheelsAt(0.4, 0.3, 0.95, 0.4, [-1.4, 1.4]); seat = new THREE.Vector3(-0.4, 0.75, 0.3); break;
    case "sports":
      box(2.05, 0.55, 4.5, 0, 0.6, 0, paint); box(1.7, 0.45, 1.8, 0, 1.08, 0.4, glass); box(2.1, 0.08, 0.5, 0, 1.2, 2.1, dark);
      wheelsAt(0.38, 0.32, 1.0, 0.38, [-1.5, 1.5]); seat = new THREE.Vector3(-0.4, 0.5, 0.4); break;
    case "jeep":
      box(2.1, 0.8, 4.0, 0, 0.95, 0, toon("#5f6b45")); box(2.0, 0.08, 0.08, 0, 1.95, -0.5, dark); box(0.08, 0.9, 0.08, -0.95, 1.5, -0.5, dark); box(0.08, 0.9, 0.08, 0.95, 1.5, -0.5, dark);
      box(2.0, 0.08, 0.08, 0, 1.95, 1.3, dark); box(0.08, 0.9, 0.08, -0.95, 1.5, 1.3, dark); box(0.08, 0.9, 0.08, 0.95, 1.5, 1.3, dark);
      wheelsAt(0.5, 0.4, 1.05, 0.5, [-1.3, 1.3]); seat = new THREE.Vector3(-0.45, 1.0, 0.3); break;
    case "truck":
      box(2.4, 1.6, 2.2, 0, 1.6, -2.4, paint); box(2.2, 0.7, 0.1, 0, 2.0, -3.52, glass); box(2.5, 0.4, 5.5, 0, 0.9, 1.1, dark);
      box(2.5, 1.6, 4.8, 0, 1.9, 1.5, toon("#c9a26a")); wheelsAt(0.55, 0.45, 1.15, 0.55, [-2.6, 0.8, 2.6]); seat = new THREE.Vector3(-0.5, 1.4, -2.2); break;
    case "moto":
      box(0.3, 0.45, 1.6, 0, 0.75, 0, paint); box(0.32, 0.18, 0.7, 0, 1.0, 0.2, dark); box(0.7, 0.06, 0.06, 0, 1.15, -0.65, dark);
      { const f = wheel(0.38, 0.14); f.position.set(0, 0.38, -0.85); g.add(f); wheels.push(f); const b = wheel(0.38, 0.16); b.position.set(0, 0.38, 0.8); g.add(b); wheels.push(b); }
      seat = new THREE.Vector3(0, 0.55, 0.2); break;
    case "boat": {
      for (const x of [-0.9, 0.9]) {
        const t = mesh(new THREE.CapsuleGeometry(0.42, 3.4, 4, 10), toon("#ff6a1f"), x, 0.35, 0);
        t.rotation.x = Math.PI / 2;
        g.add(t);
      }
      const nose = mesh(new THREE.SphereGeometry(0.9, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon("#ff6a1f"), 0, 0.2, -2.1);
      nose.scale.set(1, 0.5, 0.8);
      g.add(nose);
      box(1.4, 0.15, 3.6, 0, 0.2, 0.1, dark);
      box(0.5, 0.7, 0.5, 0, 0.6, 2.05, toon("#2b2e36"));
      seat = new THREE.Vector3(0, 0.3, 1.2);
      break;
    }
    case "heli":
    case "apache": {
      const apache = type === "apache";
      const body = mesh(new THREE.CapsuleGeometry(apache ? 0.85 : 1.25, apache ? 4.2 : 2.6, 6, 12), apache ? toon("#4f5a3c") : toon("#3fa4ff"), 0, 1.6, 0);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      box(apache ? 1.2 : 1.9, 0.9, 1.6, 0, 2.0, -1.4, glass);
      const boom = mesh(new THREE.CylinderGeometry(0.22, 0.35, 5.5, 8), apache ? toon("#4f5a3c") : toon("#3fa4ff"), 0, 1.9, 4.3);
      boom.rotation.x = Math.PI / 2;
      g.add(boom);
      box(0.1, 1.4, 0.8, 0.12, 2.5, 6.8, dark);
      const rotor = new THREE.Group();
      rotor.position.set(0, 3.15, 0);
      for (let i = 0; i < 4; i++) {
        const b = mesh(new THREE.BoxGeometry(0.35, 0.05, 6.6), dark);
        b.position.z = 3.3;
        const piv = new THREE.Group();
        piv.rotation.y = (i * Math.PI) / 2;
        piv.add(b);
        rotor.add(piv);
      }
      g.add(rotor);
      const tail = new THREE.Group();
      tail.position.set(0.3, 2.5, 6.9);
      const tb = mesh(new THREE.BoxGeometry(0.05, 1.6, 0.2), dark);
      tail.add(tb);
      g.add(tail);
      box(0.1, 0.1, 3.4, -0.9, 0.15, 0, dark); box(0.1, 0.1, 3.4, 0.9, 0.15, 0, dark);
      if (apache) {
        box(3.4, 0.12, 0.8, 0, 1.6, 0.2, dark);
        for (const x of [-1.5, 1.5]) {
          const pod = mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.2, 8), toon("#30343c"), x, 1.35, 0.2);
          pod.rotation.x = Math.PI / 2;
          g.add(pod);
        }
        const gun = mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), dark, 0, 0.8, -2.4);
        gun.rotation.x = Math.PI / 2;
        g.add(gun);
      }
      res.rotor = rotor;
      res.tail = tail;
      seat = new THREE.Vector3(0, 1.3, -1.2);
      break;
    }
    case "tank": {
      const camo = toon("#62704a");
      box(3.4, 1.0, 6.4, 0, 1.0, 0, camo);
      box(0.8, 0.9, 6.8, -1.6, 0.6, 0, dark); box(0.8, 0.9, 6.8, 1.6, 0.6, 0, dark);
      for (let i = -3; i <= 3; i++) for (const x of [-1.6, 1.6]) { const w = wheel(0.38, 0.82); w.position.set(x, 0.45, i * 0.95); g.add(w); wheels.push(w); }
      const turret = new THREE.Group();
      turret.position.set(0, 1.5, 0.3);
      turret.add(mesh(new THREE.BoxGeometry(2.3, 0.9, 2.8), camo, 0, 0.45, 0));
      turret.add(mesh(new THREE.BoxGeometry(0.6, 0.3, 0.6), toon("#fbf000"), 0.6, 1.0, 0.5));
      const barrel = new THREE.Group();
      barrel.position.set(0, 0.5, -1.3);
      const bm = mesh(new THREE.CylinderGeometry(0.14, 0.18, 4.2, 10), dark, 0, 0, -2.1);
      bm.rotation.x = Math.PI / 2;
      barrel.add(bm);
      turret.add(barrel);
      g.add(turret);
      res.turret = turret;
      res.barrel = barrel;
      seat = new THREE.Vector3(0, 1.8, 0.5);
      break;
    }
  }
  res.seat = seat;
  return res;
}

export function bossRig(style: "magma" | "pirate" | "mech") {
  const color = style === "magma" ? "#3a2420" : style === "pirate" ? "#7a3b2a" : "#5a6470";
  const accent = style === "magma" ? "#ff6a1a" : style === "pirate" ? "#fbf000" : "#ff3b3b";
  const rig = makeDroid(color, accent, style === "mech" ? 3.4 : 2.8);
  if (style === "pirate") {
    const hat = mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.14, 3), toon("#1d1d22"), 0, 0.36, 0);
    rig.head.add(hat);
  }
  if (style === "magma") {
    for (let i = 0; i < 5; i++) {
      const sp = mesh(new THREE.ConeGeometry(0.06, 0.25, 5), toon("#ff6a1a", "#ff3a00"), -0.2 + i * 0.1, 0.65, 0.2);
      rig.torso.add(sp);
    }
  }
  if (style === "mech") {
    rig.torso.add(mesh(new THREE.BoxGeometry(0.75, 0.3, 0.4), toon("#30343c"), 0, 0.62, 0));
    rig.torso.add(mesh(new THREE.BoxGeometry(0.2, 0.2, 0.5), toon("#ff3b3b", "#661010"), 0.45, 0.82, -0.1));
  }
  return rig;
}

// ------------------------------------------------------------------------------------------------
// Rarible Air supply plane (faces -z)
export function planeModel() {
  const g = new THREE.Group();
  const paint = toon("#fbf000");
  const dark = toon("#1d2326");
  const glass = toon("#1d2326", "#0a0f10");
  const body = mesh(new THREE.CapsuleGeometry(2.6, 22, 8, 16), paint, 0, 0, 0);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const nose = mesh(new THREE.SphereGeometry(2.6, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, 0, -13.2);
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1, 0.55, 1);
  g.add(nose);
  for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), glass, (i < 2 ? -1 : 1) * 1.15, 1.2, -11.6 + (i % 2) * 1.0));
  const wing = mesh(new THREE.BoxGeometry(40, 0.5, 5), paint, 0, 1.6, -2);
  g.add(wing);
  g.add(mesh(new THREE.BoxGeometry(40.2, 0.52, 0.6), dark, 0, 1.6, -4.3));
  for (const x of [-13, -7, 7, 13]) {
    const eng = mesh(new THREE.CylinderGeometry(1.05, 1.15, 4.2, 14), paint, x, 0.9, -4.2);
    eng.rotation.x = Math.PI / 2;
    g.add(eng);
    for (const zz of [-5.4, -2.6]) {
      const ring = mesh(new THREE.TorusGeometry(1.08, 0.12, 6, 16), dark, x, 0.9, zz);
      g.add(ring);
    }
    const prop = new THREE.Group();
    prop.position.set(x, 0.9, -6.5);
    for (let b = 0; b < 4; b++) {
      const bl = mesh(new THREE.BoxGeometry(0.3, 3.4, 0.08), dark);
      bl.rotation.z = (b * Math.PI) / 2;
      prop.add(bl);
    }
    prop.userData.prop = true;
    g.add(prop);
  }
  const tail = mesh(new THREE.BoxGeometry(14, 0.4, 3.2), paint, 0, 1.0, 12.5);
  g.add(tail);
  const fin = mesh(new THREE.BoxGeometry(0.4, 6.5, 4), paint, 0, 4, 12.5);
  g.add(fin);
  g.add(mesh(new THREE.BoxGeometry(0.42, 1.2, 4.05), dark, 0, 6.6, 12.5));
  // "RARIBLE AIR" decal on the wings
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 64;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#1d2326";
  c.font = "900 italic 52px system-ui";
  c.textAlign = "center";
  c.fillText("RARIBLE AIR", 256, 52);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.75), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true }));
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(0, 2.6, 2);
  g.add(decal);
  return g;
}
