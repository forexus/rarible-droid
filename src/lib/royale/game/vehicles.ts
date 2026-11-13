// Drivable vehicles: cars, jeeps, trucks, motorbikes, rubber boats, helicopters, Apache and tanks.
import * as THREE from "three";
import type { Collision } from "../world/collision";
import type { VehicleSpawn, VehicleType } from "../world/world";
import { vehicleModel, type VehicleModel } from "./models";

export type VehicleCfg = {
  name: string; kind: "ground" | "boat" | "air" | "tank"; max: number; accel: number; turn: number; hp: number; radius: number;
  height: number; armed: boolean; offroad: number; closed?: boolean;
};

export const VCFG: Record<VehicleType, VehicleCfg> = {
  car: { name: "Sedan", kind: "ground", max: 34, accel: 13, turn: 1.9, hp: 600, radius: 2.1, height: 1.6, armed: false, offroad: 0.6 },
  sports: { name: "Sports Car", kind: "ground", max: 46, accel: 18, turn: 2.0, hp: 480, radius: 2.2, height: 1.3, armed: false, offroad: 0.4 },
  maserati: { name: "Rarible Motors LB 25", kind: "ground", max: 60, accel: 24, turn: 2.15, hp: 560, radius: 2.25, height: 1.2, armed: false, offroad: 0.3, closed: true },
  jeep: { name: "Jeep", kind: "ground", max: 30, accel: 12, turn: 1.8, hp: 900, radius: 2.0, height: 1.9, armed: false, offroad: 1 },
  truck: { name: "Truck", kind: "ground", max: 24, accel: 8, turn: 1.25, hp: 1500, radius: 3.0, height: 2.8, armed: false, offroad: 0.8 },
  moto: { name: "Motorbike", kind: "ground", max: 40, accel: 20, turn: 2.6, hp: 300, radius: 1.0, height: 1.3, armed: false, offroad: 0.85 },
  boat: { name: "Rubber Boat", kind: "boat", max: 28, accel: 12, turn: 1.6, hp: 400, radius: 2.0, height: 1.2, armed: false, offroad: 0 },
  heli: { name: "Helicopter", kind: "air", max: 55, accel: 16, turn: 1.4, hp: 900, radius: 3.4, height: 3.2, armed: false, offroad: 1 },
  apache: { name: "Apache", kind: "air", max: 62, accel: 18, turn: 1.6, hp: 1600, radius: 3.4, height: 3.2, armed: true, offroad: 1 },
  tank: { name: "Tank", kind: "tank", max: 15, accel: 6, turn: 0.95, hp: 3500, radius: 3.4, height: 2.6, armed: true, offroad: 1 },
};

export type DriveInput = { throttle: number; steer: number; up: number; brake: boolean; aimYaw: number; aimPitch: number; /** world-space move for aircraft (top-down) */ wx?: number; wz?: number };

export class Vehicle {
  readonly id: string;
  readonly type: VehicleType;
  readonly cfg: VehicleCfg;
  pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 0;
  vel = new THREE.Vector3();
  hp: number;
  locked: boolean;
  driver: string | null = null;
  turretYaw = 0;
  barrelPitch = 0;
  rotor = 0;
  steerVis = 0;
  fireCd = 0;
  altCd = 0;
  destroyed = false;
  model: VehicleModel | null = null;
  private seed: number;
  onGround = true;

  constructor(id: string, s: VehicleSpawn, seed: number) {
    this.id = id;
    this.type = s.type;
    this.cfg = VCFG[s.type];
    this.pos.set(s.x, s.y, s.z);
    this.yaw = s.rot;
    this.hp = this.cfg.hp;
    this.locked = s.locked;
    this.seed = seed;
  }

  ensureModel(parent: THREE.Object3D) {
    if (this.model) return this.model;
    this.model = vehicleModel(this.type, this.seed);
    parent.add(this.model.group);
    this.syncModel(0);
    return this.model;
  }

