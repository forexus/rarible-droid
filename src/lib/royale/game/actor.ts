// Characters (local player, remote players, bots, bosses) and the shared movement physics.
import * as THREE from "three";
import type { Collision } from "../world/collision";
import { animateRig, makeDroid, type AnimState, type Rig, setRigWeapon } from "./models";
import { APES, ApeRig, apeIndex, apesReady, isApe } from "./apes";
import type { WeaponItem } from "./weapons";

export type ActorKind = "local" | "remote" | "bot" | "boss";

export const GRAVITY = 26;
export const WALK = 5.2;
export const SPRINT = 7.6;
export const CROUCH = 2.6;
export const SWIM = 3.4;
export const SKY_FALL = 52;
export const GLIDE_FALL = 8.5;
export const DEPLOY_HEIGHT = 110;
/** drop pods start in orbit above the planet */
export const POD_ALT = 28000;
/** the parachute can be deployed below this height above ground */
export const CHUTE_MAX = 1500;
/** pods that are still closed below this height crash */
export const POD_CRASH = 60;

export class Actor {
  id: string;
  name: string;
  kind: ActorKind;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  hp = 100;
  shield = 0;
  maxHp = 100;
  maxShield = 100;
  alive = true;
  onGround = false;
  swim = false;
  crouch = false;
  sky = false;
  glide = false;
  inPlane = false;
  /** set when a drop pod hit the ground without a parachute (the game applies the damage) */
  podCrash = false;
  firing = false;
  vehicle: string | null = null;
  radius = 0.42;
  height = 1.8;
  kills = 0;
  weapon: WeaponItem | null = null;
  rig: Rig | ApeRig;
  /** which Primal Ape (0 camo, 1 frost, 2 ember) */
  ape = 0;
  ads = false;
  sprint = false;
  /** reload progress 0..1, 0 when not reloading */
  reload = 0;
  anim: AnimState = { speed: 0, crouch: false, air: false, swim: false, sky: false, glide: false, aim: 0, firing: false, dead: false, driving: false };
  /** for remote/bot interpolation */
  target = new THREE.Vector3();
  targetYaw = 0;
  /** network snapshots (shared-space position + yaw, sender clock in ms) for buffered interpolation */
  snaps: { t: number; p: number[]; y: number }[] = [];
  /** estimate of (local clock − sender clock), ms */
  clockOff = NaN;
  lastSnapT = -1;
  pushSnap(t: number, p: number[], y: number) {
    if (t <= this.lastSnapT) return false;
    this.lastSnapT = t;
    const now = performance.now();
    const off = now - t;
    // track the fastest-arriving packet; drift upward slowly so a lasting delay change is absorbed
    if (Number.isNaN(this.clockOff) || off < this.clockOff) this.clockOff = off;
    else this.clockOff += (off - this.clockOff) * 0.02;
    this.snaps.push({ t, p, y });
    if (this.snaps.length > 24) this.snaps.shift();
    return true;
  }
  lastSeen = 0;
  color: string;
  scale = 1;
  /** team in the team modes (-1: everyone for themselves) */
  team = -1;
  nameTag: THREE.Sprite | null = null;

  constructor(id: string, name: string, kind: ActorKind, color: string, rig?: Rig | ApeRig, ape?: number) {
    this.id = id;
    this.name = name;
    this.kind = kind;
    this.color = color;
    this.ape = apeIndex(id, ape);
    this.rig = rig ?? (apesReady() ? new ApeRig(this.ape) : makeDroid(color));
    this.scale = this.rig.scale;
    this.radius *= this.scale;
    this.height *= this.scale;
  }

  get eyeY() {
    return this.pos.y + (this.crouch ? 1.15 : 1.6) * this.scale;
  }

  setWeaponVisual(id: string, rarity: number) {
    if (isApe(this.rig)) this.rig.setWeapon(id, rarity);
    else setRigWeapon(this.rig, id, rarity);
  }

  /** swap to another ape (remote players announce theirs) */
  setApe(k: number) {
    if (!isApe(this.rig) || this.rig.kind === k || k < 0 || k >= APES.length) return;
    const old = this.rig;
    const parent = old.root.parent;
    const tag = this.nameTag;
    this.ape = k;
    this.rig = new ApeRig(k);
    if (tag) this.rig.root.add(tag);
    if (parent) {
      parent.remove(old.root);
      parent.add(this.rig.root);
    }
    const w = old.weaponId;
    if (w) {
      const rar = Number(w.slice(-1));
      this.rig.setWeapon(w.slice(0, -1), rar);
    }
  }

