// Primal Apes: the three playable characters (Camo, Frost, Ember), skinned meshes converted by
// tools/royale/blender_ape.py. They are animated procedurally on their bones every frame:
// two-bone IK puts the feet on a walk cycle in the direction of travel (strafing and back-pedalling
// included) and both hands on the weapon's grip and fore-end, the fingers curl round what they hold,
// the upper body follows the aim. Hitboxes are capsules on the posed skeleton, so a headshot is a
// headshot and a shot in the arm is a shot in the arm.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { asset, loadModel, packed } from "../assets";
import { cutMaterial } from "../world/materials";
import { parachuteModel, podModel, weaponModel, type AnimState } from "./models";
import { def, RARITY } from "./weapons";

/** every playable character: the three Primal Apes and the five soldiers (same rig, same converter) */
export const APES = [
  { id: "camo", dir: "apes", h: 1.85, name: "Camo", tag: "Jungle sniper" },
  { id: "white", dir: "apes", h: 1.85, name: "Frost", tag: "Spiked crest, shades on" },
  { id: "red", dir: "apes", h: 1.85, name: "Ember", tag: "Bone-necklace bruiser" },
  { id: "red", dir: "soldiers", h: 1.8, name: "Crimson", tag: "Red-camo assault trooper" },
  { id: "olive", dir: "soldiers", h: 1.8, name: "Ranger", tag: "Olive-drab operator" },
  { id: "snow", dir: "soldiers", h: 1.8, name: "Arctic", tag: "Snow-camo recon" },
  { id: "desert", dir: "soldiers", h: 1.8, name: "Dune", tag: "Desert-camo marksman" },
  { id: "woodland", dir: "soldiers", h: 1.8, name: "Viper", tag: "Woodland-camo point man" },
] as const;
const NCH = APES.length;
/** the world boss: same rig and converter as the fighters, never offered in the picker */
export const BOSS_KIND = NCH;
const BOSS = { id: "mech", dir: "boss", h: 4.4, name: "Warhead", tag: "" };
const CHARS: readonly { id: string; dir: string; h: number; name: string; tag: string }[] = [...APES, BOSS];
let bossGun: THREE.Object3D | null = null;
export function bossReady() {
  return !!TPL[BOSS_KIND] && !!bossGun;
}

type Tpl = { scene: THREE.Object3D; joints: Record<string, number[]>; radii: Record<string, number>; height: number };
const TPL: (Tpl | null)[] = CHARS.map(() => null);

export function apesReady() {
  return TPL.slice(0, NCH).every((t) => t);
}

let playerApe = -1;
/** the local player's ape: bots then wear the other two, so nobody mistakes a bot for themselves */
export function setPlayerApe(k: number) {
  playerApe = k;
}
export function apeIndex(id: string, pick?: number) {
  if (pick !== undefined && pick >= 0 && pick < NCH) return pick;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  h = Math.abs(h);
  if (playerApe >= 0 && playerApe < NCH) return APES.map((_, k) => k).filter((k) => k !== playerApe)[h % (NCH - 1)];
  return h % NCH;
}

export async function loadApes() {
  if (apesReady()) return;
  const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
  if (packed) draco.setDecoderConfig({ type: "js" });
  const loader = new GLTFLoader().setDRACOLoader(draco);
  await Promise.all(
    CHARS.map(async (a, i) => {
      try {
        const g = await loadModel(loader, asset(packed ? `${a.dir}/${a.id}.glb.json` : `${a.dir}/${a.id}.glb`));
        let rig: THREE.Object3D | null = null;
        g.scene.traverse((o) => {
          if (o.userData?.joints) rig = o;
          const m = o as THREE.SkinnedMesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          m.receiveShadow = true;
          m.frustumCulled = false;
          const mat = m.material as THREE.MeshStandardMaterial;
          mat.roughness = i === BOSS_KIND ? 0.6 : 0.88;
          mat.metalness = i === BOSS_KIND ? 0.15 : 0;
          if (i === BOSS_KIND && mat.map) {
            // dark armour plate: lift it a little so the mech reads against a grey city
            mat.emissive = new THREE.Color("#ffffff");
            mat.emissiveMap = mat.map;
            mat.emissiveIntensity = 0.35;
          }
          cutMaterial(mat);
        });
        const ud = (rig as THREE.Object3D | null)?.userData ?? {};
        TPL[i] = { scene: g.scene, joints: JSON.parse(ud.joints ?? "{}"), radii: JSON.parse(ud.radii ?? "{}"), height: Number(ud.height ?? 1.65) };
      } catch (e) {
        console.warn("ape model failed", a.id, e);
      }
    }),
  );
  try {
    const g = await loadModel(loader, asset(packed ? "boss/gatling.glb.json" : "boss/gatling.glb"));
    let root: THREE.Object3D | null = null;
    g.scene.traverse((o) => {
      if (o.userData?.gun) root = o;
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    bossGun = root ?? g.scene;
  } catch (e) {
    console.warn("boss gun failed", e);
  }
  draco.dispose();
}

// ------------------------------------------------------------------------------------------------
// bone helpers (world space)
// ------------------------------------------------------------------------------------------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m3 = new THREE.Matrix4(), _m4 = new THREE.Matrix4();
const wpos = (o: THREE.Object3D, out: THREE.Vector3) => out.setFromMatrixPosition(o.matrixWorld);

/** rotate a bone by a world-space rotation about its own origin */
function turn(bone: THREE.Object3D, dq: THREE.Quaternion) {
  bone.getWorldQuaternion(_q).premultiply(dq);
  bone.parent!.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2.multiply(_q));
  bone.updateMatrixWorld(true);
}

/** rotate `bone` so that the point `from` (world, rigid with the bone) moves toward `to` */
function aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  const p = wpos(bone, _e);
  const u = _c.subVectors(from, p);
  const v = _d.subVectors(to, p);
  if (u.lengthSq() < 1e-10 || v.lengthSq() < 1e-10) return;
  _q3.setFromUnitVectors(u.normalize(), v.normalize());
  turn(bone, _q3);
}

