// The Abyss 3D models: rigged convict athletes, 15 weapons, the ball, crowd junk and the prison-cage arena
// with a live instanced inmate crowd. Everything is built in code.
import * as THREE from "three";
import { pitchTextures, PITCH, chainlink, metalPanel, cellBlock, skyline, signTexture, ballTexture, numberTexture, glowSprite, smokeSprite } from "./textures.js";

const FL = 30;
const FW = 17;
const SKIN = [0xf1c7a3, 0xd9a37c, 0xb9805a, 0x8d5a3b, 0x5f3a26, 0x3f261a];

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.3, ...o });
function mesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...scale);
  m.castShadow = shadow;
  return m;
}


/** Merge sibling meshes that share a material into one mesh (fewer draw calls per athlete). */
function mergeSiblings(root) {
  const groups = [];
  root.traverse((o) => {
    if (o.isGroup || o === root) groups.push(o);
  });
  for (const g of groups) {
    const byMat = new Map();
    for (const c of g.children) {
      if (!c.isMesh || c.userData.keep) continue;
      if (!byMat.has(c.material)) byMat.set(c.material, []);
      byMat.get(c.material).push(c);
    }
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const parts = list.map((c) => {
        c.updateMatrix();
        const geo = (c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone()).applyMatrix4(c.matrix);
        return geo;
      });
      let n = 0;
      for (const p of parts) n += p.attributes.position.count;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const uv = new Float32Array(n * 2);
      let o = 0;
      for (const p of parts) {
        const k = p.attributes.position.count;
        pos.set(p.attributes.position.array, o * 3);
        nor.set(p.attributes.normal.array, o * 3);
        if (p.attributes.uv) uv.set(p.attributes.uv.array, o * 2);
        o += k;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.computeBoundingSphere();
      const merged = new THREE.Mesh(geo, mat);
      merged.castShadow = list.some((c) => c.castShadow);
      for (const c of list) g.remove(c);
      g.add(merged);
    }
  }
}

