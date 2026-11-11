import * as THREE from 'three';

const _l = new THREE.Vector3();
const _q = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _o = new THREE.Vector3();
const _rd = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

let idCounter = 1;
export class Collider {
  constructor(obj, type, opts = {}) {
    this.id = idCounter++;
    this.obj = obj;
    this.type = type; // 'box' | 'cyl'
    this.half = opts.half ? opts.half.clone() : new THREE.Vector3(1, 1, 1);
    this.r = opts.r || 1;
    this.hh = opts.hh || 0.5;
    this.kind = opts.kind || 'solid'; // solid | hazard | bounce | bumper
    this.force = opts.force || 14;
    this.dynamic = !!opts.dynamic;
    this.enabled = true;
    this.conveyor = opts.conveyor || null; // world-space velocity added while standing
    this.climbable = opts.climbable !== false;
    this.data = opts.data || null; // arbitrary tag (door, tile ...)
    this.onStand = opts.onStand || null;
    this.onTouch = opts.onTouch || null;
    this.slippery = opts.slippery || 0;
    this.M = new THREE.Matrix4();
    this.Mprev = new THREE.Matrix4();
    this.inv = new THREE.Matrix4();
    this.center = new THREE.Vector3();
    this.radius = type === 'box' ? this.half.length() : Math.hypot(this.r, this.hh);
    this.refresh(true);
  }
  refresh(first) {
    this.obj.updateWorldMatrix(true, false);
    if (first) this.Mprev.copy(this.obj.matrixWorld);
    else this.Mprev.copy(this.M);
    this.M.copy(this.obj.matrixWorld);
    this.inv.copy(this.M).invert();
    this.center.setFromMatrixPosition(this.M);
  }
  // world-space velocity of a local point
  pointVel(local, dt, out) {
    _a.copy(local).applyMatrix4(this.M);
    _b.copy(local).applyMatrix4(this.Mprev);
    return out.subVectors(_a, _b).divideScalar(Math.max(dt, 1e-4));
  }
  topY(localPt) {
    // world Y of the top face above a local point (boxes and cylinders)
    _a.set(localPt.x, this.type === 'box' ? this.half.y : this.hh, localPt.z).applyMatrix4(this.M);
    return _a.y;
  }
  isUpright() {
    const e = this.M.elements;
    return e[5] > 0.97; // local Y axis mostly world-up
  }
}

export class World {
  constructor() { this.colliders = []; this.dynamic = []; this.balls = []; }
  add(c) {
    this.colliders.push(c);
    if (c.dynamic) this.dynamic.push(c);
    return c;
  }
  addBox(obj, sx, sy, sz, opts = {}) {
    return this.add(new Collider(obj, 'box', { ...opts, half: new THREE.Vector3(sx / 2, sy / 2, sz / 2) }));
  }
  addCyl(obj, r, h, opts = {}) {
    return this.add(new Collider(obj, 'cyl', { ...opts, r, hh: h / 2 }));
  }
  remove(c) {
    let i = this.colliders.indexOf(c); if (i >= 0) this.colliders.splice(i, 1);
    i = this.dynamic.indexOf(c); if (i >= 0) this.dynamic.splice(i, 1);
  }
  refreshDynamic() { for (const c of this.dynamic) c.refresh(false); }

