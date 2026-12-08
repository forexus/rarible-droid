// Volt Dodge 3D models: articulated athletes, the energy ball and the arenas. All built in code.
import * as THREE from "three";
import { courtTexture, courtGlow, ballTexture, numberTexture, backdropTexture, glowSprite, bannerTexture } from "./textures.js";

export const ARENAS = {
  volts: { id: "volts", floor: 0x14181b, line: 0xf3ff45, sky: [0x020408, 0x0b1420, 0x1a2a10], light: 0xf3ff45, fog: 0x05080c },
  prism: { id: "prism", floor: 0x160f22, line: 0x4ff3ff, sky: [0x08031a, 0x2a0b3e, 0x4a1050], light: 0xff4fd8, fog: 0x0d0618 },
  orbit: { id: "orbit", floor: 0x1b1e22, line: 0xff8a1f, sky: [0x000000, 0x07101c, 0x241006], light: 0xffb35c, fog: 0x07090d },
  glacier: { id: "glacier", floor: 0x0f2230, line: 0x7fe9ff, sky: [0x02060f, 0x0a2440, 0x1a4a60], light: 0xbff4ff, fog: 0x081520 },
  void: { id: "void", floor: 0x0b0814, line: 0xa66bff, sky: [0x000000, 0x0a0518, 0x1a0a30], light: 0xc9a6ff, fog: 0x05030c },
  solar: { id: "solar", floor: 0x1e0d08, line: 0xffc531, sky: [0x100200, 0x4a1206, 0xa02a08], light: 0xff7a2a, fog: 0x140603 },
};


function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.35, ...opts });
}

// ---------------------------------------------------------------- athlete
/**
 * An original futuristic athlete, rigged with groups so the renderer can pose it.
 * Faces +z. Returns { root, rig, mats } — rig holds every joint group.
 */
