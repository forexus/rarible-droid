// First-person view model: the held weapon and the player's own ape arms, parented to the camera.
// The arms are baked in Blender (tools/royale/blender_fparms.py) from the full-resolution ape scan,
// posed onto a rifle: the right arm lives in the weapon's grip frame and moves with it, the left arm
// sits on the weapon's fore-end and is animated on its own for reloads. Drawn into the front slice of
// the depth range, so nothing in the world pokes through them.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { asset, loadModel, packed } from "../assets";
import { weaponModel } from "./models";
import { APES } from "./apes";
import { def, RARITY } from "./weapons";

export type ViewState = {
  show: boolean;
  ads: boolean;
  /** horizontal speed, m/s */
  speed: number;
  sprint: boolean;
  onGround: boolean;
  /** 0 = not reloading, else progress 0..1 */
  reload: number;
  /** look deltas this frame (radians) for weapon sway */
  dYaw: number;
  dPitch: number;
  scoped: boolean;
};

/** grip position in camera space: must match the "grip" the arms were baked with */
const HIP = new THREE.Vector3(0.2, -0.22, -0.38);
const HIP_YAW = 0.06;

type Arms = { R: THREE.Object3D; L: THREE.Object3D };
const ARMS = new Map<number, Promise<Arms | null>>();

function loadArms(k: number): Promise<Arms | null> {
  let p = ARMS.get(k);
  if (p) return p;
  p = (async () => {
    const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
    if (packed) draco.setDecoderConfig({ type: "js" });
    const loader = new GLTFLoader().setDRACOLoader(draco);
    const a = APES[k] ?? APES[0];
    try {
      const g = await loadModel(loader, asset(packed ? `${a.dir}/${a.id}_fp.glb.json` : `${a.dir}/${a.id}_fp.glb`));
      const R = g.scene.getObjectByName("armR");
      const L = g.scene.getObjectByName("armL");
      if (!R || !L) return null;
      for (const o of [R, L]) {
        o.traverse((m) => {
          const mm = m as THREE.Mesh;
          if (!mm.isMesh) return;
          const mat = mm.material as THREE.MeshStandardMaterial;
          mat.roughness = 0.85;
          mat.metalness = 0;
        });
      }
      return { R, L };
    } catch (e) {
      console.warn("first-person arms failed", a.id, e);
      return null;
    } finally {
      draco.dispose();
    }
  })();
  ARMS.set(k, p);
  return p;
}

const front = (o: THREE.Object3D) =>
  o.traverse((m) => {
    const mm = m as THREE.Mesh;
    if (!mm.isMesh) return;
    mm.castShadow = false;
    mm.receiveShadow = false;
    mm.frustumCulled = false;
    mm.renderOrder = 999;
    mm.onBeforeRender = (r) => r.getContext().depthRange(0, 0.04);
    mm.onAfterRender = (r) => r.getContext().depthRange(0, 1);
  });

const smooth = (t: number) => t * t * (3 - 2 * t);
const _v = new THREE.Vector3();

export class ViewModel {
  readonly group = new THREE.Group();
  private holder = new THREE.Group();
  private gun: THREE.Object3D | null = null;
  private armR: THREE.Object3D | null = null;
  private armL: THREE.Object3D | null = null;
  private key = "";
  private cls = "";
  private sightY = 0.13;
  private fore = new THREE.Vector3(0, 0.06, -0.21);
  private mag: THREE.Object3D | null = null;
  private magAt: THREE.Vector3 | null = null;
  private magRest = new THREE.Vector3();
  private magScale = 1;
  private kick = 0;
  private kickRot = 0;
  private bob = 0;
  private raise = 1;
  private adsK = 0;
  private sway = new THREE.Vector2();
  /** muzzle position in camera space (for flashes) */
  readonly muzzle = new THREE.Vector3(0.2, -0.12, -1);

  constructor(cam: THREE.Camera, ape = 0) {
    this.group.add(this.holder);
    this.group.visible = false;
    cam.add(this.group);
    void loadArms(ape).then((a) => {
      if (!a) return;
      this.armR = a.R.clone();
      this.armL = a.L.clone();
      front(this.armR);
      front(this.armL);
      this.holder.add(this.armR, this.armL);
      this.place();
    });
  }

  /** the weapon in hand changed (id "" = unarmed) */
  set(id: string, rarity: number) {
    const k = id + rarity;
    if (k === this.key) return;
    this.key = k;
    if (this.gun) this.holder.remove(this.gun);
    this.gun = null;
    this.mag = null;
    this.raise = 1;
    if (!id) return;
    const cls = def(id).cls;
    this.cls = cls;
    const w = weaponModel(cls, RARITY[rarity]?.color ?? "#ccc", id);
    this.holder.add(w);
    front(w);
    this.gun = w;
    const u = w.userData;
    this.sightY = (u.sightY as number) ?? 0.13;
    this.fore.set(0, (u.foreY as number) ?? 0.03, (u.twoHand as number) || -0.26);
    if (cls === "pistol") this.fore.set(0.0, -0.045, -0.035);
    this.mag = (u.mag as THREE.Object3D | null) ?? null;
    this.magAt = (u.magAt as THREE.Vector3 | null) ?? null;
    if (this.mag) {
      this.magRest.copy(this.mag.position);
      this.magScale = this.mag.parent?.scale.x ?? 1;
    }
    this.muzzle.set(HIP.x, HIP.y + 0.07, HIP.z + ((u.muzzleZ as number) ?? -0.4));
    this.place();
  }