/** two-bone IK: upper -> mid -> end reaches for target, bending toward pole */
function ik2(upper: THREE.Object3D, mid: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) {
  const a = wpos(upper, new THREE.Vector3());
  const b = wpos(mid, new THREE.Vector3());
  const c = wpos(end, new THREE.Vector3());
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const toT = new THREE.Vector3().subVectors(target, a);
  const d = Math.max(0.01, Math.min(l1 + l2 - 1e-3, toT.length()));
  const dir = toT.normalize();
  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const bend = new THREE.Vector3().subVectors(pole, a);
  bend.addScaledVector(dir, -bend.dot(dir));
  if (bend.lengthSq() < 1e-8) bend.set(0, -1, 0);
  bend.normalize();
  const midT = a.clone().addScaledVector(dir, cosA * l1).addScaledVector(bend, sinA * l1);
  aim(upper, b, midT);
  wpos(end, c);
  aim(mid, c, a.copy(dir).multiplyScalar(d).add(wpos(upper, _a)));
}

/** set a bone's world orientation from a direction (bone -> child) and a "palm" normal, both world space */
function orient(bone: THREE.Bone, bindDir: THREE.Vector3, bindN: THREE.Vector3, bindQ: THREE.Quaternion, rootQ: THREE.Quaternion, dir: THREE.Vector3, n: THREE.Vector3) {
  // basis of the bind pose (root space) and of the wanted pose (world space)
  const bx = bindDir, by = bindN, bz = _a.crossVectors(bx, by);
  _m3.makeBasis(bx, by, bz);
  const tx = dir.clone().normalize();
  const ty = n.clone().addScaledVector(tx, -n.dot(tx)).normalize();
  const tz = _b.crossVectors(tx, ty);
  _m4.makeBasis(tx, ty, tz);
  // world = T * B^-1 * (rootQ * bindQ) ... with B in world terms (rootQ * B)
  const Bw = _q.setFromRotationMatrix(_m3).premultiply(rootQ);
  const Tw = _q2.setFromRotationMatrix(_m4);
  const want = Tw.multiply(Bw.invert()).multiply(_q3.copy(rootQ).multiply(bindQ));
  bone.parent!.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(want));
  bone.updateMatrixWorld(true);
}

// ------------------------------------------------------------------------------------------------
type HitPart = "head" | "torso" | "arm" | "leg";
export type ApeHit = { t: number; head: boolean; part: HitPart; mult: number };
export const PART_MULT: Record<HitPart, number> = { head: 1, torso: 1, arm: 0.8, leg: 0.75 };
type Cap = { a: THREE.Vector3; b: THREE.Vector3; r: number; part: HitPart };

const BONE_NAMES = ["hips", "spine", "chest", "neck", "head", "clav_L", "upperarm_L", "forearm_L", "twist_L", "hand_L", "fingers_L", "fingers2_L", "thumb_L",
  "clav_R", "upperarm_R", "forearm_R", "twist_R", "hand_R", "fingers_R", "fingers2_R", "thumb_R",
  "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R"] as const;
type BoneName = (typeof BONE_NAMES)[number];

/** the weapon and how it is held: points in the weapon's own frame (grip at the origin, muzzle toward -z) */
export type Held = { obj: THREE.Object3D; fore: THREE.Vector3 | null; mag: THREE.Object3D | null; magAt: THREE.Vector3 | null; magRest: THREE.Vector3; butt: THREE.Vector3; sightY: number; muzzleZ: number; pistol: boolean; heavy?: boolean; barrels?: THREE.Object3D | null; spin?: number };

export function holdInfo(w: THREE.Object3D, cls: string): Held {
  const u = w.userData;
  const fore = u.twoHand ? new THREE.Vector3(0, u.foreY ?? -0.01, u.twoHand) : null;
  const mag = (u.mag as THREE.Object3D | undefined) ?? null;
  return {
    obj: w, fore, mag, magAt: (u.magAt as THREE.Vector3 | null) ?? null, magRest: mag ? mag.position.clone() : new THREE.Vector3(), butt: u.butt ? (u.butt as THREE.Vector3).clone() : new THREE.Vector3(0, 0.05, cls === "pistol" ? 0.05 : 0.22),
    sightY: u.sightY ?? 0.12, muzzleZ: u.muzzleZ ?? -0.4, pistol: cls === "pistol",
  };
}

/** reload choreography shared by third and first person: where the magazine and the support hand are */
export function reloadPose(r: number) {
  // 0 tilt -> 0.18 hand on mag -> 0.36 mag out and dropped -> 0.56 fresh mag from the belt -> 0.8 seated -> 1 back on the grip
  const tilt = r <= 0 ? 0 : Math.sin(Math.min(1, r * 1.15) * Math.PI);
  let magOut = 0, magShow = 1, hand = 0;
  if (r > 0) {
    if (r < 0.18) hand = r / 0.18;
    else if (r < 0.36) { hand = 1; magOut = (r - 0.18) / 0.18; }
    else if (r < 0.56) { hand = 2 + (r - 0.36) / 0.2; magShow = 0; }
    else if (r < 0.8) { hand = 3; magOut = 1 - (r - 0.56) / 0.24; }
    else hand = 4 + (r - 0.8) / 0.2;
    if (r >= 0.36 && r < 0.56) magOut = 1.6;
  }
  return { tilt, magOut, magShow, hand };
}

