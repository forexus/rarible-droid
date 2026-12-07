// Procedural stylised models: droid characters (with animation), weapons, vehicles, loot.
import * as THREE from "three";
import { asset, loadModel, packed } from "../assets";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { cutMaterial } from "../world/materials";
import { shared, stylized } from "../world/materials";
import { CURVE_GLSL } from "../world/curve";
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
  /** parachute canopy (shown while gliding down) */
  glider: THREE.Group;
  /** Rarible drop pod the droid rides down from orbit */
  pod: THREE.Group;
  podFire: THREE.ShaderMaterial;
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
  fall?: number;      // vertical fall speed m/s (drives the re-entry fire)
  aim: number;        // pitch radians
  firing: boolean;
  dead: boolean;
  driving: boolean;
  /** velocity in the character's own frame (x right, z back), for strafing / back-pedalling */
  vx?: number;
  vz?: number;
  ads?: boolean;
  sprint?: boolean;
  /** reload progress 0..1 (0 = not reloading) */
  reload?: number;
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
  const glider = parachuteModel(accent);
  glider.visible = false;
  root.add(glider);
  const { pod, fire } = podModel(accent);
  pod.visible = false;
  root.add(pod);
  root.scale.setScalar(scale * 1.3);
  return { root, body, hips, torso, head, armL, armR, foreL, foreR, legL, legR, shinL, shinR, hand, glider, pod, podFire: fire, weapon: null, weaponId: "", phase: 0, scale };
}

export function setRigWeapon(rig: Rig, id: string, rarity: number) {
  if (rig.weaponId === id + rarity) return;
  if (rig.weapon) rig.hand.remove(rig.weapon);
  rig.weapon = null;
  rig.weaponId = id + rarity;
  if (!id) return;
  const w = weaponModel(def(id).cls, RARITY[rarity]?.color ?? "#ccc", id);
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
  rig.pod.visible = s.sky;
  if (s.sky) {
    // inside the pod: tucked pose, fire grows with fall speed
    const heat = Math.min(1, Math.max(0, ((s.fall ?? 0) - 90) / 900));
    rig.podFire.uniforms.uHeat.value = heat;
    rig.pod.rotation.y += dt * 0.6;
    const tr = rig.pod.userData.trail as THREE.Object3D | undefined;
    if (tr) tr.scale.set(1 + heat * 2.5, 1 + heat * 16, 1 + heat * 2.5);
    const sh = rig.pod.userData.shell as THREE.Object3D | undefined;
    if (sh) sh.scale.setScalar(1 + heat * 0.6);
    rig.body.visible = false;
    return;
  }
  rig.body.visible = true;
  if (s.glide) {
    rig.glider.rotation.z = Math.sin(rig.phase * 0.3) * 0.06;
  }
  if (s.dead) {
    rig.body.rotation.x = lerp(rig.body.rotation.x, -Math.PI / 2, k * 0.5);
    rig.body.position.y = lerp(rig.body.position.y, 0.25, k * 0.5);
    return;
  }
  rig.body.rotation.x = lerp(rig.body.rotation.x, s.swim ? -1.1 : s.glide ? 0.05 : 0, k);
  if (s.glide) {
    rig.armL.rotation.set(Math.PI - 0.25, 0, -0.25); rig.armR.rotation.set(Math.PI - 0.25, 0, 0.25);
    rig.foreL.rotation.set(0, 0, 0); rig.foreR.rotation.set(0, 0, 0);
    rig.legL.rotation.x = 0.25 + Math.sin(rig.phase * 0.5) * 0.12; rig.legR.rotation.x = 0.25 - Math.sin(rig.phase * 0.5) * 0.12;
    rig.shinL.rotation.x = -0.3; rig.shinR.rotation.x = -0.3;
    if (rig.weapon) rig.weapon.visible = false;
    return;
  }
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
const weaponCache = new Map<string, THREE.Object3D>();
const gunMat = (color: string, rough: number, metal: number, emissive?: string, ei = 0.5) => {
  const k = `gun${color}${rough}${metal}${emissive ?? ""}`;
  let m = matCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    if (emissive) {
      m.emissive = new THREE.Color(emissive);
      m.emissiveIntensity = ei;
    }
    matCache.set(k, m);
  }
  return m;
};
/** per-weapon looks on top of the class silhouette */
const GUN_LOOK: Record<string, { body?: string; furn?: string; len?: number; supp?: boolean; drum?: boolean; scope?: boolean; long?: boolean }> = {
  p9: {}, handcannon: { body: "#b9bcc2", len: 1.35 }, machinepistol: { len: 1.1, long: true },
  viper: {}, ripper: { drum: true, body: "#3a3f38" }, pdw: { supp: true, body: "#2b2f3a" },
  ranger: {}, havoc: { furn: "#7a5232", len: 1.08 }, burst: { body: "#3b4250", scope: true }, scar: { body: "#b39a6b", furn: "#8e7a52", len: 1.06 },
  pump: {}, tactical: { furn: "#2a2d33" }, double: { furn: "#6a4426" }, drum: { drum: true, furn: "#2a2d33" },
  scout: { body: "#4a5040" }, hunting: { furn: "#7a5232", body: "#3a3a3a" },
  bolt: { furn: "#5b4028" }, heavy50: { body: "#3d4046", len: 1.15, furn: "#2a2d33" },
  brawler: {}, saw: { body: "#4a5040" }, minigun: {},
  rocket: {}, grenadel: {}, homing: { body: "#3a4652" }, crossbow: {},
};

