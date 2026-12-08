// Procedural 3D models for Rariman. All geometry is built in code (no downloads).
import * as THREE from "three";
import { droidTexture, botTextures, cardTexture, glowSprite } from "./textures.js";

const VOLT = 0xf3ff45;

function std(opts) {
  return new THREE.MeshStandardMaterial(opts);
}

/** The hero: a hovering Rarible maintenance droid with a wrap-around visor and an intake ring. */
export function makeDroid() {
  const root = new THREE.Group();
  root.name = "droid";
  const body = new THREE.Group();
  root.add(body);

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 48, 32),
    new THREE.MeshPhysicalMaterial({ map: droidTexture(), roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.18 }),
  );
  shell.castShadow = true;
  shell.rotation.y = Math.PI; // R badge faces backwards
  body.add(shell);

  // visor band: a dark glass shell section across the front
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.352, 48, 16, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.34, Math.PI * 0.2),
    new THREE.MeshPhysicalMaterial({ color: 0x050708, roughness: 0.08, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 }),
  );
  visor.rotation.y = Math.PI / 2; // centre of the band faces +z (forward)
  body.add(visor);

  // single scanning eye (a stretched capsule glowing volt)
  const eyeMat = new THREE.MeshBasicMaterial({ color: VOLT });
  const eye = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.16, 6, 12), eyeMat);
  eye.rotation.z = Math.PI / 2;
  eye.position.set(0, 0.06, 0.345);
  body.add(eye);
  root.userData.eye = eye;
  root.userData.eyeMat = eyeMat;

  // equator trim
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.343, 0.018, 10, 64), std({ color: 0x1b2021, roughness: 0.4, metalness: 0.8 }));
  trim.rotation.x = Math.PI / 2;
  trim.position.y = -0.07;
  body.add(trim);

  // intake ring under the chin – it "breathes" when collecting
  const intake = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 12, 40), new THREE.MeshBasicMaterial({ color: VOLT }));
  intake.position.set(0, -0.12, 0.29);
  intake.rotation.x = -0.6;
  body.add(intake);
  root.userData.intake = intake;

  // side fins
  const finMat = std({ color: 0x2a3135, roughness: 0.35, metalness: 0.85 });
  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.26), finMat);
    fin.position.set(s * 0.36, -0.02, -0.04);
    fin.rotation.z = s * 0.25;
    fin.castShadow = true;
    body.add(fin);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.03, 0.2), new THREE.MeshBasicMaterial({ color: VOLT }));
    tip.position.set(s * 0.375, 0.07, -0.04);
    tip.rotation.z = s * 0.25;
    body.add(tip);
  }

  // antenna
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.22, 8), finMat);
  mast.position.set(0.1, 0.4, -0.08);
  mast.rotation.z = -0.25;
  body.add(mast);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshBasicMaterial({ color: VOLT }));
  bulb.position.set(0.128, 0.51, -0.08);
  body.add(bulb);
  root.userData.bulb = bulb;

  // thruster glow underneath
  const thrust = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.42, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: VOLT, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  thrust.rotation.x = Math.PI;
  thrust.position.y = -0.48;
  root.add(thrust);
  root.userData.thrust = thrust;

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 40), new THREE.MeshBasicMaterial({ color: VOLT }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.3;
  root.add(ring);
  root.userData.ring = ring;

  const light = new THREE.PointLight(VOLT, 6, 4.2, 1.6);
  light.position.y = 0.1;
  root.add(light);
  root.userData.light = light;
  root.userData.body = body;
  return root;
}

function eyes(group, z = 0.27, y = 0.05, spread = 0.11, size = 0.075) {
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x050505 });
  const out = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group();
    e.position.set(s * spread, y, z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 14), white);
    ball.scale.set(1, 1.25, 0.7);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(size * 0.48, 14, 10), pupilMat);
    pupil.position.z = size * 0.55;
    e.add(ball, pupil);
    group.add(e);
    out.push({ group: e, ball, pupil, white });
  }
  return out;
}