export class ApeRig {
  readonly isApe = true;
  readonly kind: number;
  root = new THREE.Group();
  body = new THREE.Group();
  model: THREE.Object3D;
  glider: THREE.Group;
  pod: THREE.Group;
  podFire: THREE.ShaderMaterial;
  weapon: THREE.Object3D | null = null;
  weaponId = "";
  phase = 0;
  scale = 1;
  held: Held | null = null;
  bones = {} as Record<BoneName, THREE.Bone>;
  private bind = {} as Record<BoneName, THREE.Quaternion>;
  private bindW = {} as Record<BoneName, THREE.Quaternion>;
  private lod0: THREE.Object3D | null = null;
  private lod1: THREE.Object3D | null = null;
  private arms: THREE.Object3D | null = null;
  private gunPivot = new THREE.Group();
  private S: number;
  private K = 1;
  private J: Record<string, THREE.Vector3> = {};
  private R: Record<string, number>;
  private caps: Cap[] = [];
  private capT = -1;
  private smooth = { lean: 0, crouch: 0, sit: 0, aim: 0, sprint: 0, ads: 0, dead: 0, swim: 0, air: 0, vx: 0, vz: 0, kick: 0 };
  private magVis = 1;
  /** camera position in the same space as root (set by the game each frame) for level of detail */
  static camPos = new THREE.Vector3();
  /** "arms" only: the first-person view model uses the arms mesh and nothing else */
  constructor(kind: number, opts: { armsOnly?: boolean } = {}) {
    this.kind = kind;
    const t = TPL[kind]!;
    this.model = SkeletonUtils.clone(t.scene);
    // the boss is animated as a man-sized rig and scaled as a whole, so the gait and the holds stay in proportion
    this.K = kind === BOSS_KIND ? CHARS[kind].h / 1.8 : 1;
    this.S = CHARS[kind].h / this.K / t.height;
    this.scale = this.K;
    this.root.scale.setScalar(this.K);
    this.R = t.radii;
    for (const [k, v] of Object.entries(t.joints)) this.J[k] = new THREE.Vector3(v[0], v[1], v[2]).multiplyScalar(this.S);
    this.model.scale.setScalar(this.S);
    this.body.add(this.model);
    this.root.add(this.body);
    this.model.traverse((o) => {
      if ((o as THREE.Bone).isBone && (BONE_NAMES as readonly string[]).includes(o.name)) this.bones[o.name as BoneName] = o as THREE.Bone;
      if (o.name === "body_lod0") this.lod0 = o;
      if (o.name === "body_lod1") this.lod1 = o;
      if (o.name === "arms") this.arms = o;
    });
    if (this.arms) this.arms.visible = !!opts.armsOnly;
    if (opts.armsOnly) {
      if (this.lod0) this.lod0.visible = false;
      if (this.lod1) this.lod1.visible = false;
    } else if (this.lod1) this.lod1.visible = false;
    this.model.updateMatrixWorld(true);
    for (const n of BONE_NAMES) {
      const b = this.bones[n];
      if (!b) continue;
      this.bind[n] = b.quaternion.clone();
      this.bindW[n] = b.getWorldQuaternion(new THREE.Quaternion());
    }
    this.body.add(this.gunPivot);
    if (kind === BOSS_KIND) this.setBossGun();
    this.glider = parachuteModel("#ffb31a");
    this.glider.visible = false;
    this.root.add(this.glider);
    const { pod, fire } = podModel("#ffb31a");
    pod.visible = false;
    pod.scale.setScalar(1.3);
    this.root.add(pod);
    this.pod = pod;
    this.podFire = fire;
  }

  get armsMesh() {
    return this.arms;
  }

  /** the mech's gatling: its own model, held at the hip by the grip and the carry handle */
  private setBossGun() {
    if (!bossGun) return;
    const w = bossGun.clone(true);
    const info = JSON.parse((bossGun.userData.gun as string) ?? "{}") as { fore?: number[]; butt?: number[]; muzzle?: number[]; sight?: number };
    const wrap = new THREE.Group();
    wrap.add(w);
    wrap.scale.setScalar(1 / this.K);
    const v = (a: number[] | undefined, d: number[]) => new THREE.Vector3(...((a ?? d) as [number, number, number]));
    let barrels: THREE.Object3D | null = null;
    w.traverse((o) => {
      if (o.name === "barrels") barrels = o;
    });
    this.gunPivot.add(wrap);
    this.weapon = wrap;
    this.weaponId = "gatling";
    this.held = { obj: wrap, fore: v(info.fore, [0, 0.9, -0.3]), mag: null, magAt: null, magRest: new THREE.Vector3(), butt: v(info.butt, [0, 0.4, 0.24]), sightY: info.sight ?? 0.5, muzzleZ: info.muzzle?.[2] ?? -1.9, pistol: false, heavy: true, barrels, spin: 0 };
  }

  setWeapon(id: string, rarity: number) {
    if (this.kind === BOSS_KIND) return;
    if (this.weaponId === id + rarity) return;
    if (this.weapon) this.gunPivot.remove(this.weapon);
    this.weapon = null;
    this.held = null;
    this.weaponId = id + rarity;
    if (!id) return;
    const d = def(id);
    const w = weaponModel(d.cls, RARITY[rarity]?.color ?? "#ccc", id);
    w.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    this.gunPivot.add(w);
    this.weapon = w;
    this.held = holdInfo(w, d.cls);
  }

  private reset() {
    for (const n of BONE_NAMES) if (this.bones[n]) this.bones[n].quaternion.copy(this.bind[n]);
    this.bones.hips.position.copy((this.bones.hips.userData.rest ??= this.bones.hips.position.clone()) as THREE.Vector3);
  }

  /** a point given in body space (metres, ape facing -z) as a world position */
  private bodyPt(x: number, y: number, z: number, out = new THREE.Vector3()) {
    return this.body.localToWorld(out.set(x, y, z));
  }

