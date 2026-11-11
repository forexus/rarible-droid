// First-person view model: the held weapon and the droid's arms, parented to the camera.
// Drawn into the front slice of the depth range, so it never pokes through walls.
import * as THREE from "three";
import { toon, weaponModel } from "./models";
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

const HIP = new THREE.Vector3(0.21, -0.21, -0.5);

export class ViewModel {
  readonly group = new THREE.Group();
  private holder = new THREE.Group();
  private gun: THREE.Object3D | null = null;
  private key = "";
  private sightY = 0.13;
  private kick = 0;
  private kickRot = 0;
  private bob = 0;
  private raise = 1;
  private adsK = 0;
  private sway = new THREE.Vector2();
  private armMat: THREE.Material;
  /** muzzle position in camera space (for flashes) */
  readonly muzzle = new THREE.Vector3(0.2, -0.12, -1);

  constructor(cam: THREE.Camera, color = "#fbf000") {
    this.armMat = toon(color);
    this.group.add(this.holder);
    this.group.visible = false;
    cam.add(this.group);
  }

  /** the weapon in hand changed (id "" = unarmed) */
  set(id: string, rarity: number) {
    const k = id + rarity;
    if (k === this.key) return;
    this.key = k;
    if (this.gun) this.holder.remove(this.gun);
    this.gun = null;
    this.raise = 1;
    if (!id) return;
    const g = new THREE.Group();
    const w = weaponModel(def(id).cls, RARITY[rarity]?.color ?? "#ccc", id);
    g.add(w);
    this.sightY = (w.userData.sightY as number) ?? 0.13;
    const two = (w.userData.twoHand as number) ?? 0;
    // arms: the right forearm runs back from the grip, the left one reaches for the fore-end
    const fore = (x: number, y: number, z: number, len: number, rx: number, ry: number, rz: number) => {
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, len), this.armMat);
      a.geometry.translate(0, 0, len / 2);
      a.position.set(x, y, z);
      a.rotation.set(rx, ry, rz);
      g.add(a);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.09), toon("#2a2d33"));
      hand.position.set(x, y + 0.01, z - 0.02);
      g.add(hand);
    };
    fore(0.0, -0.07, 0.03, 0.5, 0.5, 0.3, 0);
    if (two) fore(0.0, -0.01, two, 0.6, 0.42, -0.3, 0);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      m.renderOrder = 999;
      m.onBeforeRender = (r) => r.getContext().depthRange(0, 0.04);
      m.onAfterRender = (r) => r.getContext().depthRange(0, 1);
    });
    this.gun = g;
    this.holder.add(g);
    this.muzzle.set(HIP.x, HIP.y + 0.07, HIP.z + ((w.userData.muzzleZ as number) ?? -0.4));
  }

  /** a shot was fired: recoil 0.3 (smg) .. 4 (sniper) */
  fire(recoil: number) {
    this.kick = Math.min(0.16, this.kick + 0.02 + recoil * 0.022);
    this.kickRot = Math.min(0.35, this.kickRot + 0.02 + recoil * 0.035);
  }

  update(dt: number, s: ViewState) {
    this.group.visible = s.show && !!this.gun && !s.scoped;
    if (!this.gun) return;
    const k = Math.min(1, dt * 14);
    this.adsK += ((s.ads ? 1 : 0) - this.adsK) * Math.min(1, dt * 11);
    this.kick += (0 - this.kick) * Math.min(1, dt * 13);
    this.kickRot += (0 - this.kickRot) * Math.min(1, dt * 11);
    this.raise += (0 - this.raise) * Math.min(1, dt * 7);
    this.sway.x += (THREE.MathUtils.clamp(-s.dYaw * 0.9, -0.05, 0.05) - this.sway.x) * k;
    this.sway.y += (THREE.MathUtils.clamp(s.dPitch * 0.9, -0.05, 0.05) - this.sway.y) * k;
    const moving = s.onGround ? Math.min(1, s.speed / 6) : 0;
    this.bob += dt * (s.sprint ? 13 : 9) * (0.25 + moving);
    const bobA = (s.ads ? 0.0015 : 0.011) * moving * (s.sprint ? 1.7 : 1);
    const a = this.adsK;
    const h = this.holder;
    // hip -> aimed down the sights (sight line on the screen centre)
    h.position.set(
      THREE.MathUtils.lerp(HIP.x, 0, a) + Math.cos(this.bob) * bobA + this.sway.x * (1 - a * 0.7),
      THREE.MathUtils.lerp(HIP.y, -this.sightY - 0.018, a) + Math.abs(Math.sin(this.bob)) * bobA + this.sway.y * (1 - a * 0.7) - this.raise * 0.35,
      THREE.MathUtils.lerp(HIP.z, -0.3, a) + this.kick,
    );
    // reload: tip the weapon down and to the side, then bring it back
    const r = s.reload > 0 ? Math.sin(Math.min(1, s.reload) * Math.PI) : 0;
    const sprintK = s.sprint && !s.ads ? moving : 0;
    h.rotation.set(
      this.kickRot * (1 - a * 0.55) - r * 0.75 - this.raise * 0.9 - sprintK * 0.25 + this.sway.y * 0.6,
      (1 - a) * 0.035 + sprintK * 0.55 + this.sway.x * 0.8,
      r * 0.5 + this.sway.x * 0.9,
    );
    h.position.y -= r * 0.12 + sprintK * 0.05;
  }
}