  private place() {
    if (this.armL) this.armL.position.copy(this.fore);
    if (this.armR) this.armR.visible = !!this.gun;
    if (this.armL) this.armL.visible = !!this.gun;
  }

  /** a shot was fired: recoil 0.3 (smg) .. 4 (sniper) */
  fire(recoil: number) {
    this.kick = Math.min(0.16, this.kick + 0.02 + recoil * 0.022);
    this.kickRot = Math.min(0.35, this.kickRot + 0.02 + recoil * 0.035);
  }

  update(dt: number, s: ViewState) {
    const vis = s.show && !!this.gun && !s.scoped;
    this.group.visible = vis;
    if (!this.gun || !vis) return;
    const e = (r: number) => 1 - Math.exp(-dt * r);
    this.adsK += ((s.ads ? 1 : 0) - this.adsK) * e(11);
    this.kick += (0 - this.kick) * e(13);
    this.kickRot += (0 - this.kickRot) * e(11);
    this.raise += (0 - this.raise) * e(7);
    this.sway.x += (THREE.MathUtils.clamp(-s.dYaw * 0.9, -0.05, 0.05) - this.sway.x) * e(14);
    this.sway.y += (THREE.MathUtils.clamp(s.dPitch * 0.9, -0.05, 0.05) - this.sway.y) * e(14);
    const moving = s.onGround ? Math.min(1, s.speed / 6) : 0;
    this.bob += dt * (s.sprint ? 13 : 9) * (0.25 + moving);
    const bobA = (s.ads ? 0.0015 : 0.009) * moving * (s.sprint ? 1.7 : 1);
    const a = this.adsK;
    const h = this.holder;
    const r = s.reload;
    // reload: the weapon rolls toward the left hand, which drops the magazine, fetches a fresh one and seats it
    const tilt = r <= 0 ? 0 : Math.sin(Math.min(1, r * 1.1) * Math.PI);
    const sprintK = s.sprint && !s.ads ? moving : 0;
    h.position.set(
      THREE.MathUtils.lerp(HIP.x, 0, a) + Math.cos(this.bob) * bobA + this.sway.x * (1 - a * 0.7) - sprintK * 0.03 - tilt * 0.02,
      THREE.MathUtils.lerp(HIP.y, -this.sightY - 0.018, a) + Math.abs(Math.sin(this.bob)) * bobA + this.sway.y * (1 - a * 0.7) - this.raise * 0.3 - tilt * 0.03 - sprintK * 0.03,
      THREE.MathUtils.lerp(HIP.z, -0.3, a) + this.kick + tilt * 0.04,
    );
    h.rotation.set(
      this.kickRot * (1 - a * 0.55) + tilt * 0.12 - this.raise * 0.8 - sprintK * 0.25 + this.sway.y * 0.6,
      (1 - a) * HIP_YAW + sprintK * 0.45 + this.sway.x * 0.8 + tilt * 0.2,
      tilt * 0.45 + this.sway.x * 0.9,
    );
    this.reloadHands(r);
    this.group.updateMatrixWorld(true);
  }

  /** the left arm and the magazine during a reload (holder space) */
  private reloadHands(r: number) {
    const L = this.armL;
    const m = this.mag;
    const fore = this.fore;
    const magAt = this.magAt ? _v.copy(this.magAt) : m ? _v.copy(this.magRest).multiplyScalar(this.magScale) : _v.set(0, -0.06, -0.12);
    const down = new THREE.Vector3(magAt.x - 0.04, magAt.y - 0.32, magAt.z + 0.12);
    const pos = new THREE.Vector3().copy(fore);
    let rx = 0, rz = 0;
    let magOff = 0, magShow = true;
    if (r > 0 && this.cls !== "pistol") {
      const handAtMag = new THREE.Vector3(magAt.x, magAt.y - 0.05, magAt.z + 0.03);
      if (r < 0.16) pos.lerpVectors(fore, handAtMag, smooth(r / 0.16));
      else if (r < 0.34) { const t = smooth((r - 0.16) / 0.18); pos.lerpVectors(handAtMag, down, t); magOff = t; }
      else if (r < 0.5) { pos.copy(down); magShow = false; }
      else if (r < 0.7) { const t = smooth((r - 0.5) / 0.2); pos.lerpVectors(down, handAtMag, t); magOff = 1 - t; }
      else if (r < 0.8) { pos.copy(handAtMag); pos.y += Math.sin(((r - 0.7) / 0.1) * Math.PI) * 0.015; }
      else pos.lerpVectors(handAtMag, fore, smooth((r - 0.8) / 0.2));
      const k = r < 0.8 ? Math.min(1, r / 0.16) : 1 - (r - 0.8) / 0.2;
      rx = -0.5 * k;
      rz = 0.35 * k;
    } else if (r > 0) {
      // pistols: the support hand slaps the magazine in from below
      pos.y -= Math.sin(r * Math.PI) * 0.12;
      magOff = r < 0.5 ? smooth(r * 2) : 1 - smooth((r - 0.5) * 2);
    }
    if (L) {
      L.position.copy(pos);
      L.rotation.set(rx, 0, rz);
    }
    if (m) {
      m.visible = magShow;
      m.position.copy(this.magRest);
      if (magOff > 0) {
        // the magazine travels down and out with the hand
        m.position.y -= (magOff * 0.3) / this.magScale;
        m.position.z += (magOff * 0.1) / this.magScale;
      }
    }
  }
}