  private hand(side: "L" | "R", target: THREE.Vector3, pole: THREE.Vector3, dir?: THREE.Vector3, n?: THREE.Vector3, curl = 0) {
    const B = this.bones;
    if (dir) {
      // the target is where the palm goes: the wrist sits back along the hand
      const palm = this.J[`hand_${side}`].distanceTo(this.J[`fingers_${side}`]) * 0.75 * this.K;
      target = target.clone().addScaledVector(dir.clone().normalize(), -palm);
    }
    ik2(B[`upperarm_${side}`], B[`forearm_${side}`], B[`hand_${side}`], target, pole);
    if (dir && n) {
      const sg = side === "R" ? 1 : -1;
      this.root.getWorldQuaternion(_q3);
      const rq = _q3.clone();
      orient(B[`hand_${side}`], new THREE.Vector3(sg, 0, 0), new THREE.Vector3(0, -1, 0), this.handBindLocal(side), rq, dir, n);
    }
    if (curl) {
      const h = B[`hand_${side}`], f = B[`fingers_${side}`], f2 = B[`fingers2_${side}`], th = B[`thumb_${side}`];
      const hp = wpos(h, new THREE.Vector3()), fp = wpos(f, new THREE.Vector3());
      const fd = fp.sub(hp).normalize();
      const pn = n ? n.clone() : new THREE.Vector3(0, -1, 0);
      const axis = new THREE.Vector3().crossVectors(fd, pn).normalize();
      if (axis.lengthSq() > 0.5) {
        // two knuckles: the fingers wrap round what they hold instead of folding flat at one hinge
        turn(f, new THREE.Quaternion().setFromAxisAngle(axis, f2 ? curl * 0.52 : curl));
        if (f2) turn(f2, new THREE.Quaternion().setFromAxisAngle(axis, curl * 0.62));
        // the thumb closes from the other side, toward the palm
        if (th) {
          // rigid with the hand: in the bind pose the thumb points forward, the fingers out, the palm down
          const sgn = side === "R" ? -1 : 1;
          turn(th, new THREE.Quaternion().setFromAxisAngle(fd, sgn * Math.min(0.9, curl * 0.55)));
        }
      }
    }
    this.wristTwist(side);
  }

  /** the lower forearm follows half of the wrist's roll, so a turned hand doesn't pinch the wrist */
  private wristTwist(side: "L" | "R") {
    const tw = this.bones[`twist_${side}`], h = this.bones[`hand_${side}`];
    if (!tw || !h) return;
    const bh = this.bind[`hand_${side}`]!, bt = this.bind[`twist_${side}`]!;
    // the hand's rotation away from its bind pose, in the forearm's space
    const d = _q.copy(h.quaternion).multiply(_q2.copy(bh).invert());
    const ax = _a.copy(h.position).normalize();
    // swing-twist: keep the part of d that turns about the forearm axis
    const p = _b.set(d.x, d.y, d.z);
    const k = p.dot(ax);
    _q3.set(ax.x * k, ax.y * k, ax.z * k, d.w);
    if (_q3.lengthSq() < 1e-8) _q3.identity();
    _q3.normalize();
    if (_q3.w < 0) _q3.set(-_q3.x, -_q3.y, -_q3.z, -_q3.w);
    _q2.identity().slerp(_q3, 0.5);
    tw.quaternion.copy(_q2).multiply(bt);
    tw.updateMatrixWorld(true);
  }

  /** bind orientation of a hand relative to the rig root (no root rotation) */
  private handBindLocal(side: "L" | "R") {
    const k = `hb${side}`;
    const u = this.root.userData as Record<string, THREE.Quaternion>;
    if (!u[k]) {
      // bindW was captured with an identity root, scaled body only: it is already root-relative
      u[k] = this.bindW[`hand_${side}` as BoneName].clone();
    }
    return u[k];
  }

