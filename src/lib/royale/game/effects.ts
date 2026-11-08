// Visual effects: tracers, muzzle flashes, impacts, explosions, projectiles in flight.
import * as THREE from "three";
import { toon } from "./models";

type Tracer = { line: THREE.Line; life: number };
type Burst = { mesh: THREE.Mesh; life: number; max: number; grow: number };

export class Effects {
  readonly group = new THREE.Group();
  private tracers: Tracer[] = [];
  private bursts: Burst[] = [];
  private tracerMat = new THREE.LineBasicMaterial({ color: "#fff6b0", transparent: true, opacity: 0.9 });
  private sparkGeo = new THREE.IcosahedronGeometry(1, 0);
  private ballGeo = new THREE.SphereGeometry(1, 12, 8);

  tracer(a: THREE.Vector3, b: THREE.Vector3, color?: string) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const m = color ? new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }) : this.tracerMat;
    const line = new THREE.Line(g, m);
    line.frustumCulled = false;
    this.group.add(line);
    this.tracers.push({ line, life: 0.06 });
  }

  impact(p: THREE.Vector3, color = "#ffe9a8", size = 0.18) {
    const m = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
    m.position.copy(p);
    m.scale.setScalar(size);
    this.group.add(m);
    this.bursts.push({ mesh: m, life: 0.18, max: 0.18, grow: 2 });
  }

  muzzle(p: THREE.Vector3) {
    this.impact(p, "#ffd34d", 0.22);
  }

  explosion(p: THREE.Vector3, r: number) {
    const fire = new THREE.Mesh(this.ballGeo, new THREE.MeshBasicMaterial({ color: "#ffb02e", transparent: true }));
    fire.position.copy(p);
    fire.scale.setScalar(r * 0.3);
    this.group.add(fire);
    this.bursts.push({ mesh: fire, life: 0.5, max: 0.5, grow: r * 2.2 });
    const smoke = new THREE.Mesh(this.ballGeo, toon("#4a4a50").clone());
    (smoke.material as THREE.MeshStandardMaterial).transparent = true;
    smoke.position.copy(p).add(new THREE.Vector3(0, r * 0.3, 0));
    smoke.scale.setScalar(r * 0.4);
    this.group.add(smoke);
    this.bursts.push({ mesh: smoke, life: 1.6, max: 1.6, grow: r * 1.1 });
  }

  update(dt: number) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.group.remove(t.line);
        t.line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      const a = 1 - b.life / b.max;
      b.mesh.scale.addScalar(b.grow * dt);
      const mat = b.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 1 - a);
      b.mesh.position.y += dt * 2 * (b.max > 1 ? 3 : 0);
      if (b.life <= 0) {
        this.group.remove(b.mesh);
        mat.dispose();
        this.bursts.splice(i, 1);
      }
    }
  }
}

export type Projectile = {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  radius: number;
  damage: number;
  owner: string;
  weapon: string;
  life: number;
  homing: string | null;
  mesh: THREE.Object3D;
  /** true when this client is responsible for applying damage */
  authority: boolean;
  bullet: boolean;
  head: number;
};

export function projectileMesh(kind: "rocket" | "bullet" | "lava" | "cannon") {
  if (kind === "bullet") {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.6), new THREE.MeshBasicMaterial({ color: "#fff6b0" }));
    return m;
  }
  const g = new THREE.Group();
  if (kind === "rocket") {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 8), toon("#4d5a3a"));
    b.rotation.x = Math.PI / 2;
    g.add(b);
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffb02e" }));
    f.position.z = 0.55;
    g.add(f);
  } else {
    const c = kind === "lava" ? new THREE.MeshBasicMaterial({ color: "#ff6a1a" }) : toon("#222428");
    g.add(new THREE.Mesh(new THREE.SphereGeometry(kind === "lava" ? 0.9 : 0.45, 10, 8), c));
  }
  return g;
}