  dropModel(parent: THREE.Object3D) {
    if (!this.model) return;
    parent.remove(this.model.group);
    this.model = null;
  }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** seat position for the driver rig */
  seatWorld(out = new THREE.Vector3()) {
    const s = this.model?.seat ?? new THREE.Vector3(0, 1, 0);
    out.set(s.x, s.y, s.z).applyEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, "YXZ")).add(this.pos);
    return out;
  }

  syncModel(dt: number) {
    const m = this.model;
    if (!m) return;
    m.group.position.copy(this.pos);
    m.group.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
    for (const w of m.wheels) w.rotation.x -= this.speed * dt * 2.2;
    if (m.steer) for (const s of m.steer) s.rotation.y = -this.steerVis * 0.45;
    if (m.rotor) {
      this.rotor += dt * (this.driver ? 26 : 2);
      m.rotor.rotation.y = this.rotor;
    }
    if (m.tail) m.tail.rotation.x = this.rotor * 1.6;
    if (m.turret) m.turret.rotation.y = this.turretYaw - this.yaw;
    if (m.barrel) m.barrel.rotation.x = this.barrelPitch;
    m.group.visible = !this.destroyed || Math.random() < 0.95;
  }

  /** local simulation (only the driver's client runs this) */
  drive(col: Collision, inp: DriveInput, dt: number) {
    const c = this.cfg;
    if (this.destroyed) return;
    if (c.kind === "air") return this.fly(col, inp, dt);
    const fwd = this.forward();
    // speed
    const target = inp.throttle * (inp.throttle > 0 ? c.max : c.max * 0.4);
    const a = inp.throttle !== 0 ? c.accel : c.accel * 0.6;
    if (inp.brake) this.speed *= Math.max(0, 1 - dt * 3);
    else this.speed += Math.sign(target - this.speed) * Math.min(Math.abs(target - this.speed), a * dt);
    this.steerVis += (inp.steer - this.steerVis) * Math.min(1, dt * 8);
    const steerF = Math.max(-1, Math.min(1, this.speed / 8));
    this.yaw -= inp.steer * c.turn * dt * steerF;
    if (c.kind === "tank") {
      this.yaw -= inp.steer * c.turn * dt * (Math.abs(this.speed) < 1 ? 1 : 0);
      this.turretYaw = turnTo(this.turretYaw, inp.aimYaw, dt * 1.6);
      this.barrelPitch = Math.max(-0.15, Math.min(0.35, inp.aimPitch));
    }
    const nx = this.pos.x + fwd.x * this.speed * dt;
    const nz = this.pos.z + fwd.z * this.speed * dt;
    const terr = col.terrain(nx, nz);
    if (c.kind === "boat") {
      if (terr > -0.25) {
        this.speed *= -0.25;
        return this.settle(col, dt);
      }
    } else if (terr < -1.4 && col.ground(nx, nz, this.pos.y + 1, 1, 1) < -1.4) {
      this.speed *= 0.2; // won't drive into the sea
      return this.settle(col, dt);
    }
    const p = { x: nx, y: this.pos.y, z: nz };
    if (col.pushOut(p, c.radius, c.height, 0.9)) {
      if (Math.abs(this.speed) > 12) this.hp -= Math.abs(this.speed) * 3;
      this.speed *= -0.25;
    }
    this.pos.x = p.x;
    this.pos.z = p.z;
    this.settle(col, dt);
  }

  /** a parked vehicle is put down on whatever is under its wheels (once it is near enough to matter) */
  rested = false;
  rest(col: Collision) {
    this.rested = true;
    if (this.cfg.kind === "air" || this.cfg.kind === "boat" || this.destroyed) return;
    this.settle(col, 1);
  }

  private settle(col: Collision, dt: number) {
    const c = this.cfg;
    if (c.kind === "boat") {
      const t = performance.now() / 1000;
      this.pos.y = 0.15 + Math.sin(t * 2 + this.pos.x * 0.1) * 0.12;
      this.pitch = -Math.min(0.12, Math.abs(this.speed) / 200) + Math.sin(t * 1.7) * 0.03;
      this.roll = Math.sin(t * 1.3 + this.pos.z * 0.1) * 0.04;
      return;
    }
    const fwd = this.forward();
    const L = 1.8, W = 1.0;
    const rx = -fwd.z, rz = fwd.x;
    const g = (ox: number, oz: number) => col.ground(this.pos.x + ox, this.pos.z + oz, this.pos.y + 1.2, 1.2, 0.3);
    const f = g(fwd.x * L, fwd.z * L), b = g(-fwd.x * L, -fwd.z * L), r = g(rx * W, rz * W), l = g(-rx * W, -rz * W);
    const avg = (f + b + r + l) / 4;
    const gy = Math.max(avg, col.ground(this.pos.x, this.pos.z, this.pos.y + 1.2, 1.2, 0.5));
    if (this.pos.y > gy + 0.3) {
      this.vel.y -= 26 * dt;
      this.pos.y += this.vel.y * dt;
      this.onGround = false;
      if (this.pos.y < gy) {
        if (this.vel.y < -18) this.hp -= (-this.vel.y - 18) * 25;
        this.pos.y = gy;
        this.vel.y = 0;
        this.onGround = true;
      }
    } else {
      this.pos.y = gy;
      this.vel.y = 0;
      this.onGround = true;
    }
    const k = Math.min(1, dt * 10);
    this.pitch += (Math.atan2(f - b, L * 2) - this.pitch) * k;
    this.roll += (Math.atan2(r - l, W * 2) - this.roll) * k;
    // steep slopes slow down non-offroad vehicles
    const slope = Math.abs(f - b) / (L * 2);
    if (slope > 0.35 * c.offroad + 0.2 && this.speed > 0 && f > b) this.speed *= 1 - dt * 2;
  }

  private fly(col: Collision, inp: DriveInput, dt: number) {
    const c = this.cfg;
    // yaw follows the mouse
    this.yaw = turnTo(this.yaw, inp.aimYaw, dt * c.turn);
    const fwd = this.forward();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const want = inp.wx !== undefined && inp.wz !== undefined
      ? new THREE.Vector3(inp.wx, 0, inp.wz).normalize().multiplyScalar(c.max * (inp.wx || inp.wz ? 1 : 0))
      : new THREE.Vector3().addScaledVector(fwd, inp.throttle * c.max).addScaledVector(right, inp.steer * c.max * 0.5);
    want.y = inp.up * 14;
    this.vel.lerp(want, Math.min(1, dt * (c.accel / c.max) * 2.2));
    const nx = this.pos.x + this.vel.x * dt, ny = this.pos.y + this.vel.y * dt, nz = this.pos.z + this.vel.z * dt;
    const p = { x: nx, y: ny, z: nz };
    if (col.pushOut(p, c.radius, c.height, 0.3)) {
      if (this.vel.length() > 15) this.hp -= this.vel.length() * 4;
      this.vel.multiplyScalar(-0.3);
    }
    this.pos.set(p.x, ny, p.z);
    const g = col.ground(this.pos.x, this.pos.z, this.pos.y + 0.5, 0.5, 2.5);
    if (this.pos.y < g) {
      if (this.vel.y < -12) this.hp -= (-this.vel.y - 12) * 30;
      this.pos.y = g;
      this.vel.y = Math.max(0, this.vel.y);
      this.onGround = true;
    } else this.onGround = this.pos.y - g < 0.3;
    if (this.pos.y > 1400) this.pos.y = 1400;
    const localF = this.vel.dot(fwd), localR = this.vel.dot(right);
    this.pitch += (-localF / c.max * 0.35 - this.pitch) * Math.min(1, dt * 4);
    this.roll += (-localR / c.max * 0.5 - this.roll) * Math.min(1, dt * 4);
    this.speed = this.vel.length();
  }
}

export function turnTo(a: number, b: number, max: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + Math.max(-max, Math.min(max, d));
}

export function vehiclesFrom(spawns: VehicleSpawn[]) {
  return spawns.map((s, i) => new Vehicle("v" + i, s, i));
}