  animate(s: AnimState, dt: number) {
    const B = this.bones;
    const sm = this.smooth;
    const k = 1 - Math.exp(-dt * 12);
    this.glider.visible = s.glide;
    this.pod.visible = s.sky;
    if (s.sky) {
      const heat = Math.min(1, Math.max(0, ((s.fall ?? 0) - 90) / 900));
      this.podFire.uniforms.uHeat.value = heat;
      this.pod.rotation.y += dt * 0.6;
      const tr = this.pod.userData.trail as THREE.Object3D | undefined;
      if (tr) tr.scale.set(1 + heat * 2.5, 1 + heat * 16, 1 + heat * 2.5);
      this.body.visible = false;
      return;
    }
    this.body.visible = true;
    // level of detail by distance to the camera; far apes animate less often
    const dist = this.root.position.distanceTo(ApeRig.camPos);
    if (this.lod0 && this.lod1 && !this.arms?.visible) {
      const near = dist < 32;
      this.lod0.visible = near;
      this.lod1.visible = !near;
    }
    if (dist > 140) {
      this.capT -= dt;
      if (this.capT > 0) return;
      this.capT = 0.12;
      dt = Math.max(dt, 0.12);
    }
    sm.dead += ((s.dead ? 1 : 0) - sm.dead) * (1 - Math.exp(-dt * 5));
    sm.crouch += ((s.crouch ? 1 : 0) - sm.crouch) * k;
    sm.sit += ((s.driving ? 1 : 0) - sm.sit) * k;
    sm.swim += ((s.swim ? 1 : 0) - sm.swim) * k;
    sm.air += ((s.air && !s.swim ? 1 : 0) - sm.air) * k;
    sm.aim += (s.aim - sm.aim) * (1 - Math.exp(-dt * 18));
    sm.ads += ((s.ads ? 1 : 0) - sm.ads) * (1 - Math.exp(-dt * 10));
    sm.sprint += ((s.sprint && s.speed > 6 && !s.ads && !(s.reload && s.reload > 0) ? 1 : 0) - sm.sprint) * (1 - Math.exp(-dt * 8));
    // the stride follows a calmer velocity than the raw one, so a jittery or networked actor doesn't stutter-step
    const kv = 1 - Math.exp(-dt * 8);
    sm.vx += ((s.vx ?? 0) / this.K - sm.vx) * kv;
    sm.vz += ((s.vz ?? -s.speed) / this.K - sm.vz) * kv;
    sm.kick = Math.max(0, sm.kick - dt * 9);
    if (s.firing) sm.kick = Math.min(1, sm.kick + dt * 20);

    this.reset();
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    if (sm.dead > 0.01) {
      this.body.rotation.x = -Math.PI / 2 * sm.dead;
      this.body.position.y = 0.22 * sm.dead;
    }
    if (sm.swim > 0.01) {
      this.body.rotation.x = -1.15 * sm.swim;
      this.body.position.y = -0.55 * sm.swim;
    }
    this.root.updateMatrixWorld(true);

    const speed = Math.hypot(sm.vx, sm.vz);
    const walk = Math.min(1, speed / 2.5);
    const stride = Math.min(0.85, 0.18 + speed * 0.1);
    this.phase += dt * (s.swim ? 3 : speed > 0.2 ? (speed / stride) * Math.PI * 0.5 : 0);
    const p = this.phase;
    const J = this.J;
    // ---- hips: drop for crouch / seat, bob with the stride ----
    const hips = B.hips;
    const rest = hips.userData.rest as THREE.Vector3;
    // two smooth rises per stride (no cusp at each footfall), fading out in the air
    const bob = s.swim ? 0 : ((0.5 + 0.5 * Math.cos(p * 2)) * 0.034 - 0.02) * walk * (1 - sm.air);
    const drop = sm.crouch * 0.36 + sm.sit * 0.42 - bob;
    hips.position.copy(rest);
    hips.position.y -= drop / this.S;
    hips.updateMatrixWorld(true);
    // lean into the run, sway the pelvis
    const mx = sm.vx / Math.max(0.01, speed), mz = sm.vz / Math.max(0.01, speed);
    const lean = (-mz * 0.12 * walk + sm.sprint * 0.12) * (1 - sm.sit);
    turn(B.spine, new THREE.Quaternion().setFromAxisAngle(this.worldAxis(1, 0, 0), -lean * 0.6 - sm.crouch * 0.25));
    turn(hips, new THREE.Quaternion().setFromAxisAngle(this.worldAxis(0, 1, 0), Math.sin(p) * 0.08 * walk));
    // the shoulders counter the pelvis, as a walking body does
    turn(B.chest, new THREE.Quaternion().setFromAxisAngle(this.worldAxis(0, 1, 0), -Math.sin(p) * 0.11 * walk * (1 - sm.sit)));
    // ---- legs ----
    if (sm.dead < 0.5) {
      for (const side of ["L", "R"] as const) {
        const sg = side === "R" ? 1 : -1;
        const ph = p + (side === "R" ? Math.PI : 0);
        const hx = J[`thigh_${side}`].x, hz = J[`thigh_${side}`].z;
        let fx = hx * 1.05, fy = J[`foot_${side}`].y, fz = J[`foot_${side}`].z;
        if (sm.sit > 0.5) {
          fy = 0.4; fz = J[`foot_${side}`].z - 0.55;
        } else if (s.swim) {
          fy = rest.y * this.S - 0.6 + Math.sin(p * 2 + (sg > 0 ? 0 : Math.PI)) * 0.15; fz = hz + 0.25;
        } else {
          const sw = Math.sin(ph), cw = Math.cos(ph);
          // swing phase: the foot lifts on a smooth arc (no kink as it leaves or meets the ground)
          const lift = cw > 0 ? cw * cw * (3 - 2 * cw) : 0;
          const wx = fx + mx * stride * 0.5 * sw * walk, wz = fz + mz * stride * 0.5 * sw * walk;
          const wy = fy + lift * (0.1 + speed * 0.012) * walk;
          // jumps and falls blend in and out of the stride instead of snapping
          const ay = 0.28 + (sg > 0 ? 0.1 : 0), az = J[`foot_${side}`].z - 0.12;
          const ka = sm.air * sm.air * (3 - 2 * sm.air);
          fx = wx; fy = wy + (ay - wy) * ka; fz = wz + (az - wz) * ka;
        }
        const t = this.bodyPt(fx, fy, fz);
        const pole = this.bodyPt(hx * 1.2, J[`shin_${side}`].y, -0.8);
        ik2(B[`thigh_${side}`], B[`shin_${side}`], B[`foot_${side}`], t, pole);
        // keep the sole flat
        const fq = this.bindW[`foot_${side}`];
        this.root.getWorldQuaternion(_q3);
        const want = _q3.clone().multiply(fq);
        B[`foot_${side}`].parent!.getWorldQuaternion(_q).invert();
        B[`foot_${side}`].quaternion.copy(_q.multiply(want));
        B[`foot_${side}`].updateMatrixWorld(true);
      }
    }
    // ---- upper body and arms ----
    const h = this.held;
    const armed = !!h && !s.driving && !s.glide && !s.swim && sm.dead < 0.5;
    if (this.weapon) this.weapon.visible = armed;
    const aimA = sm.aim * (1 - sm.sprint);
    turn(B.chest, new THREE.Quaternion().setFromAxisAngle(this.worldAxis(1, 0, 0), aimA * 0.35));
    turn(B.neck, new THREE.Quaternion().setFromAxisAngle(this.worldAxis(1, 0, 0), sm.aim * 0.3));
    turn(B.head, new THREE.Quaternion().setFromAxisAngle(this.worldAxis(1, 0, 0), sm.aim * 0.25));
    if (armed && h) {
      this.poseWeapon(h, s, aimA, dt);
    } else {
      this.gunPivot.visible = false;
      for (const side of ["L", "R"] as const) {
        const sg = side === "R" ? 1 : -1;
        const swing = Math.sin(p + (side === "R" ? 0 : Math.PI)) * 0.28 * walk;
        let t: THREE.Vector3, pole: THREE.Vector3;
        if (s.glide) {
          t = this.bodyPt(sg * 0.32, J.head.y + 0.35, J.head.z - 0.05);
          pole = this.bodyPt(sg * 0.9, J.head.y, 0.2);
        } else if (s.swim) {
          const st = Math.sin(p + (sg > 0 ? 0 : Math.PI));
          t = this.bodyPt(sg * 0.35, J[`upperarm_${side}`].y - 0.25 + st * 0.2, J[`upperarm_${side}`].z - 0.35 * st);
          pole = this.bodyPt(sg * 0.8, J[`upperarm_${side}`].y, 0.3);
        } else if (s.driving) {
          t = this.bodyPt(sg * 0.2, J[`upperarm_${side}`].y - 0.3 - drop, -0.42);
          pole = this.bodyPt(sg * 0.7, 0.6, 0.2);
        } else {
          t = this.bodyPt(sg * (J[`upperarm_${side}`].x * 1.15 + 0.06), J[`hand_${side}`].y - 0.62 - drop + Math.abs(swing) * 0.05, J[`upperarm_${side}`].z - swing);
          pole = this.bodyPt(sg * 0.6, J[`forearm_${side}`].y - 0.2, 0.5);
        }
        this.hand(side, t, pole, undefined, undefined, s.glide ? 1.4 : 0.5);
      }
    }
    this.capT = -1;
  }