/**
 * A weapon, pointing toward -z with the pistol grip at the origin.
 * userData: sightY (height of the sight line), muzzleZ (tip of the barrel), twoHand (support-hand z)
 */
export function weaponModel(cls: WeaponClass, color: string, id = "") {
  const k = cls + color + id;
  const c = weaponCache.get(k);
  if (c) return cloneGun(c);
  const imp = importedGun(id, color);
  if (imp) {
    weaponCache.set(k, imp);
    return cloneGun(imp);
  }
  const L = GUN_LOOK[id] ?? {};
  const g = new THREE.Group();
  const steel = gunMat(L.body ?? "#2c3037", 0.42, 0.75);
  const dark = gunMat("#17191d", 0.5, 0.6);
  const poly = gunMat(L.furn ?? "#23262b", 0.82, 0.05);
  const acc = gunMat(color, 0.4, 0.3, color, 0.55);
  const lens = gunMat("#7fd0ff", 0.1, 0.9, "#2a8cff", 0.9);
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material = steel, rx = 0) => {
    const o = mesh(new THREE.BoxGeometry(sx, sy, sz), m, x, y, z);
    o.rotation.x = rx;
    g.add(o);
    return o;
  };
  /** a tube along z from z0 (rear) to z1 (front) */
  const tube = (r: number, z0: number, z1: number, y: number, m: THREE.Material = dark, x = 0, seg = 10) => {
    const o = mesh(new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), seg), m, x, y, (z0 + z1) / 2);
    o.rotation.x = Math.PI / 2;
    g.add(o);
    return o;
  };
  const grip = (z = 0.0, m: THREE.Material = poly) => box(0.05, 0.15, 0.065, 0, -0.045, z + 0.015, m, 0.28);
  const sights = (zf: number, zr: number, y: number) => {
    box(0.012, 0.035, 0.012, 0, y + 0.017, zf, dark);
    box(0.012, 0.03, 0.012, -0.016, y + 0.015, zr, dark);   // rear notch: two posts
    box(0.012, 0.03, 0.012, 0.016, y + 0.015, zr, dark);
    box(0.014, 0.012, 0.014, 0, y + 0.028, zf, acc);
  };
  const scope = (z0: number, z1: number, y: number, r = 0.028) => {
    tube(r, z0, z1, y, dark, 0, 12);
    tube(r * 1.25, z1 - 0.02, z1 - 0.07, y, dark, 0, 12);
    tube(r * 1.15, z0, z0 + 0.05, y, dark, 0, 12);
    const fl = mesh(new THREE.CircleGeometry(r * 1.1, 12), lens, 0, y, z1 - 0.071);
    fl.rotation.y = Math.PI;
    g.add(fl);
    g.add(mesh(new THREE.CircleGeometry(r * 1.0, 12), lens, 0, y, z0 + 0.001));
    box(0.022, y - 0.075, 0.03, 0, (y + 0.075) / 2 + 0.0, z0 + 0.09, dark);
    box(0.022, y - 0.075, 0.03, 0, (y + 0.075) / 2 + 0.0, z1 - 0.12, dark);
  };
  const stock = (z0: number, len: number, y = 0.055, m: THREE.Material = poly) => {
    box(0.035, 0.035, len, 0, y + 0.01, z0 + len / 2, dark);
    box(0.045, 0.12, 0.05, 0, y - 0.02, z0 + len, m);
    box(0.04, 0.06, len * 0.55, 0, y - 0.045, z0 + len * 0.7, m);
  };
  const mag = (z: number, h: number, curve = 0.25, m: THREE.Material = dark, w = 0.034) => box(w, h, 0.06, 0, -0.01 - h / 2, z, m, -curve);
  const k_ = L.len ?? 1;
  let sightY = 0.12, muzzleZ = -0.3, twoHand = 0;
  switch (cls) {
    case "pistol": {
      const sl = 0.2 * k_;
      box(0.036, 0.05, sl, 0, 0.075, -sl / 2 + 0.05);                 // slide
      box(0.034, 0.03, sl * 0.8, 0, 0.04, -sl / 2 + 0.06, poly);      // frame
      tube(0.011, -sl + 0.05, -sl + 0.03, 0.078, dark);
      grip(0.0, poly);
      box(0.012, 0.04, 0.06, 0, 0.005, -0.045, dark);                // trigger guard
      box(0.038, 0.012, 0.05, 0, 0.102, -0.02, acc);
      sights(-sl + 0.065, 0.035, 0.1);
      if (L.long) mag(0.01, 0.2, 0.28, dark, 0.03);
      sightY = 0.128; muzzleZ = -sl + 0.03;
      break;
    }
    case "smg": {
      box(0.05, 0.075, 0.34, 0, 0.065, -0.1);
      box(0.045, 0.05, 0.16, 0, 0.055, -0.33, poly);
      tube(0.012, -0.41, -0.48, 0.062, dark);
      if (L.supp) tube(0.024, -0.4, -0.6, 0.062, dark, 0, 12);
      grip();
      if (L.drum) {
        const d = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 14), dark, 0, -0.06, -0.14);
        d.rotation.z = Math.PI / 2;
        g.add(d);
      } else mag(-0.14, 0.2, 0.12);
      stock(0.07, 0.2);
      box(0.052, 0.014, 0.2, 0, 0.108, -0.12, dark);                  // top rail
      box(0.054, 0.02, 0.06, 0, 0.066, -0.3, acc);
      sights(-0.36, 0.02, 0.112);
      sightY = 0.14; muzzleZ = L.supp ? -0.6 : -0.48; twoHand = -0.3;
      break;
    }
    case "ar": {
      const bl = 0.3 * k_;
      box(0.05, 0.08, 0.3, 0, 0.065, -0.06);                         // receiver
      box(0.052, 0.06, 0.3, 0, 0.07, -0.36, poly);                   // handguard
      tube(0.013, -0.5, -0.5 - bl, 0.07, dark);
      tube(0.02, -0.5 - bl, -0.5 - bl - 0.06, 0.07, dark, 0, 8);     // muzzle brake
      box(0.02, 0.05, 0.02, 0, 0.115, -0.5 - bl * 0.4, dark);        // front sight block
      grip();
      mag(-0.12, 0.2, 0.3);
      stock(0.09, 0.26);
      box(0.04, 0.014, 0.42, 0, 0.112, -0.2, dark);                  // rail
      box(0.054, 0.018, 0.1, 0, 0.066, -0.36, acc);
      box(0.054, 0.018, 0.04, 0, 0.066, 0.06, acc);
      if (L.scope) { scope(-0.02, -0.26, 0.165); sightY = 0.165; }
      else { sights(-0.48, 0.03, 0.118); sightY = 0.146; }
      muzzleZ = -0.56 - bl; twoHand = -0.36;
      break;
    }
    case "shotgun": {
      const dbl = id === "double";
      box(0.05, 0.075, 0.26, 0, 0.065, -0.04);
      if (dbl) { tube(0.019, -0.17, -0.72, 0.075, dark, -0.02); tube(0.019, -0.17, -0.72, 0.075, dark, 0.02); }
      else { tube(0.02, -0.17, -0.8, 0.085, dark); tube(0.018, -0.17, -0.68, 0.045, dark); }
      box(0.056, 0.055, 0.2, 0, 0.05, -0.42, poly);                  // pump / fore-end
      if (L.drum) {
        const d = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 14), dark, 0, -0.06, -0.12);
        d.rotation.z = Math.PI / 2;
        g.add(d);
      }
      box(0.045, 0.1, 0.3, 0, 0.03, 0.24, poly, -0.12);              // stock
      box(0.048, 0.12, 0.03, 0, 0.01, 0.4, dark);
      grip(0.02, poly);
      box(0.054, 0.016, 0.08, 0, 0.066, -0.08, acc);
      box(0.012, 0.02, 0.012, 0, 0.115, dbl ? -0.7 : -0.78, acc);
      sightY = 0.125; muzzleZ = dbl ? -0.72 : -0.8; twoHand = -0.42;
      break;
    }
    case "dmr": {
      box(0.05, 0.08, 0.34, 0, 0.065, -0.08);
      box(0.05, 0.055, 0.34, 0, 0.066, -0.42, poly);
      tube(0.013, -0.59, -0.98, 0.07, dark);
      tube(0.019, -0.98, -1.04, 0.07, dark, 0, 8);
      grip();
      mag(-0.13, 0.15, 0.1);
      box(0.045, 0.1, 0.32, 0, 0.035, 0.25, poly, -0.1);
      box(0.048, 0.12, 0.03, 0, 0.02, 0.42, dark);
      box(0.03, 0.03, 0.14, 0, 0.1, 0.2, acc);                       // cheek rest
      scope(0.0, -0.3, 0.165, 0.026);
      box(0.054, 0.018, 0.08, 0, 0.066, -0.42, acc);
      sightY = 0.165; muzzleZ = -1.04; twoHand = -0.42;
      break;
    }
    case "sniper": {
      const bl = 0.62 * k_;
      box(0.05, 0.075, 0.36, 0, 0.065, -0.08);
      box(0.052, 0.06, 0.4, 0, 0.045, -0.4, poly);
      tube(0.015, -0.26, -0.6 - bl, 0.075, dark, 0, 10);
      box(0.05, 0.05, 0.1, 0, 0.075, -0.63 - bl, dark);              // muzzle brake
      box(0.012, 0.012, 0.07, 0.04, 0.085, 0.04, steel);             // bolt handle
      g.add(mesh(new THREE.SphereGeometry(0.016, 8, 6), steel, 0.075, 0.085, 0.04));
      grip();
      mag(-0.1, 0.09, 0.0);
      box(0.046, 0.11, 0.36, 0, 0.03, 0.27, poly, -0.1);
      box(0.05, 0.13, 0.03, 0, 0.012, 0.46, dark);
      box(0.03, 0.03, 0.16, 0, 0.105, 0.22, acc);
      scope(0.04, -0.34, 0.172, 0.032);
      // bipod, folded forward
      box(0.01, 0.01, 0.22, -0.03, 0.01, -0.56, dark);
      box(0.01, 0.01, 0.22, 0.03, 0.01, -0.56, dark);
      sightY = 0.172; muzzleZ = -0.68 - bl; twoHand = -0.4;
      break;
    }
    case "lmg": {
      if (id === "minigun") {
        tube(0.075, 0.0, -0.24, 0.05, steel, 0, 14);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          tube(0.013, -0.24, -0.86, 0.05 + Math.sin(a) * 0.045, dark, Math.cos(a) * 0.045, 6);
        }
        tube(0.07, -0.5, -0.53, 0.05, steel, 0, 14);
        tube(0.07, -0.82, -0.85, 0.05, steel, 0, 14);
        box(0.05, 0.05, 0.18, 0, 0.15, -0.1, dark);                  // carry handle
        box(0.03, 0.08, 0.03, 0, 0.11, -0.03, dark);
        box(0.03, 0.08, 0.03, 0, 0.11, -0.17, dark);
        box(0.14, 0.16, 0.2, 0, -0.1, -0.1, acc);
        grip(0.03);
        sightY = 0.2; muzzleZ = -0.86; twoHand = -0.3;
        break;
      }
      box(0.06, 0.1, 0.4, 0, 0.07, -0.1);
      box(0.064, 0.02, 0.22, 0, 0.128, -0.12, dark);                 // feed cover
      box(0.056, 0.06, 0.26, 0, 0.065, -0.42, poly);
      tube(0.017, -0.55, -0.95, 0.075, dark);
      tube(0.022, -0.95, -1.0, 0.075, dark, 0, 8);
      box(0.13, 0.13, 0.15, -0.02, -0.07, -0.14, acc);               // ammo box
      box(0.02, 0.05, 0.03, -0.03, 0.02, -0.14, dark);
      grip();
      box(0.046, 0.1, 0.28, 0, 0.04, 0.24, poly, -0.08);
      box(0.05, 0.12, 0.03, 0, 0.03, 0.39, dark);
      box(0.01, 0.01, 0.24, -0.035, 0.005, -0.62, dark);
      box(0.01, 0.01, 0.24, 0.035, 0.005, -0.62, dark);
      box(0.03, 0.03, 0.2, 0, 0.17, -0.3, dark);                     // carry handle
      sights(-0.9, -0.02, 0.14);
      sightY = 0.168; muzzleZ = -1.0; twoHand = -0.42;
      break;
    }
    case "launcher": {
      const olive = gunMat(L.body ?? "#4d5a3a", 0.7, 0.2);
      if (id === "crossbow") {
        box(0.045, 0.06, 0.6, 0, 0.06, -0.18, poly);
        const limb = (sx: number) => {
          const o = box(0.34, 0.02, 0.04, sx * 0.17, 0.07, -0.44, dark);
          o.rotation.y = sx * 0.35;
        };
        limb(-1); limb(1);
        tube(0.012, -0.1, -0.52, 0.1, acc, 0, 6);                    // bolt
        box(0.03, 0.03, 0.05, 0, 0.1, -0.54, gunMat("#ff5a2a", 0.5, 0.2, "#ff5a2a", 1));
        grip(0.02, poly);
        box(0.045, 0.1, 0.24, 0, 0.03, 0.22, poly, -0.1);
        scope(0.0, -0.18, 0.15, 0.022);
        sightY = 0.15; muzzleZ = -0.56; twoHand = -0.3;
        break;
      }
      if (id === "grenadel") {
        box(0.05, 0.07, 0.24, 0, 0.065, 0.0);
        const dr = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.16, 6), olive, 0, 0.03, -0.22);
        dr.rotation.x = Math.PI / 2;
        g.add(dr);
        tube(0.035, -0.3, -0.56, 0.07, dark, 0, 12);
        grip();
        box(0.045, 0.14, 0.05, 0, -0.04, -0.4, poly, -0.2);
        stock(0.1, 0.22);
        sights(-0.5, 0.0, 0.11);
        box(0.052, 0.018, 0.06, 0, 0.066, 0.02, acc);
        sightY = 0.138; muzzleZ = -0.56; twoHand = -0.4;
        break;
      }
      tube(0.075, 0.42, -0.62, 0.12, olive, 0, 14);
      tube(0.092, 0.42, 0.5, 0.12, dark, 0, 14);                     // exhaust bell
      tube(0.088, -0.56, -0.64, 0.12, dark, 0, 14);
      const tip = mesh(new THREE.ConeGeometry(0.06, 0.16, 12), gunMat("#c8392b", 0.5, 0.3), 0, 0.12, -0.7);
      tip.rotation.x = -Math.PI / 2;
      g.add(tip);
      grip(0.0, poly);
      box(0.045, 0.14, 0.05, 0, -0.035, -0.3, poly, -0.2);
      box(0.03, 0.09, 0.14, 0.085, 0.16, -0.1, dark);                // sight unit
      g.add(mesh(new THREE.CircleGeometry(0.03, 10), lens, 0.085, 0.17, -0.171));
      box(0.16, 0.02, 0.06, 0, 0.12, 0.1, acc);
      box(0.16, 0.02, 0.06, 0, 0.12, -0.4, acc);
      if (id === "homing") box(0.05, 0.05, 0.12, -0.09, 0.16, -0.3, gunMat("#1c2a36", 0.3, 0.6, "#27d3ff", 0.8));
      sightY = 0.2; muzzleZ = -0.78; twoHand = -0.3;
      break;
    }
  }
  const scoped = cls === "dmr" || cls === "sniper" || !!L.scope || id === "crossbow";
  g.userData = { sightY, muzzleZ, twoHand, cls, scoped };
  weaponCache.set(k, g);
  const out = g.clone();
  out.userData = { ...g.userData };
  return out;
}