// ---------------------------------------------------------------- convicts
/** An original cyberpunk convict athlete. Faces +z. Returns joints for posing. */
export function makeConvict(team, rec) {
  const look = rec.look || { build: 1, helm: "bald", skin: 2 };
  const build = look.build ?? 1;
  const W = [0.88, 1, 1.2][build];
  const tc = new THREE.Color(team.color);
  const suit = std(tc.clone().multiplyScalar(0.38).lerp(new THREE.Color(0x1a1c20), 0.35), { roughness: 0.75, metalness: 0.05 });
  const panel = std(team.color, { roughness: 0.4, metalness: 0.35, emissive: team.color, emissiveIntensity: 0.12 });
  const plate = std(0x2a2f36, { roughness: 0.35, metalness: 0.85 });
  const trim = new THREE.MeshStandardMaterial({ color: team.glow, emissive: team.glow, emissiveIntensity: 1.1, roughness: 0.3 });
  const skin = std(SKIN[look.skin % SKIN.length], { roughness: 0.7, metalness: 0 });
  const dark = std(0x0e1013, { roughness: 0.6, metalness: 0.5 });
  const cyber = std(0x8c96a0, { roughness: 0.25, metalness: 0.95 });
  const mats = { suit, panel, plate, trim, skin };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = 0.98;
  body.add(hips);
  hips.add(mesh(new THREE.CapsuleGeometry(0.18 * W, 0.12, 4, 10), suit, [0, 0, 0], [0, 0, Math.PI / 2]));
  hips.add(mesh(new THREE.BoxGeometry(0.4 * W, 0.08, 0.26), dark, [0, 0.06, 0])); // belt
  hips.add(mesh(new THREE.BoxGeometry(0.08, 0.06, 0.03), trim, [0, 0.06, 0.135]));
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);
  torso.add(mesh(new THREE.CapsuleGeometry(0.21 * W, 0.34, 4, 12), suit, [0, 0.32, 0]));
  torso.add(mesh(new THREE.BoxGeometry(0.44 * W, 0.3, 0.27), plate, [0, 0.44, 0.04], [0.06, 0, 0]));
  torso.add(mesh(new THREE.BoxGeometry(0.2 * W, 0.12, 0.02), panel, [0.08 * W, 0.48, 0.18]));
  torso.add(mesh(new THREE.BoxGeometry(0.04, 0.22, 0.02), trim, [-0.12 * W, 0.44, 0.18]));
  // collar + prison tag
  torso.add(mesh(new THREE.TorusGeometry(0.13, 0.035, 6, 14), plate, [0, 0.66, 0], [Math.PI / 2, 0, 0]));
  torso.add(mesh(new THREE.BoxGeometry(0.06, 0.04, 0.02), new THREE.MeshBasicMaterial({ color: 0xff2f2f }), [0.06, 0.66, 0.13]));
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: numberTexture(rec.num || 0, team.glow), transparent: true }));
  num.position.set(0, 0.44, -0.14);
  num.rotation.y = Math.PI;
  torso.add(num);
  const arms = [];
  for (const s of [-1, 1]) {
    const isCyber = s === 1 && (look.eye || build === 2);
    torso.add(mesh(new THREE.SphereGeometry(0.13 * W, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), s < 0 || !isCyber ? plate : cyber, [s * 0.29 * W, 0.6, 0], [0, 0, -s * 0.5], [1.2, 0.9, 1.05]));
    if (build === 2 || look.helm === "skull") for (let k = 0; k < 3; k++) torso.add(mesh(new THREE.ConeGeometry(0.025, 0.1, 5), cyber, [s * (0.26 + k * 0.05) * W, 0.7, -0.02], [0, 0, -s * 0.4]));
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.31 * W, 0.56, 0);
    torso.add(shoulder);
    shoulder.add(mesh(new THREE.CapsuleGeometry(0.068 * W, 0.24, 4, 8), isCyber ? cyber : skin, [0, -0.17, 0]));
    if (!isCyber) shoulder.add(mesh(new THREE.CylinderGeometry(0.075 * W, 0.072 * W, 0.12, 8), suit, [0, -0.06, 0]));
    const elbow = new THREE.Group();
    elbow.position.y = -0.34;
    shoulder.add(elbow);
    elbow.add(mesh(new THREE.CapsuleGeometry(0.062 * W, 0.22, 4, 8), isCyber ? cyber : skin, [0, -0.15, 0]));
    elbow.add(mesh(new THREE.CylinderGeometry(0.075 * W, 0.07 * W, 0.12, 8), isCyber ? trim : plate, [0, -0.2, 0])); // bracer
    const hand = new THREE.Group();
    hand.position.y = -0.33;
    elbow.add(hand);
    hand.add(mesh(new THREE.BoxGeometry(0.1, 0.11, 0.09), isCyber ? cyber : skin));
    arms.push({ shoulder, elbow, hand, s });
  }
  // head
  const neck = new THREE.Group();
  neck.position.y = 0.72;
  torso.add(neck);
  neck.add(mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), skin, [0, 0.04, 0]));
  const head = new THREE.Group();
  head.position.y = 0.18;
  neck.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.15, 16, 12), skin, [0, 0, 0], [0, 0, 0], [1, 1.12, 1.05]));
  head.add(mesh(new THREE.BoxGeometry(0.16, 0.06, 0.06), skin, [0, -0.09, 0.09])); // jaw
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const s of [-1, 1]) head.add(mesh(new THREE.BoxGeometry(0.05, 0.018, 0.02), eyeMat, [s * 0.055, 0.02, 0.145], [0, 0, 0], [1, 1, 1], false));
  if (look.eye) head.add(mesh(new THREE.SphereGeometry(0.028, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2f2f }), [0.055, 0.02, 0.14], [0, 0, 0], [1, 1, 1], false));
  switch (look.helm) {
    case "cage": {
      head.add(mesh(new THREE.SphereGeometry(0.165, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), plate, [0, 0.02, 0]));
      for (let k = -2; k <= 2; k++) head.add(mesh(new THREE.BoxGeometry(0.012, 0.22, 0.012), cyber, [k * 0.045, -0.01, 0.17]));
      for (const y of [0.05, -0.05]) head.add(mesh(new THREE.BoxGeometry(0.22, 0.012, 0.012), cyber, [0, y, 0.17]));
      break;
    }
    case "visor":
      head.add(mesh(new THREE.SphereGeometry(0.17, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), dark, [0, 0.02, 0]));
      head.add(mesh(new THREE.BoxGeometry(0.3, 0.06, 0.2), trim, [0, 0.03, 0.06]));
      break;
    case "mohawk":
      for (let k = 0; k < 6; k++) head.add(mesh(new THREE.ConeGeometry(0.025, 0.14 + (k % 2) * 0.03, 5), panel, [0, 0.16, 0.1 - k * 0.05], [-0.3 + k * 0.12, 0, 0]));
      break;
    case "gasmask":
      head.add(mesh(new THREE.SphereGeometry(0.12, 12, 8), dark, [0, -0.04, 0.08], [0, 0, 0], [1, 0.8, 0.8]));
      for (const s of [-1, 1]) {
        head.add(mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.08, 10), plate, [s * 0.09, -0.08, 0.13], [Math.PI / 2.4, 0, s * 0.4]));
        head.add(mesh(new THREE.CircleGeometry(0.035, 12), trim, [s * 0.055, 0.03, 0.155], [0, 0, 0], [1, 1, 1], false));
      }
      break;
    case "skull":
      head.add(mesh(new THREE.SphereGeometry(0.152, 14, 10, -Math.PI / 2, Math.PI, 0.3, 1.9), std(0xe8e4d8, { roughness: 0.6 }), [0, 0, 0.012], [0, 0, 0], [1, 1.12, 1.05]));
      for (const s of [-1, 1]) head.add(mesh(new THREE.CircleGeometry(0.035, 10), eyeMat, [s * 0.055, 0.02, 0.163], [0, 0, 0], [1, 1, 1], false));
      break;
    case "hood":
      head.add(mesh(new THREE.SphereGeometry(0.2, 14, 10, Math.PI * 0.2, Math.PI * 1.6, 0, Math.PI * 0.75), suit, [0, 0.01, -0.01], [0, Math.PI, 0]));
      head.add(mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 20, Math.PI), trim, [0, 0, 0.1], [0, 0, 0]));
      break;
    case "dreads":
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 1.4 + Math.PI * 0.8;
        head.add(mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.28, 5), std(0x1a120c), [Math.cos(a) * 0.13, -0.06, Math.sin(a) * 0.13 - 0.02], [0.2 * Math.sin(a), 0, 0.25 * Math.cos(a)]));
      }
      head.add(mesh(new THREE.SphereGeometry(0.155, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), std(0x1a120c), [0, 0.02, 0]));
      break;
    default:
      head.add(mesh(new THREE.BoxGeometry(0.1, 0.02, 0.01), dark, [0, 0.13, -0.11], [0.5, 0, 0], [1, 1, 1], false));
  }
  // legs
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.12 * W, -0.05, 0);
    hips.add(hip);
    hip.add(mesh(new THREE.CapsuleGeometry(0.09 * W, 0.3, 4, 8), suit, [0, -0.22, 0]));
    hip.add(mesh(new THREE.BoxGeometry(0.17 * W, 0.18, 0.05), panel, [0, -0.2, 0.085]));
    const knee = new THREE.Group();
    knee.position.y = -0.46;
    hip.add(knee);
    knee.add(mesh(new THREE.CapsuleGeometry(0.078 * W, 0.28, 4, 8), suit, [0, -0.2, 0]));
    knee.add(mesh(new THREE.BoxGeometry(0.13, 0.16, 0.06), plate, [0, -0.06, 0.07]));
    knee.add(mesh(new THREE.BoxGeometry(0.14 * W, 0.12, 0.28), dark, [0, -0.42, 0.05]));
    knee.add(mesh(new THREE.BoxGeometry(0.145 * W, 0.02, 0.29), trim, [0, -0.36, 0.05]));
    legs.push({ hip, knee, s });
  }
  // team ring + control marker
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.53, 28), new THREE.MeshBasicMaterial({ color: team.glow, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  root.add(ring);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  root.add(blob);
  ring.userData.keep = blob.userData.keep = true;
  mergeSiblings(root);
  root.scale.setScalar([0.98, 1, 1.07][build]);
  return { root, body, rig: { hips, torso, neck, head, arms, legs }, mats, ring, blob, weaponSlot: arms[1].hand };
}

// ---------------------------------------------------------------- weapons
const glowMat = (c, k = 2) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.3 });
const steel = () => std(0x9aa4ad, { roughness: 0.25, metalness: 0.95 });
const grip = () => std(0x15171a, { roughness: 0.8, metalness: 0.1 });
/** Weapon held in the right hand; the hand's -y is "forward" along the arm. */
export function makeWeapon(id) {
  const g = new THREE.Group();
  const add = (geo, mat, pos, rot = [0, 0, 0]) => g.add(mesh(geo, mat, pos, rot, [1, 1, 1], true));
  switch (id) {
    case "shiv":
      add(new THREE.BoxGeometry(0.03, 0.12, 0.04), grip(), [0, 0, 0]);
      add(new THREE.ConeGeometry(0.03, 0.26, 4), steel(), [0, -0.19, 0], [Math.PI, 0, 0]);
      break;
    case "pipe":
      add(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 10), std(0x5b636c, { metalness: 0.9, roughness: 0.4 }), [0, -0.3, 0]);
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), std(0x3e444b, { metalness: 0.9 }), [0, -0.72, 0]);
      break;
    case "baton":
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.25, 8), grip(), [0, 0, 0]);
      add(new THREE.CylinderGeometry(0.035, 0.03, 0.5, 8), std(0x1e2a33, { metalness: 0.7 }), [0, -0.37, 0]);
      for (let k = 0; k < 3; k++) add(new THREE.TorusGeometry(0.04, 0.01, 6, 12), glowMat(0x5ad8ff, 3), [0, -0.25 - k * 0.15, 0], [Math.PI / 2, 0, 0]);
      add(new THREE.SphereGeometry(0.05, 10, 8), glowMat(0x9ff3ff, 4), [0, -0.64, 0]);
      break;
    case "chain":
      for (let k = 0; k < 9; k++) add(new THREE.TorusGeometry(0.04, 0.012, 5, 10), steel(), [0, -0.06 - k * 0.07, 0], [0, (k % 2) * Math.PI / 2, 0]);
      add(new THREE.SphereGeometry(0.08, 8, 6), std(0x33383e, { metalness: 0.9 }), [0, -0.72, 0]);
      break;
    case "hammer":
      add(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 8), std(0x2a1f17), [0, -0.35, 0]);
      add(new THREE.BoxGeometry(0.32, 0.18, 0.18), std(0x4a525b, { metalness: 0.9, roughness: 0.35 }), [0, -0.86, 0]);
      add(new THREE.BoxGeometry(0.33, 0.03, 0.19), glowMat(0xff5a1f, 1.2), [0, -0.86, 0]);
      break;
    case "chainsaw": {
      add(new THREE.BoxGeometry(0.16, 0.22, 0.22), std(0xff6a1a, { roughness: 0.5 }), [0, 0.02, 0]);
      add(new THREE.BoxGeometry(0.04, 0.62, 0.12), steel(), [0, -0.42, 0]);
      const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.64, 0.14), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.9, roughness: 0.3, wireframe: true }));
      teeth.position.set(0, -0.42, 0);
      g.add(teeth);
      g.userData.saw = teeth;
      break;
    }
    case "shield": {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.95, 0.04), new THREE.MeshPhysicalMaterial({ color: 0x9ad0ff, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.1, clearcoat: 1, emissive: 0x1a4a8a, emissiveIntensity: 0.4 }));
      s.position.set(0, -0.15, 0.18);
      s.rotation.x = Math.PI / 2;
      g.add(s);
      add(new THREE.BoxGeometry(0.64, 0.05, 0.06), glowMat(0x3a8cff, 2), [0, -0.15, 0.18 + 0.47]);
      break;
    }
    case "knuckles":
      for (let k = 0; k < 4; k++) add(new THREE.ConeGeometry(0.02, 0.06, 5), steel(), [-0.045 + k * 0.03, -0.05, 0.06], [Math.PI / 2, 0, 0]);
      add(new THREE.BoxGeometry(0.13, 0.04, 0.04), steel(), [0, -0.05, 0.04]);
      break;
    case "pistol":
      add(new THREE.BoxGeometry(0.05, 0.12, 0.06), grip(), [0, 0, 0]);
      add(new THREE.BoxGeometry(0.06, 0.06, 0.3), std(0x2a3038, { metalness: 0.8 }), [0, -0.06, 0.12]);
      add(new THREE.BoxGeometry(0.065, 0.015, 0.25), glowMat(0x3ff0ff, 2.5), [0, -0.03, 0.12]);
      break;
    case "scatter":
      add(new THREE.BoxGeometry(0.07, 0.14, 0.08), grip(), [0, 0, 0]);
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 10), std(0x3a3f45, { metalness: 0.85 }), [0, -0.06, 0.28], [Math.PI / 2, 0, 0]);
      add(new THREE.TorusGeometry(0.052, 0.012, 6, 14), glowMat(0xff8a2a, 2), [0, -0.06, 0.58]);
      break;
    case "nailgun":
      add(new THREE.BoxGeometry(0.08, 0.16, 0.1), std(0xffd23a, { roughness: 0.5 }), [0, 0, 0.02]);
      add(new THREE.BoxGeometry(0.1, 0.12, 0.34), std(0x2a2d31, { metalness: 0.6 }), [0, -0.07, 0.15]);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 12), std(0xb0b6bc, { metalness: 0.9 }), [0, -0.15, 0.1]);
      break;
    case "rail":
      add(new THREE.BoxGeometry(0.06, 0.14, 0.08), grip(), [0, 0, 0]);
      add(new THREE.BoxGeometry(0.1, 0.1, 0.9), std(0x22252e, { metalness: 0.9 }), [0, -0.06, 0.3]);
      for (let k = 0; k < 5; k++) add(new THREE.TorusGeometry(0.075, 0.014, 6, 14), glowMat(0xa66bff, 3), [0, -0.06, 0.05 + k * 0.17]);
      break;
    case "frag":
      add(new THREE.SphereGeometry(0.1, 12, 10), std(0x3d4a2a, { roughness: 0.6 }), [0, -0.05, 0]);
      add(new THREE.SphereGeometry(0.025, 6, 6), glowMat(0xff4a2a, 3), [0, 0.06, 0]);
      break;
    case "emp":
      add(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 16), std(0x1a2026, { metalness: 0.8 }), [0, -0.05, 0]);
      add(new THREE.TorusGeometry(0.12, 0.012, 6, 18), glowMat(0x6ff6ff, 3), [0, -0.01, 0], [Math.PI / 2, 0, 0]);
      break;
    case "gas":
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 12), std(0x3a5a1a, { roughness: 0.5 }), [0, -0.06, 0]);
      add(new THREE.CylinderGeometry(0.072, 0.072, 0.04, 12), glowMat(0x8dff3a, 2), [0, -0.06, 0]);
      break;
  }
  return g;
}