  syncVisual(dt: number) {
    const r = this.rig.root;
    r.position.copy(this.pos);
    r.rotation.y = this.yaw;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.anim.speed = hs;
    this.anim.crouch = this.crouch;
    this.anim.air = !this.onGround && !this.swim;
    this.anim.swim = this.swim;
    this.anim.sky = this.sky && !this.glide;
    this.anim.glide = this.glide;
    this.anim.fall = -this.vel.y;
    this.anim.aim = this.pitch;
    this.anim.firing = this.firing;
    this.anim.dead = !this.alive;
    this.anim.driving = !!this.vehicle;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.anim.vx = this.vel.x * cy - this.vel.z * sy;
    this.anim.vz = this.vel.x * sy + this.vel.z * cy;
    this.anim.ads = this.ads;
    this.anim.sprint = this.sprint;
    this.anim.reload = this.reload;
    if (isApe(this.rig)) this.rig.animate(this.anim, dt);
    else animateRig(this.rig, this.anim, dt);
  }

  /** ray vs body cylinder + head sphere. returns distance and whether head */
  rayHit(o: THREE.Vector3, d: THREE.Vector3, max: number): { t: number; head: boolean; mult?: number } | null {
    if (!this.alive || this.inPlane) return null;
    if (isApe(this.rig) && this.rig.root.visible && this.rig.body.visible) {
      // quick reject with a bounding sphere, then the posed limbs
      const sc = this.scale;
      const cx = o.x - this.pos.x, cy = o.y - (this.pos.y + 0.95 * sc), cz = o.z - this.pos.z;
      const b0 = cx * d.x + cy * d.y + cz * d.z;
      if (b0 * b0 - (cx * cx + cy * cy + cz * cz - 1.4 * sc * sc) < 0) return null;
      return this.rig.rayHit(o, d, max);
    }
    const s = this.scale;
    const headY = this.pos.y + (this.crouch ? 1.2 : 1.62) * s;
    const hr = 0.3 * s;
    // head sphere
    let best: { t: number; head: boolean } | null = null;
    const ox = o.x - this.pos.x, oy = o.y - headY, oz = o.z - this.pos.z;
    const b = ox * d.x + oy * d.y + oz * d.z;
    const c = ox * ox + oy * oy + oz * oz - hr * hr;
    const disc = b * b - c;
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < max) best = { t, head: true };
    }
    // body cylinder
    const r = this.radius * 1.05;
    const y0 = this.pos.y + 0.05, y1 = headY - hr * 0.8;
    const a2 = d.x * d.x + d.z * d.z;
    if (a2 > 1e-8) {
      const bx = o.x - this.pos.x, bz = o.z - this.pos.z;
      const B = 2 * (bx * d.x + bz * d.z);
      const Cc = bx * bx + bz * bz - r * r;
      const D = B * B - 4 * a2 * Cc;
      if (D >= 0) {
        const sq = Math.sqrt(D);
        for (const t of [(-B - sq) / (2 * a2), (-B + sq) / (2 * a2)]) {
          if (t <= 0 || t > max) continue;
          const y = o.y + d.y * t;
          if (y >= y0 && y <= y1 && (!best || t < best.t)) {
            best = { t, head: false };
            break;
          }
        }
      }
    }
    return best;
  }
}

export type MoveInput = { x: number; z: number; jump: boolean; sprint: boolean; crouch: boolean; deploy: boolean };

/**
 * Kinematic character controller: walks up stairs/ramps (surfaces), collides with walls,
 * swims at sea level, skydives and glides.
 */