function cloneGun(c: THREE.Object3D) {
  const g2 = c.clone();
  g2.userData = { ...c.userData };
  if (c.userData.mag) g2.userData.mag = g2.getObjectByName("mag") ?? null;
  return g2;
}

/** the six rifle models (tools/royale/blender_guns.py), and which game weapons use which, at what size */
/** every weapon has its own model, built in Blender after a real firearm (tools/royale/blender_arsenal.py) */
const GUN_GLB: Record<string, [string, number]> = Object.fromEntries(
  ["p9", "handcannon", "machinepistol", "viper", "ripper", "pdw", "ranger", "havoc", "burst", "scar", "pump", "tactical", "double", "drum",
    "scout", "hunting", "bolt", "heavy50", "brawler", "saw", "minigun", "rocket", "grenadel", "homing", "crossbow"].map((id) => [id, [id, 1]]),
);
const gunGltf = new Map<string, THREE.Object3D>();
let grenadeGltf: THREE.Object3D[] = [];
export async function loadWeaponModels() {
  if (gunGltf.size) return;
  const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
  if (packed) draco.setDecoderConfig({ type: "js" });
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const names = [...new Set(Object.values(GUN_GLB).map((v) => v[0]))];
  await Promise.all([
    ...names.map(async (n) => {
      try {
        const g = await loadModel(loader, asset(packed ? `guns/${n}.glb.json` : `guns/${n}.glb`));
        gunGltf.set(n, g.scene);
      } catch (e) {
        console.warn("gun model failed", n, e);
      }
    }),
    (async () => {
      try {
        const g = await loadModel(loader, asset(packed ? "plants/crate.glb.json" : "plants/crate.glb"));
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = m.receiveShadow = true;
          cutMaterial(m.material as THREE.MeshStandardMaterial);
        });
        crateGltf = g.scene;
      } catch {
        /* procedural chest stays */
      }
    })(),
    (async () => {
      try {
        const g = await loadModel(loader, asset(packed ? "plants/banana.glb.json" : "plants/banana.glb"));
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || bananaPlantModel) return;
          const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
          geo.computeBoundingBox();
          // normalise to 1 m tall, base at the origin, so the scatter scale is in metres
          const bb = geo.boundingBox!;
          const h = Math.max(0.01, bb.max.y - bb.min.y);
          geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
          geo.scale(1 / h, 1 / h, 1 / h);
          if (!geo.getAttribute("color")) {
            const c = new Float32Array(geo.getAttribute("position").count * 3).fill(1);
            geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
          }
          const src = m.material as THREE.MeshStandardMaterial;
          const mat = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
          bananaPlantModel = { geo, mat };
        });
      } catch {
        /* the procedural plants stay */
      }
    })(),
    (async () => {
      try {
        const g = await loadModel(loader, asset(packed ? "guns/grenades.glb.json" : "guns/grenades.glb"));
        grenadeGltf = g.scene.children.slice();
      } catch {
        /* procedural grenade stays */
      }
    })(),
  ]);
  draco.dispose();
}