/** The weapon as a floor pickup: crate-mounted, spinning, with a beacon. */
export function makePickup(id, color) {
  const g = new THREE.Group();
  const w = makeWeapon(id);
  w.rotation.z = Math.PI / 2;
  w.position.y = 0.9;
  g.add(w);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 2.6, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beacon.position.y = 1.3;
  g.add(beacon);
  const pad = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.04;
  g.add(pad);
  g.userData = { w, beacon, pad };
  return g;
}

export function makeBall() {
  const g = new THREE.Group();
  const t = ballTexture();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.3, 28, 18), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.25, metalness: 0.7 }));
  core.castShadow = true;
  g.add(core);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: 0xf3ff45, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(1.6);
  g.add(halo);
  const light = new THREE.PointLight(0xf3ff45, 4, 7, 1.6);
  g.add(light);
  g.userData = { core, halo, light };
  return g;
}

/** Junk thrown by the inmates. */
export function makeJunk(kind) {
  switch (kind) {
    case "bottle": {
      const g = new THREE.Group();
      g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.24, 8), new THREE.MeshPhysicalMaterial({ color: 0x3fa060, transparent: true, opacity: 0.7, roughness: 0.05, transmission: 0.3 }), [0, 0, 0]));
      g.add(mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.1, 8), new THREE.MeshPhysicalMaterial({ color: 0x3fa060, transparent: true, opacity: 0.7 }), [0, 0.16, 0]));
      return g;
    }
    case "brick":
      return mesh(new THREE.BoxGeometry(0.24, 0.1, 0.12), std(0x8a3a22, { roughness: 0.9 }));
    case "battery": {
      const g = new THREE.Group();
      g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.24, 10), std(0x22262c, { metalness: 0.8 })));
      g.add(mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.06, 10), glowMat(0x6ff6ff, 3)));
      return g;
    }
    case "can":
      return mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.42, 12, 1, true), std(0x5a6068, { metalness: 0.8, side: THREE.DoubleSide }));
    case "tire": {
      const g = new THREE.Group();
      g.add(mesh(new THREE.TorusGeometry(0.22, 0.09, 8, 16), std(0x111111, { roughness: 0.9 })));
      g.add(new THREE.PointLight(0xff6a1a, 2, 4));
      g.userData.fire = true;
      return g;
    }
    case "slop":
      return mesh(new THREE.SphereGeometry(0.14, 8, 6), std(0x7c8a2a, { roughness: 0.2, emissive: 0x2a3a00, emissiveIntensity: 0.5 }));
    default:
      return mesh(new THREE.BoxGeometry(0.4, 0.3, 0.3), std(0x3a4048, { metalness: 0.7 }));
  }
}

