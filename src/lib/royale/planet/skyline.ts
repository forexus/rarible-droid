// The skyline: hoists up the tall buildings, ziplines between the roofs and the roof signs of the landmarks
// (tools/royale/skyline.py and the "label" of a part). Everything is given as planet directions + heights,
// drawn in planet space and ridden by moving the player along a line.
import * as THREE from "three";
import type { Planet } from "./data";

export type Lift = { part: number; foot: number[]; t: number[]; y0: number; y1: number; roof: number[]; out: number[] };
export type Zip = { a: number[]; b: number[]; pa: number; pb: number };
export type Ride = { kind: "lift" | "zip"; from: THREE.Vector3; to: THREE.Vector3; end: THREE.Vector3; t: number; dur: number; lift?: number };

const up = new THREE.Vector3(0, 1, 0);

function signTexture(text: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#101012";
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = "#f4f4f4";
  g.lineWidth = 6;
  g.strokeRect(7, 7, 498, 114);
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  let px = 78;
  g.font = `800 ${px}px "Barlow Condensed", Impact, sans-serif`;
  while (g.measureText(text).width > 460 && px > 30) {
    px -= 4;
    g.font = `800 ${px}px "Barlow Condensed", Impact, sans-serif`;
  }
  g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Skyline {
  readonly group = new THREE.Group();
  readonly lifts: Lift[];
  readonly zips: Zip[];
  private R: number;
  private cab: THREE.Mesh;
  private liftFoot: THREE.Vector3[] = [];
  private liftRoof: THREE.Vector3[] = [];
  private zipA: THREE.Vector3[] = [];
  private signs: { m: THREE.Mesh; p: THREE.Vector3 }[] = [];

  constructor(P: Planet) {
    const D = P.data as unknown as { lifts?: Lift[]; zips?: Zip[] };
    this.lifts = D.lifts ?? [];
    this.zips = D.zips ?? [];
    const R = (this.R = P.R);
    const steel = new THREE.MeshStandardMaterial({ color: "#c9c9c9", roughness: 0.55, metalness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: "#3a3a3c", roughness: 0.7, metalness: 0.3 });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const basis = (u: THREE.Vector3, t: THREE.Vector3) => {
      const x = t.clone().addScaledVector(u, -t.dot(u)).normalize();
      const z = new THREE.Vector3().crossVectors(x, u);
      return q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, u, z));
    };
    // hoist masts: two rails and the rungs between them
    if (this.lifts.length) {
      const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, this.lifts.length * 2);
      const rungs: THREE.Matrix4[] = [];
      this.lifts.forEach((L, i) => {
        const u = new THREE.Vector3(L.foot[0], L.foot[1], L.foot[2]).normalize();
        const t = new THREE.Vector3(L.t[0], L.t[1], L.t[2]);
        basis(u, t);
        const x = t.clone().addScaledVector(u, -t.dot(u)).normalize();
        const z = new THREE.Vector3().crossVectors(x, u);
        const H = L.y1 - L.y0 + 2.4;
        for (const sg of [-1, 1]) {
          // the rails stand against the wall (the foot is 1.15 m out from it)
          p.copy(u).multiplyScalar(R + L.y0 + H / 2).addScaledVector(x, sg * 0.95).addScaledVector(z, 0.95);
          rails.setMatrixAt(i * 2 + (sg > 0 ? 1 : 0), m4.compose(p, q, s.set(0.14, H, 0.14)));
        }
        for (let y = 2; y < H; y += 3) {
          p.copy(u).multiplyScalar(R + L.y0 + y).addScaledVector(z, 0.95);
          rungs.push(new THREE.Matrix4().compose(p, q, s.set(1.9, 0.08, 0.08)));
        }
        this.liftFoot.push(u.clone().multiplyScalar(R + L.y0));
        this.liftRoof.push(new THREE.Vector3(L.roof[0], L.roof[1], L.roof[2]).normalize().multiplyScalar(R + L.y1));
      });
      const rg = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, rungs.length);
      rungs.forEach((m, i) => rg.setMatrixAt(i, m));
      rails.frustumCulled = rg.frustumCulled = false;
      this.group.add(rails, rg);
    }
    // the platform: one cage, shown at the hoist the player is at
    const cabGeo = new THREE.BoxGeometry(1.7, 0.12, 1.7);
    this.cab = new THREE.Mesh(cabGeo, dark);
    for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.1, 0.07), steel);
      post.position.set(x, 0.6, z);
      this.cab.add(post);
    }
    for (const [x, z, w, d] of [[0, -0.8, 1.6, 0.05], [-0.8, 0, 0.05, 1.6], [0.8, 0, 0.05, 1.6]]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), steel);
      rail.position.set(x, 1.12, z);
      this.cab.add(rail);
    }
    this.cab.visible = false;
    this.group.add(this.cab);
    // ziplines: a cable and a post at each end
    if (this.zips.length) {
      const cable = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), dark, this.zips.length);
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 2.4, 0.16), steel, this.zips.length * 2);
      this.zips.forEach((Z, i) => {
        const a = new THREE.Vector3(Z.a[0], Z.a[1], Z.a[2]).normalize().multiplyScalar(R + Z.a[3]);
        const b = new THREE.Vector3(Z.b[0], Z.b[1], Z.b[2]).normalize().multiplyScalar(R + Z.b[3]);
        const d = b.clone().sub(a);
        const L = d.length();
        cable.setMatrixAt(i, m4.compose(a.clone().add(b).multiplyScalar(0.5), q.setFromUnitVectors(up, d.normalize()), s.set(1, L, 1)));
        [a, b].forEach((e, k) => {
          const u = e.clone().normalize();
          posts.setMatrixAt(i * 2 + k, m4.compose(e.clone().addScaledVector(u, -1.15), q.setFromUnitVectors(up, u), s.set(1, 1, 1)));
        });
        this.zipA.push(a);
      });
      cable.frustumCulled = posts.frustumCulled = false;
      this.group.add(cable, posts);
    }
    // roof signs
    const sgeo = new THREE.PlaneGeometry(1, 1);
    P.data.parts.forEach((pt) => {
      const label = (pt as unknown as { label?: string }).label;
      if (!label || pt.top === undefined) return;
      const u = new THREE.Vector3(pt.d[0], pt.d[1], pt.d[2]).normalize();
      const e = new THREE.Vector3(0, 1, 0).cross(u).normalize();
      const so = new THREE.Vector3().crossVectors(u, e).negate();
      const yaw = pt.yaw ?? 0;
      const x = e.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(so, Math.sin(yaw));
      const z = e.clone().multiplyScalar(-Math.sin(yaw)).addScaledVector(so, Math.cos(yaw));
      const wdt = Math.min(Math.max(6, (pt.w ?? 10) * 0.7), 16);
      const mat = new THREE.MeshBasicMaterial({ map: signTexture(label), side: THREE.DoubleSide, toneMapped: false });
      const m = new THREE.Mesh(sgeo, mat);
      // over the front wall (the door side is -z), facing the street
      const pos = u.clone().multiplyScalar(R + pt.top + 1.2 + wdt / 8).addScaledVector(z, -((pt.dd ?? 10) / 2 - 0.2));
      m.position.copy(pos);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.clone().negate(), u, z.clone().negate()));
      m.scale.set(wdt, wdt / 4, 1);
      this.group.add(m);
      this.signs.push({ m, p: pos });
    });
  }

  /** what the player (planet position) can ride from here */
  near(w: THREE.Vector3): { prompt: string; ride: Ride } | null {
    const R = this.R;
    for (let i = 0; i < this.lifts.length; i++) {
      const L = this.lifts[i];
      const foot = this.liftFoot[i], roof = this.liftRoof[i];
      const u = foot.clone().normalize();
      const top = u.clone().multiplyScalar(R + L.y1 + 0.2);
      if (w.distanceToSquared(foot) < 3.2 * 3.2)
        return { prompt: "Ride the hoist to the roof", ride: { kind: "lift", lift: i, from: foot.clone().addScaledVector(u, 0.2), to: top, end: roof.clone().addScaledVector(roof.clone().normalize(), 0.3), t: 0, dur: Math.max(2.5, (L.y1 - L.y0) / 13) } };
      if (w.distanceToSquared(roof) < 3.4 * 3.4) {
        const out = new THREE.Vector3(L.out[0], L.out[1], L.out[2]).normalize().multiplyScalar(R + L.y0 + 0.3);
        return { prompt: "Ride the hoist down", ride: { kind: "lift", lift: i, from: top, to: foot.clone().addScaledVector(u, 0.2), end: out, t: 0, dur: Math.max(2.5, (L.y1 - L.y0) / 13) } };
      }
    }
    for (let i = 0; i < this.zips.length; i++) {
      const a = this.zipA[i];
      if (w.distanceToSquared(a) > 4.2 * 4.2) continue;
      const Z = this.zips[i];
      const b = new THREE.Vector3(Z.b[0], Z.b[1], Z.b[2]).normalize().multiplyScalar(R + Z.b[3]);
      const hang = (v: THREE.Vector3) => v.clone().addScaledVector(v.clone().normalize(), -2.0);
      return { prompt: "Ride the zipline", ride: { kind: "zip", from: hang(a), to: hang(b), end: hang(b).addScaledVector(b.clone().normalize(), 0.25), t: 0, dur: Math.max(2, a.distanceTo(b) / 17) } };
    }
    return null;
  }

  /** where a ride is right now (planet position); moves the platform with it */
  at(r: Ride, out = new THREE.Vector3()) {
    const k = Math.min(1, r.t / r.dur);
    const e = r.kind === "lift" ? k * k * (3 - 2 * k) : k;
    out.copy(r.from).lerp(r.to, e);
    if (r.kind === "lift" && r.lift !== undefined) this.placeCab(r.lift, out.length() - this.R - 0.2);
    return out;
  }

  private placeCab(i: number, y: number) {
    const L = this.lifts[i];
    const u = new THREE.Vector3(L.foot[0], L.foot[1], L.foot[2]).normalize();
    const t = new THREE.Vector3(L.t[0], L.t[1], L.t[2]);
    const x = t.addScaledVector(u, -t.dot(u)).normalize();
    const z = new THREE.Vector3().crossVectors(x, u);
    this.cab.position.copy(u).multiplyScalar(this.R + y);
    this.cab.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, u, z));
    this.cab.visible = true;
  }

  /** idle: the platform waits at the hoist nearest the player, at the player's end of it */
  update(w: THREE.Vector3, riding: boolean) {
    for (const s of this.signs) s.m.visible = s.p.distanceToSquared(w) < 420 * 420;
    if (riding) return;
    let best = -1, bd = 90 * 90;
    for (let i = 0; i < this.liftFoot.length; i++) {
      const d = Math.min(this.liftFoot[i].distanceToSquared(w), this.liftRoof[i].distanceToSquared(w));
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) { this.cab.visible = false; return; }
    const L = this.lifts[best];
    const h = w.length() - this.R;
    this.placeCab(best, h > (L.y0 + L.y1) / 2 ? L.y1 : L.y0);
  }
}