/** a grenade model (four shapes), ~10 cm tall */
export function grenadeModel(i = 0): THREE.Object3D | null {
  if (!grenadeGltf.length) return null;
  const src = grenadeGltf[i % grenadeGltf.length];
  const o = src.clone();
  o.position.set(0, 0, 0);
  o.scale.setScalar(1.3);
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) m.castShadow = true;
  });
  const g = new THREE.Group();
  g.add(o);
  return g;
}

function importedGun(id: string, color: string): THREE.Object3D | null {
  const spec = GUN_GLB[id];
  const src = spec && gunGltf.get(spec[0]);
  if (!src) return null;
  const sc = spec[1];
  const root = src.getObjectByName(spec[0]) ?? src.children[0] ?? src;
  const info = JSON.parse((root.userData?.gun as string) ?? "{}") as { fore?: number[]; sight?: number; muzzle?: number[]; butt?: number[]; mag?: number[] };
  const g = new THREE.Group();
  const obj = root.clone(true);
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);
  obj.scale.setScalar(sc);
  g.add(obj);
  const acc = new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.25, emissive: new THREE.Color(color), emissiveIntensity: 0.3 });
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    // baked ambient occlusion lives in the vertex colours; the steel, polymer, wood and tan come from the model
    const ao = !!m.geometry.getAttribute("color");
    acc.vertexColors = ao;
    const fix = (mm: THREE.Material) => {
      const sm = mm as THREE.MeshStandardMaterial;
      if (sm.name === "accent") return acc;
      if (sm.name === "lens") { sm.emissive = new THREE.Color("#1f6fd0"); sm.emissiveIntensity = 0.35; }
      if (sm.name === "steel" || sm.name === "alloy") sm.envMapIntensity = 1.2;
      sm.vertexColors = ao && sm.name !== "lens";
      return sm;
    };
    m.material = Array.isArray(m.material) ? m.material.map(fix) : fix(m.material);
  });
  const mag = obj.getObjectByName("mag") ?? null;
  const v = (a?: number[], d = [0, 0, 0]) => new THREE.Vector3(...(a ?? d)).multiplyScalar(sc);
  const fore = v(info.fore, [0, 0, -0.2]);
  g.userData = {
    sightY: (info.sight ?? 0.14) * sc, muzzleZ: (info.muzzle?.[2] ?? -0.5) * sc, twoHand: fore.z, foreY: fore.y,
    butt: v(info.butt, [0, 0.06, 0.2]), mag, magAt: info.mag ? v(info.mag) : null, cls: def(id).cls, scoped: def(id).cls === "dmr" || def(id).cls === "sniper",
    imported: true,
  };
  return g;
}