  // Sphere overlap test. cb(collider, normalWorld, penetration, localContact)
  sphere(center, r, cb, filter) {
    const cols = this.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c.enabled) continue;
      const rr = r + c.radius;
      if (c.center.distanceToSquared(center) > rr * rr) continue;
      if (filter && !filter(c)) continue;
      _l.copy(center).applyMatrix4(c.inv);
      let pen, inside = false;
      if (c.type === 'box') {
        const h = c.half;
        _q.set(
          Math.max(-h.x, Math.min(h.x, _l.x)),
          Math.max(-h.y, Math.min(h.y, _l.y)),
          Math.max(-h.z, Math.min(h.z, _l.z))
        );
      } else {
        const rad = Math.hypot(_l.x, _l.z);
        const k = rad > c.r ? c.r / rad : 1;
        _q.set(_l.x * k, Math.max(-c.hh, Math.min(c.hh, _l.y)), _l.z * k);
      }
      _d.subVectors(_l, _q);
      const dist = _d.length();
      if (dist > r) continue;
      if (dist < 1e-5) {
        inside = true;
        if (c.type === 'box') {
          const h = c.half;
          const px = h.x - Math.abs(_l.x), py = h.y - Math.abs(_l.y), pz = h.z - Math.abs(_l.z);
          if (py <= px && py <= pz) { _n.set(0, Math.sign(_l.y) || 1, 0); pen = py + r; }
          else if (px <= pz) { _n.set(Math.sign(_l.x) || 1, 0, 0); pen = px + r; }
          else { _n.set(0, 0, Math.sign(_l.z) || 1); pen = pz + r; }
        } else {
          const rad = Math.hypot(_l.x, _l.z);
          const ps = c.r - rad, pt = c.hh - Math.abs(_l.y);
          if (pt < ps) { _n.set(0, Math.sign(_l.y) || 1, 0); pen = pt + r; }
          else { _n.set(_l.x / (rad || 1), 0, _l.z / (rad || 1)); if (!rad) _n.set(1, 0, 0); pen = ps + r; }
        }
      } else {
        _n.copy(_d).divideScalar(dist);
        pen = r - dist;
      }
      _n.transformDirection(c.M);
      cb(c, _n, pen, _q, inside);
    }
  }

  // Ray cast; returns nearest hit {t, c, n, p} or null
  ray(origin, dir, maxDist, filter) {
    let best = null, bestT = maxDist;
    const cols = this.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c.enabled) continue;
      if (filter && !filter(c)) continue;
      // bounding sphere reject
      _a.subVectors(c.center, origin);
      const proj = _a.dot(dir);
      if (proj < -c.radius || proj > bestT + c.radius) continue;
      const d2 = _a.lengthSq() - proj * proj;
      if (d2 > c.radius * c.radius) continue;
      _o.copy(origin).applyMatrix4(c.inv);
      _rd.copy(dir).transformDirection(c.inv);
      let t = Infinity; const nl = new THREE.Vector3();
      if (c.type === 'box') {
        const h = c.half;
        let tmin = -Infinity, tmax = Infinity, axis = -1, sgn = 1;
        for (let k = 0; k < 3; k++) {
          const o = _o.getComponent(k), d = _rd.getComponent(k), hk = h.getComponent(k);
          if (Math.abs(d) < 1e-9) { if (o < -hk || o > hk) { tmin = Infinity; break; } continue; }
          let t1 = (-hk - o) / d, t2 = (hk - o) / d, s = -1;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
          if (t1 > tmin) { tmin = t1; axis = k; sgn = s; }
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) { tmin = Infinity; break; }
        }
        if (tmin !== Infinity && tmax >= 0 && tmin >= 0) {
          t = tmin; nl.set(0, 0, 0); if (axis >= 0) nl.setComponent(axis, sgn);
        }
      } else {
        const R = c.r, hh = c.hh;
        if (Math.abs(_rd.y) > 1e-9) {
          for (const y of [hh, -hh]) {
            const tc = (y - _o.y) / _rd.y;
            if (tc >= 0 && tc < t) {
              const px = _o.x + _rd.x * tc, pz = _o.z + _rd.z * tc;
              if (px * px + pz * pz <= R * R) { t = tc; nl.set(0, Math.sign(y), 0); }
            }
          }
        }
        const A = _rd.x * _rd.x + _rd.z * _rd.z;
        if (A > 1e-9) {
          const B = 2 * (_o.x * _rd.x + _o.z * _rd.z);
          const C = _o.x * _o.x + _o.z * _o.z - R * R;
          const disc = B * B - 4 * A * C;
          if (disc >= 0) {
            const ts = (-B - Math.sqrt(disc)) / (2 * A);
            if (ts >= 0 && ts < t) {
              const py = _o.y + _rd.y * ts;
              if (Math.abs(py) <= hh) { t = ts; nl.set(_o.x + _rd.x * ts, 0, _o.z + _rd.z * ts).normalize(); }
            }
          }
        }
      }
      if (t < bestT) {
        bestT = t;
        best = { t, c, n: nl.transformDirection(c.M), p: origin.clone().addScaledVector(dir, t) };
      }
    }
    return best;
  }

  groundBelow(x, y, z, maxDrop = 30, filter) {
    _a.set(x, y, z); _b.set(0, -1, 0);
    return this.ray(_a, _b, maxDrop, filter);
  }
}

// Dynamic rolling balls (hazards / team ball)
export class Ball {
  constructor(mesh, r, opts = {}) {
    this.mesh = mesh; this.r = r;
    this.pos = mesh.position;
    this.vel = new THREE.Vector3();
    this.mass = opts.mass || 3;
    this.kind = opts.kind || 'hazard';
    this.alive = true;
    this.bounce = opts.bounce ?? 0.35;
    this.gravity = opts.gravity ?? 26;
    this.drag = opts.drag ?? 0.15;
    this.lastHit = null;
    this.grounded = false;
  }
  step(world, dt) {
    this.vel.y -= this.gravity * dt;
    this.pos.addScaledVector(this.vel, dt);
    this.grounded = false;
    world.sphere(this.pos, this.r, (c, n, pen) => {
      if (c.kind === 'hazard' && this.kind !== 'push') return;
      this.pos.addScaledVector(n, pen);
      const vn = this.vel.dot(n);
      if (vn < 0) this.vel.addScaledVector(n, -vn * (1 + this.bounce));
      if (n.y > 0.5) this.grounded = true;
      if (c.kind === 'bumper') this.vel.addScaledVector(n, 6);
    });
    const f = Math.exp(-this.drag * dt * (this.grounded ? 1 : 0.2));
    this.vel.x *= f; this.vel.z *= f;
    // roll visual
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.01) {
      _a.set(this.vel.z, 0, -this.vel.x).normalize();
      this.mesh.rotateOnWorldAxis(_a, (sp * dt) / this.r);
    }
  }
}
