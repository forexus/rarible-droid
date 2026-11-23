// First-person view model: the held weapon and the player's own ape arms, parented to the camera.
// The arms are the ape's real skinned arms (the "arms" mesh of the character), posed by IK onto the
// weapon's grip and fore-end every frame, with the same reload choreography as in third person.
// Drawn into the front slice of the depth range, so nothing in the world pokes through them.
import * as THREE from "three";
import { weaponModel } from "./models";
import { ApeRig, apesReady, holdInfo, reloadPose, type Held } from "./apes";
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

const HIP = new THREE.Vector3(0.2, -0.2, -0.46);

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

export class ViewModel {
  readonly group = new THREE.Group();
  private holder = new THREE.Group();
  private gun: THREE.Object3D | null = null;
  private held: Held | null = null;
  private arms: ApeRig | null = null;
  private key = "";
  private sightY = 0.13;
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
    if (apesReady()) {
      this.arms = new ApeRig(ape, { armsOnly: true });
      const sh = this.arms.shoulder;
      // shoulders just behind and below the eye
      this.arms.root.position.set(0, -sh.y - 0.3, -sh.z + 0.12);
      this.arms.pod.visible = this.arms.glider.visible = false;
      front(this.arms.root);
      this.group.add(this.arms.root);
    }
  }

  /** the weapon in hand changed (id "" = unarmed) */
  set(id: string, rarity: number) {
    const k = id + rarity;
    if (k === this.key) return;
    this.key = k;
    if (this.gun) this.holder.remove(this.gun);
    this.gun = null;
    this.held = null;
    this.raise = 1;
    if (!id) return;
    const cls = def(id).cls;
    const w = weaponModel(cls, RARITY[rarity]?.color ?? "#ccc", id);
    this.holder.add(w);
    front(w);
    this.gun = w;
    this.held = holdInfo(w, cls);
    this.sightY = (w.userData.sightY as number) ?? 0.13;
    this.muzzle.set(HIP.x, HIP.y + 0.07, HIP.z + ((w.userData.muzzleZ as number) ?? -0.4));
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
    const bobA = (s.ads ? 0.0015 : 0.011) * moving * (s.sprint ? 1.7 : 1);
    const a = this.adsK;
    const h = this.holder;
    const rp = reloadPose(s.reload);
    const sprintK = s.sprint && !s.ads ? moving : 0;
    // hip -> aimed down the sights (sight line on the screen centre)
    h.position.set(
      THREE.MathUtils.lerp(HIP.x, 0, a) + Math.cos(this.bob) * bobA + this.sway.x * (1 - a * 0.7) - sprintK * 0.04,
      THREE.MathUtils.lerp(HIP.y, -this.sightY - 0.018, a) + Math.abs(Math.sin(this.bob)) * bobA + this.sway.y * (1 - a * 0.7) - this.raise * 0.35 - rp.tilt * 0.05 - sprintK * 0.04,
      THREE.MathUtils.lerp(HIP.z, -0.3, a) + this.kick,
    );
    // reload: roll the weapon over to show the magazine well; sprint: carry it low across the chest
    h.rotation.set(
      this.kickRot * (1 - a * 0.55) - rp.tilt * 0.2 - this.raise * 0.9 - sprintK * 0.3 + this.sway.y * 0.6,
      (1 - a) * 0.035 + sprintK * 0.6 + this.sway.x * 0.8,
      rp.tilt * 0.55 + this.sway.x * 0.9,
    );
    this.group.updateMatrixWorld(true);
    if (this.arms && this.held) this.arms.fpHold(this.held, s.reload);
  }
}