// ------------------------------------------------------------------------------------------------
// Loot pickups
// ------------------------------------------------------------------------------------------------
let crateGltf: THREE.Object3D | null = null;
let bananaPlantModel: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial } | null = null;
/** the banana tree (1 m tall, base at the origin), once loaded */
export function bananaPlant() {
  return bananaPlantModel;
}
export function chestModel() {
  if (crateGltf) {
    // the Primal weapon crate: carved wood, rope and bones; a soft golden ring marks it as unopened
    const g = new THREE.Group();
    const c = crateGltf.clone();
    c.scale.setScalar(0.62);
    g.add(c);
    g.add(new THREE.Group());
    const ring = mesh(new THREE.RingGeometry(0.75, 0.86, 32), new THREE.MeshBasicMaterial({ color: "#ffb31a", transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }), 0, 0.03, 0);
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);
    return g;
  }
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
const SUPERCAR_COLORS = ["#fbf000", "#c8102e", "#f4f4f2", "#14306b", "#141414", "#2f7d5b", "#7b2cbf", "#ff7a00"];

/** imported car models (converted with tools/royale/blender_vehicle.py) */
const carGltf = new Map<string, THREE.Object3D>();
export async function loadCarModels() {
  const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
  if (packed) draco.setDecoderConfig({ type: "js" });
  const loader = new GLTFLoader().setDRACOLoader(draco);
  await Promise.all(
    [
      ["maserati", asset(packed ? "vehicles/maserati.gltf.json" : "vehicles/maserati.glb")],
      ["primaltador", asset(packed ? "vehicles/primaltador.gltf.json" : "vehicles/primaltador.glb")],
    ].map(async ([id, url]) => {
      try {
        const g = await loadModel(loader, url);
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
  if (type === "primaltador") {
    const imported = importedCar("primaltador", seed);
    if (imported) return imported;
    type = "sports";
  }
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

// ------------------------------------------------------------------------------------------------
// Drop pod + parachute
// ------------------------------------------------------------------------------------------------
const FIRE_GLSL_V = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vV;
  void main(){
    vP = position; vN = normalize(normalMatrix * normal);
    vec4 w = rrCurve(modelMatrix * vec4(position, 1.0));
    vec4 mv = viewMatrix * w; vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const FIRE_GLSL_F = /* glsl */ `
  uniform float uHeat; uniform float uTime; uniform float uTrail;
  varying vec3 vP; varying vec3 vN; varying vec3 vV;
  float hs(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
  float ns(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hs(i), hs(i+vec3(1,0,0)), f.x), mix(hs(i+vec3(0,1,0)), hs(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hs(i+vec3(0,0,1)), hs(i+vec3(1,0,1)), f.x), mix(hs(i+vec3(0,1,1)), hs(i+vec3(1,1,1)), f.x), f.y), f.z); }
  void main(){
    float fr = abs(dot(normalize(vN), normalize(vV)));
    float n = ns(vP * 3.0 + vec3(0.0, -uTime * 9.0, 0.0)) * 0.6 + ns(vP * 8.0 + vec3(0.0, -uTime * 15.0, 0.0)) * 0.4;
    // trail: hot at the pod, cooling and thinning upward
    float along = uTrail > 0.5 ? clamp(vP.y / 9.0, 0.0, 1.0) : 0.0;
    float edge = uTrail > 0.5 ? pow(fr, 1.5) : pow(1.0 - fr, 1.2);
    float heat = clamp((1.0 - along) * (0.55 + n * 0.7) * edge * 1.6, 0.0, 1.0);
    vec3 c = mix(vec3(0.9, 0.18, 0.02), vec3(1.0, 0.62, 0.15), smoothstep(0.25, 0.6, heat));
    c = mix(c, vec3(1.0, 0.95, 0.85), smoothstep(0.7, 1.0, heat));
    c = mix(c, vec3(0.55, 0.75, 1.0), smoothstep(0.85, 1.0, heat) * 0.5);
    gl_FragColor = vec4(c * (1.5 + heat * 3.0), heat * uHeat);
  }`;

export function podModel(accent = "#fbf000") {
  const pod = new THREE.Group();
  const hull = stylized({ color: "#e9edf0", roughness: 0.25, metalness: 0.75 });
  const dark = stylized({ color: "#22272c", roughness: 0.6, metalness: 0.4 });
  const yellow = toon(accent, accent);
  const glass = stylized({ color: "#0d1418", roughness: 0.05, metalness: 0.9, emissive: new THREE.Color("#0a2a3a") });
  // capsule: sphere body with a heat-shield underside
  const body = mesh(new THREE.SphereGeometry(1.15, 32, 24), hull, 0, 1.25, 0);
  pod.add(body);
  const shield = mesh(new THREE.SphereGeometry(1.18, 32, 12, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38), dark, 0, 1.25, 0);
  pod.add(shield);
  // Rarible yellow equator band and a porthole with a glowing rim
  const band = mesh(new THREE.TorusGeometry(1.16, 0.09, 10, 48), yellow, 0, 1.18, 0);
  band.rotation.x = Math.PI / 2;
  pod.add(band);
  const win = mesh(new THREE.SphereGeometry(0.52, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.32), glass, 0, 1.45, 0);
  win.rotation.x = Math.PI / 2;
  win.position.z = -0.72;
  win.scale.set(1, 1, 0.9);
  pod.add(win);
  const rim = mesh(new THREE.TorusGeometry(0.47, 0.05, 8, 32), yellow, 0, 1.45, -1.02);
  pod.add(rim);
  // three stabiliser fins and landing struts
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const fin = mesh(new THREE.BoxGeometry(0.08, 0.7, 0.55), dark, Math.cos(a) * 1.05, 0.55, Math.sin(a) * 1.05);
    fin.rotation.y = -a;
    pod.add(fin);
  }
  const ring = mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 24), dark, 0, 0.12, 0);
  ring.rotation.x = Math.PI / 2;
  pod.add(ring);
  // antenna + beacon
  pod.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7), dark, 0.3, 2.65, 0.2));
  pod.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), toon("#ff3b3b", "#ff3b3b"), 0.3, 3.0, 0.2));
  // re-entry plasma: a hot shell under the pod and a long trail above it
  const fire = new THREE.ShaderMaterial({
    uniforms: { uHeat: { value: 0 }, uTime: shared.time, uTrail: { value: 0 } },
    vertexShader: CURVE_GLSL + FIRE_GLSL_V,
    fragmentShader: FIRE_GLSL_F,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1.45, 24, 16, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), fire);
  shell.position.y = 1.15;
  pod.add(shell);
  const trailMat = fire.clone();
  trailMat.uniforms = { uHeat: fire.uniforms.uHeat, uTime: shared.time, uTrail: { value: 1 } };
  const tg = new THREE.ConeGeometry(1.35, 9, 20, 6, true);
  tg.translate(0, 4.5, 0);
  const trail = new THREE.Mesh(tg, trailMat);
  trail.position.y = 1.6;
  trail.scale.set(1, 1, 1);
  pod.add(trail);
  pod.userData.trail = trail;
  pod.userData.shell = shell;
  return { pod, fire };
}