// ---------------------------------------------------------------- crowd
/** One merged inmate figure. aPart: 0 body, 1 left arm, 2 right arm, 3 head. */
function crowdFigure() {
  const parts = [];
  const add = (geo, part, x, y, z) => {
    geo.translate(x, y, z);
    const n = geo.attributes.position.count;
    geo.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    parts.push(geo.toNonIndexed ? geo : geo);
  };
  add(new THREE.CylinderGeometry(0.17, 0.2, 0.62, 6), 0, 0, 1.08, 0); // torso
  add(new THREE.CylinderGeometry(0.17, 0.1, 0.78, 6), 0, 0, 0.4, 0); // legs
  add(new THREE.BoxGeometry(0.09, 0.5, 0.09), 1, -0.25, 1.1, 0);
  add(new THREE.BoxGeometry(0.09, 0.5, 0.09), 2, 0.25, 1.1, 0);
  add(new THREE.IcosahedronGeometry(0.13, 1), 3, 0, 1.55, 0);
  // merge
  let count = 0;
  const geos = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of geos) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const part = new Float32Array(count);
  let o = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    part.set(g.attributes.aPart.array.slice(0, n), o);
    o += n;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("aPart", new THREE.BufferAttribute(part, 1));
  return geo;
}

/** Thousands of inmates on the galleries, animated on the GPU: bouncing, fist-pumping, waves, throws. */
export function makeCrowd(spots, palette) {
  const geo = crowdFigure();
  const N = spots.length;
  const phase = new Float32Array(N);
  const pers = new Float32Array(N);
  const thr = new Float32Array(N).fill(-99);
  for (let i = 0; i < N; i++) {
    phase[i] = Math.random();
    pers[i] = Math.random();
  }
  geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
  geo.setAttribute("aPers", new THREE.InstancedBufferAttribute(pers, 1));
  const thrAttr = new THREE.InstancedBufferAttribute(thr, 1);
  thrAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aThrow", thrAttr);
  const uniforms = { uTime: { value: 0 }, uHype: { value: 0.3 }, uGoal: { value: -99 }, uWave: { value: -99 }, uRiot: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aPart; attribute float aPhase; attribute float aPers; attribute float aThrow;
        uniform float uTime; uniform float uHype; uniform float uGoal; uniform float uWave; uniform float uRiot;
        vec3 rotZ(vec3 p, vec3 c, float a){ p-=c; float s=sin(a), co=cos(a); p.xy=mat2(co,s,-s,co)*p.xy; return p+c; }
        vec3 rotX(vec3 p, vec3 c, float a){ p-=c; float s=sin(a), co=cos(a); p.yz=mat2(co,s,-s,co)*p.yz; return p+c; }`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float t = uTime;
        float energy = clamp(uHype * (0.55 + aPers * 0.8) + uRiot, 0.0, 1.6);
        float since = t - uGoal;
        float goal = since > 0.0 ? exp(-since * 0.7) : 0.0;
        vec3 wp = vec3(instanceMatrix[3]);
        float wave = exp(-pow(wp.x * 0.5 + wp.z * 0.2 - (t - uWave) * 14.0 + 40.0, 2.0) / 18.0) * step(0.0, t - uWave) * step(t - uWave, 9.0);
        float freq = 1.4 + aPers * 1.2 + energy * 1.4;
        float hop = abs(sin(t * freq * 3.14159 + aPhase * 6.283));
        float lift = hop * (0.02 + energy * 0.09 + goal * 0.42 * (0.4 + aPers)) + wave * 0.45;
        float sway = sin(t * 1.3 + aPhase * 20.0) * 0.05;
        if (aPart > 0.5 && aPart < 2.5) {
          float side = aPart < 1.5 ? -1.0 : 1.0;
          float raise = clamp(energy * 0.75 + goal * 1.2 + wave * 1.5 + step(0.82, aPers) * 0.4, 0.0, 1.0);
          float pump = sin(t * freq * 6.283 + aPhase * 6.283 + side) * 0.45 * energy;
          float a = (0.12 + raise * 2.6 + pump * raise) * -side;
          transformed = rotZ(transformed, vec3(side * 0.25, 1.33, 0.0), a);
          float th = t - aThrow;
          if (side > 0.0 && th > 0.0 && th < 0.8) {
            float k = th / 0.8;
            float sw = k < 0.4 ? -k / 0.4 * 2.6 : -2.6 + (k - 0.4) / 0.6 * 4.2;
            transformed = rotX(transformed, vec3(side * 0.25, 1.33, 0.0), sw);
          }
        }
        if (aPart > 2.5) transformed.y += sin(t * freq * 6.283 + aPhase * 3.0) * 0.03 * energy;
        transformed.x += sway * (transformed.y / 1.6);
        transformed.y += lift;`,
      );
  };
  const inst = new THREE.InstancedMesh(geo, mat, N);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    const s = spots[i];
    q.setFromAxisAngle(yAxis, s.ry);
    const sc = 0.92 + Math.random() * 0.2;
    m4.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(sc, sc, sc));
    inst.setMatrixAt(i, m4);
    col.set(palette[Math.floor(Math.random() * palette.length)]).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
    inst.setColorAt(i, col);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.frustumCulled = false;
  inst.castShadow = false;
  inst.receiveShadow = false;
  return { mesh: inst, uniforms, throwAttr: thrAttr, spots };
}