export function moveActor(col: Collision, a: Actor, inp: MoveInput, dt: number) {
  const p = a.pos;
  const v = a.vel;
  const wasGround = a.onGround;
  const terrainY = col.terrain(p.x, p.z);
  // --- drop pod (sky, not glide) / parachute (glide) ---
  if (a.sky) {
    const ground = col.ground(p.x, p.z, p.y, 0.5, 0.3);
    const agl = p.y - ground;
    if (!a.glide && inp.deploy && agl < CHUTE_MAX) {
      a.glide = true;
      v.y = Math.max(v.y, -60);
    }
    if (a.glide) {
      const hs = 15;
      v.x += (inp.x * hs - v.x) * Math.min(1, dt * 1.8);
      v.z += (inp.z * hs - v.z) * Math.min(1, dt * 1.8);
      v.y += (-(GLIDE_FALL + Math.max(0, agl) * 0.06) - v.y) * Math.min(1, dt * 1.6);
    } else {
      // re-entry: terminal speed scales with altitude (thin air up high), steer the pod toward the cursor
      const hs = 30 + Math.min(agl, 9000) * 0.009;
      v.x += (inp.x * hs - v.x) * Math.min(1, dt * 1.2);
      v.z += (inp.z * hs - v.z) * Math.min(1, dt * 1.2);
      const term = -(55 + 0.2 * Math.max(0, agl));
      v.y += (term - v.y) * Math.min(1, dt * 4);
    }
    p.x += v.x * dt;
    p.z += v.z * dt;
    p.y += v.y * dt;
    const half = col.world.size / 2 - 5;
    p.x = Math.max(-half, Math.min(half, p.x));
    p.z = Math.max(-half, Math.min(half, p.z));
    if (agl < 80) col.pushOut(p, a.radius, a.height, 0.5);
    const g = col.ground(p.x, p.z, p.y + Math.max(2, -v.y * dt * 2), 0.5, 0.3);
    if (p.y <= g + 0.05) {
      if (!a.glide) a.podCrash = true;
      p.y = g;
      a.sky = a.glide = false;
      v.set(v.x * 0.3, 0, v.z * 0.3);
      a.onGround = true;
    } else if (p.y < 0.2 && terrainY < -1.0) {
      if (!a.glide) a.podCrash = true;
      a.sky = a.glide = false;
      a.swim = true;
      p.y = -1.05;
      v.set(0, 0, 0);
    }
    return;
  }
  // --- swimming ---
  const groundHere = col.ground(p.x, p.z, p.y, 0.55, 0.25);
  if (groundHere < -1.15 && p.y <= 0.05) {
    a.swim = true;
    a.crouch = false;
  } else if (a.swim && groundHere > p.y - 0.1) {
    a.swim = false;
  }
  if (a.swim) {
    v.x += (inp.x * SWIM - v.x) * Math.min(1, dt * 4);
    v.z += (inp.z * SWIM - v.z) * Math.min(1, dt * 4);
    p.x += v.x * dt;
    p.z += v.z * dt;
    col.pushOut(p, a.radius, 1.2, 1.9);
    // climb out onto docks / beaches
    const g = col.ground(p.x, p.z, -1.05, 1.9, 0.3);
    const target = g > -1.05 ? g : -1.05 + Math.sin(performance.now() * 0.002) * 0.05;
    p.y += (target - p.y) * Math.min(1, dt * 8);
    v.y = 0;
    a.onGround = g > -1.05;
    if (g > -1.05) a.swim = false;
    return;
  }
  // --- walking ---
  a.crouch = inp.crouch && a.onGround;
  const speed = a.crouch ? CROUCH : inp.sprint ? SPRINT : WALK;
  const accel = a.onGround ? 14 : 2.5;
  v.x += (inp.x * speed - v.x) * Math.min(1, dt * accel);
  v.z += (inp.z * speed - v.z) * Math.min(1, dt * accel);
  if (inp.jump && a.onGround) {
    v.y = 8.6;
    a.onGround = false;
  }
  v.y -= GRAVITY * dt;
  if (v.y < -60) v.y = -60;
  const oldY = p.y, oldX = p.x, oldZ = p.z;
  p.x += v.x * dt;
  p.z += v.z * dt;
  col.pushOut(p, a.radius, a.crouch ? 1.2 : a.height, 0.55);
  if (wasGround) {
    // cliffs: bare ground steeper than about 52 degrees cannot be walked up, and you slide off it
    const e = 0.5, th = col.terrain(p.x, p.z);
    if (p.y - th < 0.5) {
      const gx = (col.terrain(p.x + e, p.z) - col.terrain(p.x - e, p.z)) / (2 * e), gz = (col.terrain(p.x, p.z + e) - col.terrain(p.x, p.z - e)) / (2 * e);
      const sl = Math.hypot(gx, gz);
      if (sl > 1.3) {
        const ux = gx / sl, uz = gz / sl;
        const climb = (p.x - oldX) * ux + (p.z - oldZ) * uz;
        const slide = Math.min(5, (sl - 1.3) * 6) * dt;
        p.x -= ux * (Math.max(0, climb) + slide);
        p.z -= uz * (Math.max(0, climb) + slide);
      }
    }
  }
  p.y += v.y * dt;
  // head bump
  if (v.y > 0) {
    const ceil = col.ceiling(p.x, p.z, oldY + 0.5, 0.25);
    if (p.y + a.height > ceil) {
      p.y = Math.max(oldY, ceil - a.height);
      v.y = 0;
    }
  }
  const g = col.ground(p.x, p.z, Math.max(oldY, p.y), 0.55, 0.25);
  if (p.y <= g) {
    p.y = g;
    v.y = 0;
    a.onGround = true;
  } else if (wasGround && v.y <= 0 && p.y - g < 0.65) {
    // stick to stairs / slopes going down
    p.y = g;
    v.y = 0;
    a.onGround = true;
  } else {
    a.onGround = false;
  }
  if (p.y < -1.3 && col.terrain(p.x, p.z) < -1.2) {
    a.swim = true;
    p.y = -1.05;
    v.y = 0;
  }
  const half = col.world.size / 2 - 5;
  p.x = Math.max(-half, Math.min(half, p.x));
  p.z = Math.max(-half, Math.min(half, p.z));
}

export function makeNameTag(text: string, color = "#ffffff") {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 48;
  const g = cv.getContext("2d")!;
  g.font = "bold 26px system-ui, sans-serif";
  g.textAlign = "center";
  g.lineWidth = 5;
  g.strokeStyle = "rgba(0,0,0,0.75)";
  g.strokeText(text, 128, 32);
  g.fillStyle = color;
  g.fillText(text, 128, 32);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: true, transparent: true }));
  sp.scale.set(2.4, 0.45, 1);
  sp.position.y = 2.35;
  return sp;
}