export function parachuteModel(accent = "#fbf000") {
  const g = new THREE.Group();
  // canopy: shallow dome with alternating panels
  const geo = new THREE.SphereGeometry(3.6, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.32);
  const cols: number[] = [];
  const a = new THREE.Color(accent), b = new THREE.Color("#1d2326");
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const ang = Math.atan2(pos.getZ(i), pos.getX(i));
    const panel = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 16) % 2;
    const c = panel ? a : b;
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  const canopy = new THREE.Mesh(geo, stylized({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }));
  canopy.scale.set(1, 0.55, 1);
  canopy.position.y = 2.6;
  canopy.castShadow = true;
  g.add(canopy);
  // suspension lines to the shoulders
  const line = stylized({ color: "#2b2f33" });
  const top = 2.6 + 3.6 * Math.cos(Math.PI * 0.32) * 0.55;
  const rr = 3.6 * Math.sin(Math.PI * 0.32);
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    const from = new THREE.Vector3(Math.cos(t) * rr, top, Math.sin(t) * rr);
    const to = new THREE.Vector3(Math.cos(t) * 0.18, 1.55, Math.sin(t) * 0.12);
    const L = from.distanceTo(to);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, L, 3), line);
    c.position.copy(from).add(to).multiplyScalar(0.5);
    c.lookAt(to);
    c.rotateX(Math.PI / 2);
    g.add(c);
  }
  return g;
}