  private worldAxis(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyQuaternion(this.body.getWorldQuaternion(_q2)).normalize();
  }

  /** weapon held at the shoulder (rifles) or out in front (pistols), aimed by pitch; hands IK onto it */
  private poseWeapon(h: Held, s: AnimState, aimA: number, dt: number) {
    const sm = this.smooth;
    const J = this.J;
    const piv = this.gunPivot;
    piv.visible = true;
    const sh = J.upperarm_R;
    // pivot between the shoulders, at shoulder height
    // the weapon rides the stride a little, like the shoulders carrying it
    const spd = Math.min(1, Math.hypot(sm.vx, sm.vz) / 2.5) * (1 - sm.ads * 0.7);
    piv.position.set(0.02 + Math.sin(this.phase) * 0.006 * spd, sh.y - sm.crouch * 0.36 - sm.sit * 0.42 + Math.cos(this.phase * 2) * 0.008 * spd, sh.z);
    if (h.heavy) {
      // hip-fired gatling: right hand on the pistol grip in front of the hip, left hand over the carry handle
      const S = this.S;
      const w = h.obj;
      w.position.set(0.11 + sm.kick * 0.004, -0.43 * (J.upperarm_R.y / 1.48) + Math.sin(this.phase * 2) * 0.006 * spd, -0.3 + sm.kick * 0.02);
      w.rotation.set(sm.kick * 0.02, 0, 0);
      piv.rotation.set(THREE.MathUtils.clamp(aimA, -0.5, 0.5) * 0.8, 0, 0, "YXZ");
      piv.updateMatrixWorld(true);
      if (h.barrels) {
        h.spin = Math.min(1, Math.max(0, (h.spin ?? 0) + (s.firing ? dt * 3 : -dt * 0.7)));
        h.barrels.rotation.z += dt * 38 * (h.spin ?? 0);
      }
      const gq = w.getWorldQuaternion(new THREE.Quaternion());
      const X = new THREE.Vector3(1, 0, 0).applyQuaternion(gq), Y = new THREE.Vector3(0, 1, 0).applyQuaternion(gq), Z = new THREE.Vector3(0, 0, 1).applyQuaternion(gq);
      const grip = w.localToWorld(new THREE.Vector3(0, 0, 0));
      this.hand("R", grip, this.bodyPt(0.9, J.forearm_R.y - 0.5, 0.5), new THREE.Vector3().addScaledVector(Y, -0.5).addScaledVector(Z, -0.85), X.clone().negate(), 1.3);
      const top = w.localToWorld(new THREE.Vector3(0, h.fore!.y + 0.06, h.fore!.z));
      this.hand("L", top, this.bodyPt(-0.9, J.forearm_L.y + 0.1, 0.3), new THREE.Vector3().addScaledVector(X, 0.85).addScaledVector(Z, -0.3).addScaledVector(Y, -0.2), Y.clone().negate(), 1.3);
      void S;
      return;
    }
    const r = s.reload ?? 0;
    const rp = reloadPose(r);
    const w = h.obj;
    // where the gun sits relative to the pivot (gun frame: grip at origin)
    const ads = sm.ads;
    let gx: number, gy: number, gz: number;
    if (h.pistol) {
      gx = THREE.MathUtils.lerp(0.14, 0.03, ads); gy = THREE.MathUtils.lerp(-0.12, 0.03, ads); gz = -0.48;
    } else {
      // butt in the shoulder pocket: grip = pocket - butt
      const pocket = new THREE.Vector3(THREE.MathUtils.lerp(0.15, 0.06, ads), THREE.MathUtils.lerp(-0.05, 0.08, ads) + 0.02, -0.02);
      gx = pocket.x - h.butt.x; gy = pocket.y - h.butt.y; gz = pocket.z - h.butt.z;
    }
    w.position.set(gx, gy, gz + sm.kick * 0.04);
    w.rotation.set(sm.kick * 0.05 - rp.tilt * 0.25, rp.tilt * 0.15, rp.tilt * 0.45);
    // sprint: muzzle down and across the chest
    piv.rotation.set(aimA - sm.sprint * 0.75, sm.sprint * 0.5, 0, "YXZ");
    piv.updateMatrixWorld(true);
    // magazine: out, dropped, fresh one from the belt
    let magW: THREE.Vector3 | null = null;
    if (h.mag) {
      h.mag.visible = rp.magShow > 0;
      const off = new THREE.Vector3(0, -0.22 * Math.min(1, rp.magOut), 0.04 * Math.min(1, rp.magOut));
      h.mag.position.copy(h.magRest).add(off);
      h.mag.updateMatrixWorld(true);
      // where the magazine itself is (its node sits at the grip origin): that is what the hand goes for
      magW = h.magAt ? w.localToWorld(h.magAt.clone().add(off)) : h.mag.getWorldPosition(new THREE.Vector3());
    }
    const gq = w.getWorldQuaternion(new THREE.Quaternion());
    const X = new THREE.Vector3(1, 0, 0).applyQuaternion(gq), Y = new THREE.Vector3(0, 1, 0).applyQuaternion(gq), Z = new THREE.Vector3(0, 0, 1).applyQuaternion(gq);
    const grip = w.localToWorld(new THREE.Vector3(0, -0.035, 0.01));
    // right hand on the grip, elbow down and out
    const poleR = this.bodyPt(0.75, J.forearm_R.y - 0.55, 0.35);
    const dirR = new THREE.Vector3().addScaledVector(Y, -0.45).addScaledVector(Z, -0.85).addScaledVector(X, 0.05);
    this.hand("R", grip, poleR, dirR, X.clone().negate(), 1.45);
    // support hand: fore-end, or the magazine / belt during a reload
    const poleL = this.bodyPt(-0.7, J.forearm_L.y - 0.5, 0.25);
    let tL: THREE.Vector3 | null = h.fore ? w.localToWorld(new THREE.Vector3(0, h.fore.y - 0.03, h.fore.z)) : null;
    if (h.pistol) tL = w.localToWorld(new THREE.Vector3(-0.035, -0.05, 0.02));
    if (r > 0) {
      const belt = this.bodyPt(-0.2, J.hips.y - 0.05 - sm.crouch * 0.36, -0.1);
      const at = magW ?? w.localToWorld(new THREE.Vector3(0, -0.1, -0.12));
      if (rp.hand < 1) tL = (tL ?? at).clone().lerp(at, rp.hand);
      else if (rp.hand < 2) tL = at;
      else if (rp.hand < 3) tL = at.clone().lerp(belt, Math.sin((rp.hand - 2) * Math.PI * 0.5));
      else if (rp.hand < 4) tL = at;
      else tL = at.clone().lerp(tL ?? at, rp.hand - 4);
    }
    if (tL && h.fore && r <= 0 && !h.pistol) {
      // short arms on a long gun: hold it as far forward as the arm comfortably reaches, not out of reach
      const shL = wpos(this.bones.upperarm_L, new THREE.Vector3());
      const reach = ((J.forearm_L.distanceTo(J.upperarm_L) + J.hand_L.distanceTo(J.forearm_L)) * 0.95 + J.hand_L.distanceTo(J.fingers_L) * 0.6) * this.K;
      let fz = h.fore.z;
      for (let i = 0; i < 12 && tL.distanceTo(shL) > reach && fz < -0.1; i++) {
        fz += 0.03;
        tL = w.localToWorld(new THREE.Vector3(0, h.fore.y - 0.03, fz));
      }
    }
    if (tL) {
      const dirL = new THREE.Vector3().addScaledVector(X, 0.6).addScaledVector(Y, 0.25).addScaledVector(Z, -0.7);
      this.hand("L", tL, poleL, dirL, Y.clone().add(X.clone().multiplyScalar(-0.3)), 1.2);
    } else {
      this.hand("L", this.bodyPt(-0.3, J.hips.y - 0.15, -0.05), poleL, undefined, undefined, 0.5);
    }
    void dt;
  }