// ---------------------------------------------------------------- arena
/** The prison cage: deck, goal maws with 1/3/5 zones, chain-link cage, cell-block galleries with the crowd,
 * guard towers, searchlights, chutes, neon signs, jumbotron and city skyline. */
export function makeArena(th, teamL, teamR) {
  const g = new THREE.Group();
  const U = {};
  // deck
  const pt = pitchTextures(th);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH.w, PITCH.h),
    new THREE.MeshStandardMaterial({ map: pt.map, emissiveMap: pt.emissive, emissive: 0xffffff, emissiveIntensity: 0.9, normalMap: pt.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughnessMap: pt.rough, roughness: 0.9, metalness: 0.6 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  U.floor = floor;
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(200, 160), std(0x07080a, { roughness: 0.9, metalness: 0.2 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.02;
  outer.receiveShadow = true;
  g.add(outer);

  // ---- goal maws
  U.goals = [];
  const wallTex = metalPanel(7, 0x22272e);
  wallTex.repeat.set(4, 1.5);
  for (const s of [-1, 1]) {
    const owner = s > 0 ? teamR : teamL; // team defending this end
    const attacker = s > 0 ? teamL : teamR;
    const G = new THREE.Group();
    G.position.x = s * FL;
    G.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; // local +z faces the pitch
    // wall with the gate opening (built from blocks)
    const wm = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.55, metalness: 0.75, color: 0x9aa4ae });
    const H = 10;
    const side = FW + 2 - 4;
    const blocks = [
      [-(4 + side / 2), H / 2, side, H], // either side of the gate
      [4 + side / 2, H / 2, side, H],
      [0, (3 + H) / 2, 8, H - 3],
    ];
    for (const [x, y, w, h] of blocks) {
      const b = mesh(new THREE.BoxGeometry(w, h, 0.6), wm, [x, y, -0.35]);
      b.receiveShadow = true;
      G.add(b);
    }
    // gate tunnel (1 point)
    const tunnel = mesh(new THREE.BoxGeometry(8, 3, 4), new THREE.MeshStandardMaterial({ color: 0x020203, roughness: 1, side: THREE.BackSide }), [0, 1.5, -2.6]);
    G.add(tunnel);
    const tglow = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.8), new THREE.MeshBasicMaterial({ color: attacker.glow, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false }));
    tglow.position.set(0, 1.45, -4.4);
    G.add(tglow);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: owner.glow, emissiveIntensity: 1.4, roughness: 0.3 });
    for (const [x, y, w, h] of [[0, 3.05, 8.3, 0.18], [-4.08, 1.5, 0.18, 3.1], [4.08, 1.5, 0.18, 3.1]]) G.add(mesh(new THREE.BoxGeometry(w, h, 0.2), frameMat, [x, y, 0.02], [0, 0, 0], [1, 1, 1], false));
    // rings (3 points) and the Eye (5 points)
    const hole = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const rings = [];
    for (const z of [-7.5, 7.5]) {
      const r = mesh(new THREE.TorusGeometry(1.3, 0.13, 12, 40), frameMat, [z * (s > 0 ? 1 : -1), 4.4, 0.05], [0, 0, 0], [1, 1, 1], false);
      G.add(r);
      G.add(mesh(new THREE.CircleGeometry(1.25, 32), hole, [z * (s > 0 ? 1 : -1), 4.4, 0.0], [0, 0, 0], [1, 1, 1], false));
      rings.push(r);
    }
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff2f2f, emissiveIntensity: 3, roughness: 0.2 });
    const eye = mesh(new THREE.TorusGeometry(0.9, 0.12, 12, 40), eyeMat, [0, 7.2, 0.05], [0, 0, 0], [1, 1, 1], false);
    G.add(eye);
    G.add(mesh(new THREE.CircleGeometry(0.86, 32), hole, [0, 7.2, 0.0], [0, 0, 0], [1, 1, 1], false));
    const iris = mesh(new THREE.CircleGeometry(0.3, 24), new THREE.MeshBasicMaterial({ color: 0xff2f2f, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }), [0, 7.2, -0.3], [0, 0, 0], [1, 1, 1], false);
    G.add(iris);
    // spikes around the Eye
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      G.add(mesh(new THREE.ConeGeometry(0.08, 0.5, 6), std(0x60686f, { metalness: 0.95, roughness: 0.25 }), [Math.cos(a) * 1.3, 7.2 + Math.sin(a) * 1.3, 0.1], [0, 0, a - Math.PI / 2]));
    }
    // value signs
    const sign = (txt, x, y, c) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ map: signTexture(txt, c, "", 256, 128), transparent: true }));
      m.position.set(x, y, 0.08);
      G.add(m);
    };
    sign("1", 0, 3.55, owner.glow);
    sign("3", 7.5, 6.2, owner.glow);
    sign("3", -7.5, 6.2, owner.glow);
    sign("5", 0, 8.75, 0xff2f2f);
    // team banner above the maw
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.8), new THREE.MeshBasicMaterial({ map: signTexture(owner.name.toUpperCase(), owner.glow, "DEFENDS THIS MAW"), transparent: true }));
    ban.position.set(0, 9.25, 0.1);
    G.add(ban);
    // goal spotlight
    const gl = new THREE.PointLight(owner.glow, 12, 16, 1.8);
    gl.position.set(0, 5, 3);
    G.add(gl);
    g.add(G);
    U.goals.push({ group: G, rings, eye, iris, frameMat, eyeMat, light: gl, side: s });
  }

  // ---- the cage: chain-link fence along both touchlines + end corners, posts, roof beams
  const link = chainlink();
  const fenceMat = new THREE.MeshStandardMaterial({ map: link, alphaMap: link, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xb8c4cf, metalness: 0.9, roughness: 0.35 });
  const fenceHs = (s) => (s > 0 ? 3.2 : 9); // the camera side is kept low so it never hides the play
  for (const s of [-1, 1]) {
    const fenceH = fenceHs(s);
    const t = link.clone();
    t.needsUpdate = true;
    t.repeat.set(FL * 2 * 2.2, fenceH * 2.2);
    const m = fenceMat.clone();
    m.map = t;
    m.alphaMap = t;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(FL * 2 + 0.4, fenceH), m);
    f.position.set(0, fenceH / 2, s * (FW + 0.3));
    g.add(f);
  }
  const postMat = std(0x2c3238, { metalness: 0.9, roughness: 0.35 });
  const stripMat = new THREE.MeshBasicMaterial({ color: th.neon });
  for (const s of [-1, 1]) {
    const fenceH = fenceHs(s);
    for (let x = -FL; x <= FL + 0.01; x += 4) {
      g.add(mesh(new THREE.BoxGeometry(0.22, fenceH + 0.4, 0.22), postMat, [x, (fenceH + 0.4) / 2, s * (FW + 0.35)]));
    }
    g.add(mesh(new THREE.BoxGeometry(FL * 2 + 0.6, 0.25, 0.3), postMat, [0, fenceH, s * (FW + 0.35)]));
    g.add(mesh(new THREE.BoxGeometry(FL * 2 + 0.6, 0.06, 0.32), stripMat, [0, 0.55, s * (FW + 0.35)], [0, 0, 0], [1, 1, 1], false));
    g.add(mesh(new THREE.BoxGeometry(FL * 2 + 0.6, 0.06, 0.32), stripMat, [0, fenceH - 0.2, s * (FW + 0.35)], [0, 0, 0], [1, 1, 1], false));
    if (s > 0) continue;
    // razor wire coil on top
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.02, 4, 10), std(0xaab4bd, { metalness: 1, roughness: 0.2 }));
    const wire = new THREE.InstancedMesh(coil.geometry, coil.material, 90);
    for (let i = 0; i < 90; i++) {
      const m4 = new THREE.Matrix4().compose(new THREE.Vector3(-FL + (i / 89) * FL * 2, fenceH + 0.45, s * (FW + 0.35)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2 + (i % 2) * 0.4, 0)), new THREE.Vector3(1, 1, 1));
      wire.setMatrixAt(i, m4);
    }
    g.add(wire);
  }
  // roof gantry
  const beamMat = std(0x15191e, { metalness: 0.85, roughness: 0.45 });
  for (let x = -FL; x <= FL; x += 10) g.add(mesh(new THREE.BoxGeometry(0.6, 0.9, FW * 2 + 14), beamMat, [x, 21, 0], [0, 0, 0], [1, 1, 1], false));
  for (const z of [-FW - 2, 0, FW + 2]) g.add(mesh(new THREE.BoxGeometry(FL * 2 + 20, 0.7, 0.5), beamMat, [0, 21.6, z], [0, 0, 0], [1, 1, 1], false));
  // floodlight banks hanging from the gantry
  U.floods = [];
  for (const x of [-20, 0, 20]) {
    for (const z of [-FW + 2, FW - 2]) {
      const bank = new THREE.Group();
      bank.position.set(x, 19.2, z);
      bank.add(mesh(new THREE.BoxGeometry(3.2, 0.5, 0.9), beamMat, [0, 0, 0], [0, 0, 0], [1, 1, 1], false));
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.7), new THREE.MeshBasicMaterial({ color: 0xf2f6ff }));
      lamp.rotation.x = Math.PI / 2;
      lamp.position.y = -0.26;
      bank.add(lamp);
      g.add(bank);
      U.floods.push(lamp);
    }
  }
  // weapon chutes from the roof
  U.chutes = [];
  for (const [x, z] of [[-14, -8], [14, 8], [-14, 8], [14, -8], [0, 0]]) {
    const c = new THREE.Group();
    c.position.set(x, 0, z);
    c.add(mesh(new THREE.CylinderGeometry(0.9, 0.9, 6, 16, 1, true), std(0x2a2f36, { metalness: 0.9, side: THREE.DoubleSide }), [0, 18, 0], [0, 0, 0], [1, 1, 1], false));
    c.add(mesh(new THREE.TorusGeometry(0.92, 0.08, 6, 24), new THREE.MeshBasicMaterial({ color: 0xff8a2a }), [0, 15, 0], [Math.PI / 2, 0, 0], [1, 1, 1], false));
    g.add(c);
    U.chutes.push(c);
  }

  // ---- cell-block galleries with the crowd
  const cb = cellBlock(th, 2);
  const slabMat = std(0x1c2026, { metalness: 0.6, roughness: 0.6 });
  const railMat = std(0x4a525c, { metalness: 0.9, roughness: 0.3 });
  const spots = [];
  const levels = [1.4, 4.6, 7.8, 11.0];
  const gal = (len, depth, along, place, nLv, lvls = levels) => {
    // along: "x" or "z"; place(lvIndex) => [center, yaw]
    for (let lv = 0; lv < nLv; lv++) {
      const y = lvls[lv];
      const [cx, cz, yaw] = place(lv);
      const grp = new THREE.Group();
      grp.position.set(cx, 0, cz);
      grp.rotation.y = yaw;
      g.add(grp);
      // slab, back wall with cells, railing
      grp.add(mesh(new THREE.BoxGeometry(len, 0.4, depth), slabMat, [0, y - 0.2, 0], [0, 0, 0], [1, 1, 1], false));
      const wallM = new THREE.MeshStandardMaterial({ map: cb.map.clone(), emissiveMap: cb.emissive.clone(), emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.7, metalness: 0.3 });
      wallM.map.repeat.set(len / 16, 1);
      wallM.emissiveMap.repeat.set(len / 16, 1);
      wallM.map.needsUpdate = wallM.emissiveMap.needsUpdate = true;
      const wall = mesh(new THREE.PlaneGeometry(len, 3.2), wallM, [0, y + 1.6, -depth / 2], [0, 0, 0], [1, 1, 1], false);
      grp.add(wall);
      grp.add(mesh(new THREE.BoxGeometry(len, 0.08, 0.08), railMat, [0, y + 1.05, depth / 2 - 0.1], [0, 0, 0], [1, 1, 1], false));
      grp.add(mesh(new THREE.BoxGeometry(len, 0.05, 0.06), new THREE.MeshBasicMaterial({ color: lv % 2 ? th.neon2 : th.neon }), [0, y - 0.02, depth / 2], [0, 0, 0], [1, 1, 1], false));
      const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.04, 1.05, 0.04), railMat, Math.floor(len / 0.5));
      for (let i = 0; i < bars.count; i++) bars.setMatrixAt(i, new THREE.Matrix4().makeTranslation(-len / 2 + i * 0.5 + 0.25, y + 0.52, depth / 2 - 0.1));
      grp.add(bars);
      // inmates: 2 rows
      const rows = depth > 2.5 ? 2 : 1;
      for (let row = 0; row < rows; row++) {
        for (let x = -len / 2 + 0.5; x < len / 2 - 0.4; x += 0.62 + Math.random() * 0.25) {
          if (Math.random() < 0.12) continue;
          const lz = depth / 2 - 0.6 - row * 0.85 - Math.random() * 0.15;
          const v = new THREE.Vector3(x, y, lz).applyEuler(new THREE.Euler(0, yaw, 0));
          spots.push({ x: cx + v.x, y, z: cz + v.z, ry: yaw + (Math.random() - 0.5) * 0.5 });
        }
      }
    }
  };
  // long sides: north (z<0) 4 levels, south (camera side) 2 lower levels set further back
  gal(FL * 2 + 8, 3.2, "x", (lv) => [0, -(FW + 3.4 + lv * 1.2), 0], 4);
  gal(FL * 2 + 8, 3.2, "x", (lv) => [0, FW + 5.5 + lv * 1.4, Math.PI], 2);
  // behind each maw (above the wall), facing the pitch
  for (const s of [-1, 1]) gal(FW * 2 + 6, 3.2, "z", (lv) => [s * (FL + 3.0 + lv * 1.6), 0, s > 0 ? -Math.PI / 2 : Math.PI / 2], 2, [10.4, 13.6]);
  const palette = [0xff7a1a, 0xff7a1a, 0xe86a10, 0x9aa0a6, 0xc8ccd0, 0x2a3038, 0x6a7078, teamL.color, teamR.color, 0xf0f0e8];
  U.crowd = makeCrowd(spots, palette);
  g.add(U.crowd.mesh);
  // phone lights / lighters / flares in the crowd
  const nF = 260;
  const fpos = new Float32Array(nF * 3);
  const fcol = new Float32Array(nF * 3);
  const fseed = new Float32Array(nF);
  for (let i = 0; i < nF; i++) {
    const s = spots[Math.floor(Math.random() * spots.length)];
    fpos.set([s.x, s.y + 1.9 + Math.random() * 0.4, s.z], i * 3);
    const c = new THREE.Color(Math.random() < 0.6 ? 0xfff0c0 : Math.random() < 0.5 ? th.neon : 0xff3b2a);
    fcol.set([c.r, c.g, c.b], i * 3);
    fseed[i] = Math.random() * 100;
  }
  const fgeo = new THREE.BufferGeometry();
  fgeo.setAttribute("position", new THREE.BufferAttribute(fpos, 3));
  fgeo.setAttribute("aColor", new THREE.BufferAttribute(fcol, 3));
  fgeo.setAttribute("aSeed", new THREE.BufferAttribute(fseed, 1));
  const fmat = new THREE.ShaderMaterial({
    uniforms: { map: { value: glowSprite() }, uTime: U.crowd.uniforms.uTime, uHype: U.crowd.uniforms.uHype },
    vertexShader: `attribute vec3 aColor; attribute float aSeed; varying vec3 vC; varying float vA; uniform float uTime; uniform float uHype;
      void main(){ vC=aColor; vA=0.35+0.65*abs(sin(uTime*(1.0+fract(aSeed)*3.0)+aSeed)); vA*=step(fract(aSeed*7.13), 0.35+uHype*0.6);
      vec3 p=position; p.x+=sin(uTime*2.0+aSeed)*0.15*uHype; vec4 mv=modelViewMatrix*vec4(p,1.); gl_PointSize=(18.0+fract(aSeed*3.1)*14.0)*30.0/max(1.0,-mv.z); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vC*t.rgb*1.6, t.a*vA); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flares = new THREE.Points(fgeo, fmat);
  flares.frustumCulled = false;
  g.add(flares);
  // banners hanging from the north rails
  for (let i = 0; i < 10; i++) {
    const team = i % 2 ? teamR : teamL;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.5, 6, 4), new THREE.MeshStandardMaterial({ color: team.color, emissive: team.color, emissiveIntensity: 0.3, side: THREE.DoubleSide, roughness: 0.9 }));
    b.position.set(-FL + 4 + i * 6, levels[1 + (i % 2)] - 0.85, -(FW + 3.4 + (1 + (i % 2)) * 1.2) + 1.62);
    g.add(b);
  }

  // ---- guard towers with searchlights
  U.towers = [];
  for (const [x, z] of [[-FL - 7, -FW - 7], [FL + 7, -FW - 7], [-FL - 7, FW + 8], [FL + 7, FW + 8]]) {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    t.add(mesh(new THREE.CylinderGeometry(1.2, 1.6, 16, 10), std(0x1a1e24, { metalness: 0.7 }), [0, 8, 0], [0, 0, 0], [1, 1, 1], false));
    t.add(mesh(new THREE.BoxGeometry(4, 2.4, 4), std(0x262c33, { metalness: 0.7 }), [0, 17.2, 0], [0, 0, 0], [1, 1, 1], false));
    t.add(mesh(new THREE.BoxGeometry(4.1, 0.6, 4.1), new THREE.MeshBasicMaterial({ color: 0xffd25a }), [0, 17.4, 0], [0, 0, 0], [1, 1, 1], false));
    t.add(mesh(new THREE.ConeGeometry(3, 1.6, 4), std(0x15191e), [0, 19.2, 0], [0, Math.PI / 4, 0], [1, 1, 1], false));
    const head = new THREE.Group();
    head.position.set(0, 18.7, 0);
    t.add(head);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 3.2, 30, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xe8f2ff, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.geometry.translate(0, -15, 0);
    cone.geometry.rotateX(-Math.PI / 2);
    head.add(cone);
    cone.visible = z < 0; // south towers sit behind the camera
    g.add(t);
    U.towers.push({ group: t, head, cone });
  }

  // ---- signs, jumbotron, skyline
  const big = new THREE.Mesh(new THREE.PlaneGeometry(22, 4), new THREE.MeshBasicMaterial({ map: signTexture(th.name, th.neon, th.city.toUpperCase() + " · RARIBLE DROID ORIGINALS"), transparent: true }));
  big.position.set(0, 17.6, -(FW + 9.5));
  g.add(big);
  U.sign = big;
  const board = document.createElement("canvas");
  board.width = 1024;
  board.height = 384;
  const btex = new THREE.CanvasTexture(board);
  btex.colorSpace = THREE.SRGBColorSpace;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.5), new THREE.MeshBasicMaterial({ map: btex }));
  scr.position.set(-FL + 2, 15.5, -(FW + 8));
  scr.rotation.y = 0.35;
  const scr2 = scr.clone();
  scr2.position.x = FL - 2;
  scr2.rotation.y = -0.35;
  g.add(scr, scr2);
  for (const sc of [scr, scr2]) g.add(mesh(new THREE.BoxGeometry(12.6, 5.1, 0.4), beamMat, [sc.position.x, sc.position.y, sc.position.z - 0.25], [0, sc.rotation.y, 0], [1, 1, 1], false));
  U.board = { canvas: board, ctx: board.getContext("2d"), tex: btex, last: "" };
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(130, 130, 90, 64, 1, true), new THREE.MeshBasicMaterial({ map: skyline(th), side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.position.y = 30;
  sky.material.map.repeat.set(2, 1);
  g.add(sky);
  // steam vents along the touchlines
  U.vents = [];
  for (let i = 0; i < 6; i++) U.vents.push(new THREE.Vector3(-FL + 6 + i * 10, 0.2, (i % 2 ? 1 : -1) * (FW + 0.8)));
  U.theme = th;
  g.userData = U;
  return g;
}

export { FL, FW };