export function makeAthlete(team, pd) {
  const build = pd.build;
  const W = [0.86, 1, 1.18][build]; // width scale
  const Hs = [1.02, 1, 0.98][build];
  const suit = std(0x15181c, { roughness: 0.6, metalness: 0.2 });
  const armour = std(team.color, { roughness: 0.3, metalness: 0.55 });
  const trim = new THREE.MeshStandardMaterial({ color: team.glow, emissive: team.glow, emissiveIntensity: 0.9, roughness: 0.3 });
  const dark = std(team.accent, { roughness: 0.4, metalness: 0.6 });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: team.glow, emissiveIntensity: 1.4, roughness: 0.1, metalness: 0.8 });
  const mats = { suit, armour, trim, dark, visorMat };
  const mesh = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.scale.set(...scale);
    m.castShadow = true;
    return m;
  };
  const root = new THREE.Group();
  const body = new THREE.Group(); // turns to face
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = 0.98 * Hs;
  body.add(hips);
  hips.add(mesh(new THREE.CapsuleGeometry(0.17 * W, 0.12, 6, 12), suit, [0, 0, 0], [0, 0, Math.PI / 2]));
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);
  // chest: suit core + armour plates + glowing trim
  torso.add(mesh(new THREE.CapsuleGeometry(0.2 * W, 0.34, 6, 14), suit, [0, 0.32, 0]));
  torso.add(mesh(new THREE.BoxGeometry(0.46 * W, 0.34, 0.26), armour, [0, 0.42, 0.06], [0.08, 0, 0]));
  torso.add(mesh(new THREE.BoxGeometry(0.42 * W, 0.04, 0.27), trim, [0, 0.27, 0.07]));
  torso.add(mesh(new THREE.BoxGeometry(0.06, 0.26, 0.02), trim, [0, 0.43, 0.2]));
  // back number
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), new THREE.MeshBasicMaterial({ map: numberTexture(pd.num, team.glow), transparent: true }));
  num.position.set(0, 0.42, -0.14);
  num.rotation.y = Math.PI;
  torso.add(num);
  // shoulder pads
  const shoulders = [];
  for (const s of [-1, 1]) {
    const pad = mesh(new THREE.SphereGeometry(0.13 * W, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), armour, [s * 0.29 * W, 0.6, 0], [0, 0, -s * 0.5], [1.15, 0.9, 1]);
    torso.add(pad);
    if (build === 2) torso.add(mesh(new THREE.BoxGeometry(0.06, 0.05, 0.22), trim, [s * 0.34 * W, 0.66, 0], [0, 0, -s * 0.5]));
    // arm
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.3 * W, 0.56, 0);
    torso.add(shoulder);
    shoulder.add(mesh(new THREE.CapsuleGeometry(0.065 * W, 0.24, 4, 10), suit, [0, -0.17, 0]));
    const elbow = new THREE.Group();
    elbow.position.y = -0.34;
    shoulder.add(elbow);
    elbow.add(mesh(new THREE.CapsuleGeometry(0.06 * W, 0.22, 4, 10), armour, [0, -0.15, 0]));
    elbow.add(mesh(new THREE.TorusGeometry(0.065 * W, 0.016, 6, 16), trim, [0, -0.06, 0], [Math.PI / 2, 0, 0]));
    const hand = mesh(new THREE.SphereGeometry(0.07, 10, 8), dark, [0, -0.32, 0]);
    elbow.add(hand);
    shoulders.push({ shoulder, elbow, hand, s });
  }
  // head + helmet
  const neck = new THREE.Group();
  neck.position.y = 0.72;
  torso.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.17;
  neck.add(head);
  const shell = mesh(new THREE.SphereGeometry(0.17, 20, 16), dark, [0, 0, 0], [0, 0, 0], [1, 1.05, 1.08]);
  head.add(shell);
  const visor = mesh(new THREE.SphereGeometry(0.175, 24, 10, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.38, Math.PI * 0.2), visorMat, [0, 0, 0], [0, Math.PI / 2, 0], [1, 1.05, 1.1]);
  head.add(visor);
  switch (pd.helm) {
    case "fin":
      head.add(mesh(new THREE.BoxGeometry(0.035, 0.16, 0.34), armour, [0, 0.17, -0.02], [0.25, 0, 0]));
      head.add(mesh(new THREE.BoxGeometry(0.04, 0.03, 0.3), trim, [0, 0.25, -0.04], [0.25, 0, 0]));
      break;
    case "horns":
      for (const s of [-1, 1]) head.add(mesh(new THREE.ConeGeometry(0.04, 0.24, 8), armour, [s * 0.12, 0.18, -0.02], [-0.3, 0, -s * 0.55]));
      break;
    case "crest":
      for (let k = 0; k < 5; k++) head.add(mesh(new THREE.BoxGeometry(0.04, 0.07 + k * 0.012, 0.05), k % 2 ? trim : armour, [0, 0.19, 0.12 - k * 0.07], [0.15 * k, 0, 0]));
      break;
    case "halo": {
      const halo = mesh(new THREE.TorusGeometry(0.17, 0.016, 8, 32), trim, [0, 0.29, 0], [Math.PI / 2, 0, 0]);
      head.add(halo);
      head.userData.halo = halo;
      break;
    }
    case "dome":
      head.add(mesh(new THREE.SphereGeometry(0.205, 20, 14), new THREE.MeshPhysicalMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, clearcoat: 1 }), [0, 0.02, 0]));
      break;
    default:
      for (const s of [-1, 1]) head.add(mesh(new THREE.BoxGeometry(0.05, 0.12, 0.12), armour, [s * 0.17, 0, 0]));
  }
  // legs
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.12 * W, -0.05, 0);
    hips.add(hip);
    hip.add(mesh(new THREE.CapsuleGeometry(0.085 * W, 0.3, 4, 10), suit, [0, -0.22, 0]));
    hip.add(mesh(new THREE.BoxGeometry(0.17 * W, 0.2, 0.06), armour, [0, -0.22, 0.08]));
    const knee = new THREE.Group();
    knee.position.y = -0.46;
    hip.add(knee);
    knee.add(mesh(new THREE.CapsuleGeometry(0.075 * W, 0.28, 4, 10), armour, [0, -0.2, 0]));
    knee.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), trim, [0, 0, 0.06], [0, 0, 0], [1, 0.6, 0.5]));
    const foot = mesh(new THREE.BoxGeometry(0.13 * W, 0.08, 0.26), dark, [0, -0.42, 0.05]);
    knee.add(foot);
    knee.add(mesh(new THREE.BoxGeometry(0.135 * W, 0.02, 0.27), trim, [0, -0.38, 0.05]));
    legs.push({ hip, knee, s });
  }
  // energy aura (for supers), shown by the renderer
  const aura = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.75, 2.2, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: team.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  aura.position.y = 1.0;
  root.add(aura);
  // ground ring + shadow blob
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 32), new THREE.MeshBasicMaterial({ color: team.glow, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  root.add(ring);
  root.scale.setScalar([1.0, 1.0, 1.06][build] * Hs);
  return { root, body, rig: { hips, torso, neck, head, arms: shoulders, legs }, mats, aura, ring };
}

// ---------------------------------------------------------------- ball
export function makeBall() {
  const g = new THREE.Group();
  const tex = ballTexture();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 32, 20),
    new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.25, metalness: 0.6 }),
  );
  core.castShadow = true;
  g.add(core);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(1.4);
  g.add(halo);
  const light = new THREE.PointLight(0xffffff, 3, 6, 1.6);
  g.add(light);
  g.userData = { core, halo, light };
  return g;
}

export function makeShard(color) {
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.5, roughness: 0.1 }));
  m.scale.set(1, 1.6, 1);
  return m;
}