  /** first person: only the arms, both hands on the weapon (which the view model positions) */
  fpHold(h: Held, r: number) {
    this.reset();
    this.root.updateMatrixWorld(true);
    const J = this.J;
    const rp = reloadPose(r);
    const w = h.obj;
    w.updateMatrixWorld(true);
    let magW: THREE.Vector3 | null = null;
    if (h.mag) {
      h.mag.visible = rp.magShow > 0;
      h.mag.position.copy(h.magRest).add(new THREE.Vector3(0, -0.2 * Math.min(1, rp.magOut), 0.03 * Math.min(1, rp.magOut)));
      h.mag.updateMatrixWorld(true);
      magW = h.mag.getWorldPosition(new THREE.Vector3());
    }
    const gq = w.getWorldQuaternion(new THREE.Quaternion());
    const X = new THREE.Vector3(1, 0, 0).applyQuaternion(gq), Y = new THREE.Vector3(0, 1, 0).applyQuaternion(gq), Z = new THREE.Vector3(0, 0, 1).applyQuaternion(gq);
    const grip = w.localToWorld(new THREE.Vector3(0, -0.035, 0.01));
    const dirR = new THREE.Vector3().addScaledVector(Y, -0.45).addScaledVector(Z, -0.85).addScaledVector(X, 0.05);
    this.hand("R", grip, this.bodyPt(0.7, J.forearm_R.y - 0.7, 0.3), dirR, X.clone().negate(), 1.45);
    let tL: THREE.Vector3 | null = h.fore ? w.localToWorld(new THREE.Vector3(0, h.fore.y - 0.03, h.fore.z)) : null;
    if (h.pistol) tL = w.localToWorld(new THREE.Vector3(-0.035, -0.05, 0.02));
    if (r > 0) {
      const belt = this.bodyPt(-0.28, J.upperarm_L.y - 0.55, -0.32);
      const at = magW ?? w.localToWorld(new THREE.Vector3(0, -0.1, -0.12));
      if (rp.hand < 1) tL = (tL ?? at).clone().lerp(at, rp.hand);
      else if (rp.hand < 2) tL = at;
      else if (rp.hand < 3) tL = at.clone().lerp(belt, Math.sin((rp.hand - 2) * Math.PI * 0.5));
      else if (rp.hand < 4) tL = at;
      else tL = at.clone().lerp(tL ?? at, rp.hand - 4);
    }
    if (tL && h.fore && r <= 0 && !h.pistol) {
      // short arms on a long gun: hold it as far forward as the arm comfortably reaches, not out of reach
      const shL = wpos(this.bones.upperarm_L, new THREE.Vector3());
      const reach = (J.forearm_L.distanceTo(J.upperarm_L) + J.hand_L.distanceTo(J.forearm_L)) * 0.95 + J.hand_L.distanceTo(J.fingers_L) * 0.6;
      let fz = h.fore.z;
      for (let i = 0; i < 12 && tL.distanceTo(shL) > reach && fz < -0.1; i++) {
        fz += 0.03;
        tL = w.localToWorld(new THREE.Vector3(0, h.fore.y - 0.03, fz));
      }
    }
    if (tL) {
      const dirL = new THREE.Vector3().addScaledVector(X, 0.6).addScaledVector(Y, 0.25).addScaledVector(Z, -0.7);
      this.hand("L", tL, this.bodyPt(-0.7, J.forearm_L.y - 0.7, 0.25), dirL, Y.clone().add(X.clone().multiplyScalar(-0.3)), 1.2);
    } else {
      this.hand("L", this.bodyPt(-0.3, J.upperarm_L.y - 1.2, 0.1), this.bodyPt(-0.7, 0.5, 0.2), undefined, undefined, 0.5);
    }
  }