/** Four rogue bots, each with its own silhouette. Returns { root, body, eyes, parts, mats }. */
export function makeBot(def) {
  const root = new THREE.Group();
  root.name = def.id;
  const body = new THREE.Group();
  root.add(body);
  const tx = botTextures(def.color);
  const hull = new THREE.MeshStandardMaterial({ map: tx.map, emissiveMap: tx.emissiveMap, emissive: new THREE.Color(def.color), emissiveIntensity: 1.1, roughness: 0.35, metalness: 0.7 });
  const trimMat = std({ color: 0x15191b, roughness: 0.3, metalness: 0.9 });
  const glowMat = new THREE.MeshBasicMaterial({ color: def.color });
  const mats = { hull, glow: glowMat, trim: trimMat };
  const parts = {};
  let eyeZ = 0.27;

  switch (def.id) {
    case "rugpull": {
      // spiked mine
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), hull);
      core.castShadow = true;
      body.add(core);
      const spikeGeo = new THREE.ConeGeometry(0.06, 0.2, 10);
      const pts = new THREE.IcosahedronGeometry(0.3, 0).attributes.position;
      const seen = new Set();
      parts.spikes = new THREE.Group();
      for (let i = 0; i < pts.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(pts, i).normalize();
        const k = v.toArray().map((n) => n.toFixed(2)).join();
        if (seen.has(k) || v.z > 0.55) continue;
        seen.add(k);
        const sp = new THREE.Mesh(spikeGeo, trimMat);
        sp.position.copy(v.clone().multiplyScalar(0.33));
        sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), glowMat);
        tip.position.copy(v.clone().multiplyScalar(0.44));
        parts.spikes.add(sp, tip);
      }
      body.add(parts.spikes);
      eyeZ = 0.26;
      break;
    }
    case "frontrunner": {
      // forward-leaning dart
      const dart = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.62, 4, 1), hull);
      dart.rotation.x = Math.PI / 2;
      dart.rotation.y = Math.PI / 4;
      dart.position.z = -0.02;
      dart.castShadow = true;
      body.add(dart);
      const back = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.12, 4), trimMat);
      back.rotation.x = Math.PI / 2;
      back.rotation.y = Math.PI / 4;
      back.position.z = -0.32;
      body.add(back);
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.24), hull);
        wing.position.set(s * 0.3, -0.04, -0.12);
        wing.rotation.z = s * -0.35;
        wing.castShadow = true;
        body.add(wing);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.03), glowMat);
        lamp.position.set(s * 0.32, -0.02, -0.01);
        lamp.rotation.z = s * -0.35;
        body.add(lamp);
      }
      const jet = new THREE.Mesh(new THREE.CircleGeometry(0.15, 4), glowMat);
      jet.position.z = -0.39;
      jet.rotation.y = Math.PI;
      jet.rotation.z = Math.PI / 4;
      body.add(jet);
      eyeZ = 0.16;
      parts.wingTilt = true;
      break;
    }
    case "sandwich": {
      // two crusher plates with a glowing core in between
      const plateGeo = new THREE.CylinderGeometry(0.33, 0.3, 0.12, 6);
      const top = new THREE.Mesh(plateGeo, hull);
      const bottom = new THREE.Mesh(plateGeo, hull);
      top.castShadow = bottom.castShadow = true;
      top.position.y = 0.17;
      bottom.position.y = -0.17;
      bottom.rotation.y = Math.PI / 6;
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), glowMat);
      const cage = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 32), trimMat);
      cage.rotation.x = Math.PI / 2;
      body.add(top, bottom, coreMesh, cage);
      for (let k = 0; k < 3; k++) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 6), trimMat);
        const a = (Math.PI * 2 * k) / 3 + 0.5;
        rod.position.set(Math.cos(a) * 0.25, 0, Math.sin(a) * 0.25);
        body.add(rod);
      }
      parts.top = top;
      parts.bottom = bottom;
      parts.core = coreMesh;
      eyeZ = 0.3;
      parts.eyeY = 0.17;
      break;
    }
    default: {
      // paperhands: folded origami body with two flapping paper hands
      const g = new THREE.OctahedronGeometry(0.32, 0);
      g.scale(1, 1.05, 0.62);
      const fold = new THREE.Mesh(g, hull);
      fold.castShadow = true;
      body.add(fold);
      const crease = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.012, 6, 4), glowMat);
      crease.rotation.z = Math.PI / 4;
      crease.scale.set(1, 1.05, 1);
      body.add(crease);
      parts.hands = [];
      for (const s of [-1, 1]) {
        const handGeo = new THREE.PlaneGeometry(0.26, 0.2, 1, 1);
        handGeo.translate(s * 0.13, 0, 0);
        const hand = new THREE.Mesh(handGeo, new THREE.MeshStandardMaterial({ color: 0xf2f4f8, emissive: def.color, emissiveIntensity: 0.25, side: THREE.DoubleSide, roughness: 0.7 }));
        hand.position.set(s * 0.22, -0.02, 0);
        hand.castShadow = true;
        body.add(hand);
        parts.hands.push({ mesh: hand, side: s });
      }
      eyeZ = 0.2;
      break;
    }
  }

  const eyeSet = eyes(body, eyeZ, parts.eyeY ?? 0.05);

  // hover skirt
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.02, 0.26, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  skirt.position.y = -0.4;
  root.add(skirt);

  const light = new THREE.PointLight(def.color, 3.5, 3.2, 1.8);
  light.position.y = 0;
  root.add(light);

  return { root, body, eyes: eyeSet, parts, mats, skirt, light, color: new THREE.Color(def.color) };
}

/** Collectible: a rotating holographic card on a light pedestal. */
export function makeBonus(item) {
  const root = new THREE.Group();
  const face = cardTexture(item);
  const mat = new THREE.MeshPhysicalMaterial({ map: face, emissiveMap: face, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.4, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6 });
  const edge = std({ color: 0xd8dccd, metalness: 1, roughness: 0.2 });
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.66, 0.025), [edge, edge, edge, edge, mat, mat]);
  card.castShadow = true;
  root.add(card);
  const pad = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: VOLT }));
  pad.rotation.x = Math.PI / 2;
  pad.position.y = -0.5;
  root.add(pad);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, 1.2, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: VOLT, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.position.y = 0;
  root.add(beam);
  const light = new THREE.PointLight(0xffffff, 3, 3, 1.6);
  root.add(light);
  root.userData = { card, pad, beam };
  return root;
}

/** Shared geometry/material for the data bits (InstancedMesh) and the volt cores. */
export function bitAssets() {
  const geo = new THREE.OctahedronGeometry(0.085, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfaffc8, emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.1 });
  return { geo, mat };
}

export function makeCore() {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: VOLT, emissiveIntensity: 2.6, roughness: 0.2 });
  const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), mat);
  root.add(gem);
  const rings = [];
  for (let i = 0; i < 2; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.3 + i * 0.07, 0.014, 6, 48), new THREE.MeshBasicMaterial({ color: VOLT, transparent: true, opacity: 0.85 }));
    r.rotation.x = Math.PI / 2 + i * 0.7;
    root.add(r);
    rings.push(r);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: VOLT, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(1.3);
  root.add(halo);
  root.userData = { gem, rings, halo, mat };
  return root;
}