// ---------------------------------------------------------------- arena
/** Court, centre laser wall, stands with a holographic crowd, screens, spotlights and backdrop. */
export function makeArena(themeKey, teamL, teamR) {
  const th = ARENAS[themeKey] || ARENAS.volts;
  const g = new THREE.Group();
  // floor (30 × 15 m textured area)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 15),
    new THREE.MeshStandardMaterial({ map: courtTexture(th), emissiveMap: courtGlow(th), emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.22, metalness: 0.55 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  // outer apron
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(80, 50), new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: 0.6, metalness: 0.4 }));
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.01;
  apron.receiveShadow = true;
  g.add(apron);
  // centre laser wall
  const laser = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 2.4, 1, 1),
    new THREE.MeshBasicMaterial({ color: th.line, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  laser.rotation.y = Math.PI / 2;
  laser.position.y = 1.2;
  g.add(laser);
  for (const z of [-6.5, 6.5]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 2.6, 12), new THREE.MeshStandardMaterial({ color: 0x1a1d21, metalness: 0.8, roughness: 0.3 }));
    post.position.set(0, 1.3, z);
    post.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: th.line }));
    cap.position.set(0, 2.65, z);
    g.add(post, cap);
  }
  // side boards (LED rails) around the play area
  const railMat = new THREE.MeshStandardMaterial({ color: 0x0e1114, metalness: 0.7, roughness: 0.35 });
  const railGlow = new THREE.MeshBasicMaterial({ color: th.line });
  for (const z of [-9.4, 9.4]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(34, 0.9, 0.3), railMat);
    rail.position.set(0, 0.45, z);
    rail.receiveShadow = true;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(34, 0.06, 0.32), railGlow);
    strip.position.set(0, 0.86, z);
    g.add(rail, strip);
  }
  for (const x of [-16.6, 16.6]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.9, 19), railMat);
    rail.position.set(x, 0.45, 0);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 19), railGlow);
    strip.position.set(x, 0.86, 0);
    g.add(rail, strip);
  }
  // tiered stands on three sides (the camera side stays open)
  const standMat = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.7, metalness: 0.3 });
  const tiers = new THREE.Group();
  for (let k = 0; k < 6; k++) {
    const back = new THREE.Mesh(new THREE.BoxGeometry(44, 0.7, 1.6), standMat);
    back.position.set(0, 0.6 + k * 0.75, -11.2 - k * 1.5);
    tiers.add(back);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 24), standMat);
      side.position.set(s * (19 + k * 1.5), 0.6 + k * 0.75, -2);
      tiers.add(side);
    }
  }
  g.add(tiers);
  // holographic crowd: instanced figures with team-coloured light sticks
  const crowdGeo = new THREE.CapsuleGeometry(0.22, 0.4, 3, 6);
  const N = 900;
  const crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.8 }), N);
  const seats = [];
  const col = new THREE.Color();
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    const k = i % 6;
    let x, z;
    const side = i % 3;
    if (side === 0) {
      x = -21 + ((i * 7.3) % 42);
      z = -11.2 - k * 1.5;
    } else {
      const s = side === 1 ? -1 : 1;
      x = s * (19 + k * 1.5);
      z = -13 + ((i * 3.7) % 22);
    }
    const y = 1.25 + k * 0.75;
    seats.push({ x, y, z, ph: Math.random() * 6.28 });
    m4.makeTranslation(x, y, z);
    crowd.setMatrixAt(i, m4);
    col.set(Math.random() < 0.5 ? teamL.color : teamR.color).lerp(new THREE.Color(0x222833), 0.55 + Math.random() * 0.3);
    crowd.setColorAt(i, col);
  }
  crowd.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(crowd);
  // big screens with team names
  const screens = [];
  for (const [i, team] of [teamL, teamR].entries()) {
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.4), new THREE.MeshBasicMaterial({ map: bannerTexture(team.name.toUpperCase(), "#" + new THREE.Color(team.color).getHexString()), transparent: true, opacity: 0.92 }));
    sc.position.set(i ? 9 : -9, 8.6, -20);
    g.add(sc);
    screens.push(sc);
  }
  const brand = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.5), new THREE.MeshBasicMaterial({ map: bannerTexture("RARIBLE DROID · VOLT DODGE", "#0b0e10", "#f3ff45") }));
  brand.position.set(0, 10.4, -20.5);
  g.add(brand);
  // spotlight beams
  const beams = [];
  for (let i = 0; i < 6; i++) {
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 18, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: i % 2 ? th.light : 0xffffff, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.set(-15 + i * 6, 9, -14);
    beam.rotation.x = 0.5;
    g.add(beam);
    beams.push(beam);
  }
  // backdrop cylinder
  const bg = new THREE.Mesh(new THREE.CylinderGeometry(70, 70, 60, 64, 1, true), new THREE.MeshBasicMaterial({ map: backdropTexture(th), side: THREE.BackSide, fog: false, depthWrite: false }));
  bg.position.y = 18;
  bg.rotation.y = Math.PI * 0.5;
  g.add(bg);
  g.userData = { theme: th, crowd, seats, laser, screens, beams };
  return g;
}