  /** shoulder height and depth of this ape (body space), for placing the first-person arms */
  get shoulder() {
    return this.J.upperarm_R;
  }

  /** muzzle position (world) of the held weapon, for muzzle flashes */
  muzzleWorld(out = new THREE.Vector3()) {
    if (!this.held || !this.weapon?.visible) return null;
    return this.held.obj.localToWorld(out.set(0, this.held.heavy ? this.held.butt.y : 0.06, this.held.muzzleZ));
  }

  /** capsules on the posed skeleton, in the space of root's parent */
  private buildCaps() {
    const B = this.bones;
    const inv = new THREE.Matrix4().copy(this.root.parent ? this.root.parent.matrixWorld : new THREE.Matrix4()).invert();
    const P = (o: THREE.Object3D) => wpos(o, new THREE.Vector3()).applyMatrix4(inv);
    const S = this.S * this.K;
    const K = this.K;
    const r = (n: string, d: number) => (this.R[n] ?? d) * S;
    const caps: Cap[] = [];
    const head = P(B.head), neck = P(B.neck), hips = P(B.hips), chest = P(B.chest);
    const top = head.clone().add(head.clone().sub(neck).normalize().multiplyScalar(0.2 * K));
    caps.push({ a: head.clone().lerp(top, 0.15), b: head.clone().lerp(top, 0.6), r: Math.max(0.13, r("head", 0.15) * 0.9), part: "head" });
    caps.push({ a: hips.clone(), b: chest.clone().lerp(neck, 0.5), r: Math.max(0.17, Math.min(0.26, (this.J.upperarm_R.x - 0.03))) * K, part: "torso" });
    for (const s of ["L", "R"]) {
      const ua = P(B[`upperarm_${s}` as BoneName]), fa = P(B[`forearm_${s}` as BoneName]), ha = P(B[`hand_${s}` as BoneName]), fi = P(B[`fingers_${s}` as BoneName]);
      caps.push({ a: ua, b: fa, r: r(`upperarm_${s}`, 0.1), part: "arm" });
      caps.push({ a: fa.clone(), b: fi, r: Math.max(r(`forearm_${s}`, 0.07), 0.07), part: "arm" });
      void ha;
      const th = P(B[`thigh_${s}` as BoneName]), sh = P(B[`shin_${s}` as BoneName]), ft = P(B[`foot_${s}` as BoneName]);
      caps.push({ a: th, b: sh, r: r(`thigh_${s}`, 0.11), part: "leg" });
      caps.push({ a: sh.clone(), b: ft, r: r(`shin_${s}`, 0.09), part: "leg" });
    }
    this.caps = caps;
    this.capT = 1;
  }

  /** ray (in root's parent space) against the body; null if it misses */
  rayHit(o: THREE.Vector3, d: THREE.Vector3, max: number): ApeHit | null {
    if (!this.body.visible) return null;
    if (this.capT < 0 || !this.caps.length) {
      this.root.updateMatrixWorld(true);
      this.buildCaps();
    }
    let best: ApeHit | null = null;
    for (const c of this.caps) {
      const t = rayCapsule(o, d, c.a, c.b, c.r);
      if (t !== null && t > 0 && t < max && (!best || t < best.t)) best = { t, head: c.part === "head", part: c.part, mult: PART_MULT[c.part] };
    }
    return best;
  }
}

/** distance along a ray to a capsule, or null */
export function rayCapsule(o: THREE.Vector3, d: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number): number | null {
  // closest approach between the ray and the segment, then a sphere test there (conservative and cheap)
  const ab = _a.subVectors(b, a);
  const ao = _b.subVectors(o, a);
  const abab = ab.dot(ab), abd = ab.dot(d), abao = ab.dot(ao), dao = d.dot(ao);
  const den = abab - abd * abd;
  let s = den > 1e-9 ? (abao - abd * dao) / den : 0;
  s = Math.max(0, Math.min(1, s));
  const cx = a.x + ab.x * s, cy = a.y + ab.y * s, cz = a.z + ab.z * s;
  // ray vs sphere at that point
  const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
  const bq = ox * d.x + oy * d.y + oz * d.z;
  const cq = ox * ox + oy * oy + oz * oz - r * r;
  const disc = bq * bq - cq;
  if (disc < 0) return null;
  const t = -bq - Math.sqrt(disc);
  return t > 0 ? t : cq < 0 ? 0.001 : null;
}

export function isApe(r: unknown): r is ApeRig {
  return !!(r as ApeRig)?.isApe;
}
