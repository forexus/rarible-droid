'use strict';
// ============================================================================
// Rarible Droid Pinball — table geometry + physics
// Logical table space: 540 x 1040 (y grows downward). Ball radius 11.
// ============================================================================
const W = 540, H = 1040, BR = 11, GRAV = 850, TAU = Math.PI * 2;
const rad = (d) => d * Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);

const segs = [], circs = [], sensors = [], flippers = [], wallPaths = [], tgt = {};
function seg(x1, y1, x2, y2, o) {
  const s = Object.assign({ x1, y1, x2, y2, e: 0.3, w: 2.5 }, o || {});
  s.dx = x2 - x1; s.dy = y2 - y1; s.l2 = s.dx * s.dx + s.dy * s.dy;
  segs.push(s);
  if (s.id) { s.flash = 0; tgt[s.id] = s; }
  return s;
}
function wall(p, o) {
  for (let i = 0; i + 3 < p.length; i += 2) seg(p[i], p[i + 1], p[i + 2], p[i + 3], o);
  wallPaths.push({ p, o: o || {} });
}
function arcPts(cx, cy, r, a0, a1, n) {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = rad(a0 + (a1 - a0) * i / n); p.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  return p;
}
function post(x, y, r) { const c = { x, y, r, e: 0.45 }; circs.push(c); return c; }
function bumper(x, y, i) { const c = { x, y, r: 23, bump: 1, id: 'bump', i, flash: 0 }; circs.push(c); return c; }

function sensor(id, x0, y0, x1, y1) { sensors.push({ id, x0, y0, x1, y1 }); }
const MX = (x) => 490 - x; // mirror around the flipper centre line (x = 245)

// ---------------- outer shell ----------------
wall([20, 1045, 20, 785, 48, 746, 48, 740, 20, 640, 20, 270]);
wall(arcPts(270, 270, 250, 180, 360, 56));
wall([520, 270, 520, 1004, 478, 1004, 478, 300, 470, 300]);
wall([470, 300, 470, 640, 442, 740, 442, 746, 470, 785, 470, 1045]);
// one-way gate: balls leave the shooter lane, orbiting balls are turned down the Cliff Run
const GATE = seg(475, 300, 519, 250, { ow: [-0.751, -0.661], w: 1, gate: 1 });

// ---------------- orbit channel + bumper field shell ----------------
wall([62, 520, 62, 270]);
wall(arcPts(270, 270, 208, 180, 250, 18));
wall(arcPts(270, 270, 208, 290, 320, 8).concat([432, 300, 432, 520]));
post(199, 74.5, 4); post(341, 74.5, 4); post(62, 520, 5); post(432, 520, 5);
wall([246, 66, 246, 98]); wall([294, 66, 294, 98]);
post(246, 66, 3); post(246, 98, 3); post(294, 66, 3); post(294, 98, 3);

// ---------------- upper shots (left to right) ----------------
// Vault scoop: a pocket that opens downward
wall([62, 384, 114, 384, 114, 440, 120, 350]); post(114, 440, 4);
// field floor: left part feeds the return lane, right part feeds the exit lane
wall([62, 262, 120, 268, 176, 274]);
wall([220, 270, 274, 270, 300, 271, 356, 274, 384, 278]);
wall([120, 350, 120, 268]); wall([176, 350, 176, 274]); wall([220, 350, 220, 270]);
wall([274, 350, 274, 270]); wall([274, 350, 300, 350]); wall([300, 350, 300, 271]);
wall([356, 350, 356, 274]); wall([356, 350, 384, 350]); wall([384, 350, 384, 278]);
[120, 176, 220, 274, 300, 356, 384].forEach((x) => post(x, 350, 4));
seg(277, 353, 297, 353, { id: 'tA', e: 0.5 });
seg(359, 353, 381, 353, { id: 'tB', e: 0.5 });
// the Gas Gate: a bash toy that swings shut across the Ring lane
const BGATE = seg(225, 357, 269, 357, { id: 'gate', e: 0.55 }); BGATE.off = true;
seg(29.2, 670.5, 39, 705.5, { id: 'tSave', e: 0.5 });
seg(MX(29.2), 670.5, MX(39), 705.5, { id: 't2x', e: 0.5 });
const BUMPERS = [bumper(140, 168, 0), bumper(318, 152, 1), bumper(386, 206, 2)];

// ---------------- lower playfield ----------------
wall([98, 772, 98, 848, 146, 875]);
wall([MX(98), 772, MX(98), 848, MX(146), 875]);
seg(98, 772, 146, 875, { id: 'slingL', kick: 520, e: 0.2, kind: 'sling' });
seg(MX(98), 772, MX(146), 875, { id: 'slingR', kick: 520, e: 0.2, kind: 'sling' });
[[98, 772, 5], [146, 875, 5], [98, 848, 4]].forEach(([x, y, r]) => { post(x, y, r); post(MX(x), y, r); });
wall([56, 790, 56, 880, 110, 893, 150, 913]);
wall([MX(56), 790, MX(56), 880, MX(110), 893, MX(150), 913]);
post(56, 790, 5); post(MX(56), 790, 5);

// ---------------- flippers ----------------
function flipper(side, px, py, len, rest, up, r0, r1) {
  const f = { side, px, py, len, rest: rad(rest), up: rad(up), a: rad(rest), w: 0, on: false, r0, r1, su: 23, sd: 13 };
  flippers.push(f); return f;
}
const FLIP_DRAG = 0.0045, ASSIST = 45;
const FL = flipper('L', 158, 925, 72, 28, -30, 9, 5);
const FR = flipper('R', 332, 925, 72, 152, 210, 9, 5);
const FU = { on: false };

// ---------------- sensors ----------------
sensor('rampL', 122, 296, 174, 328); sensor('ring', 222, 296, 272, 328); sensor('rampR', 302, 296, 354, 328);
sensor('vault', 66, 392, 112, 432); sensor('sauc', 375, 487, 401, 513);
sensor('spinL', 22, 324, 60, 346); sensor('spinR', 434, 324, 470, 346);
sensor('orbitL', 22, 285, 60, 318); sensor('orbitR', 434, 285, 470, 318);
sensor('lane0', 201, 68, 244, 96); sensor('lane1', 248, 68, 292, 96); sensor('lane2', 296, 68, 339, 96);
sensor('inL', 58, 800, 96, 832); sensor('inR', MX(96), 800, MX(58), 832);
sensor('outL', 22, 836, 54, 870); sensor('outR', MX(54), 836, MX(22), 870);
sensor('launch', 478, 270, 522, 300);

// ---------------- scripted ramps ----------------
function mkPath(pts, ev, cruise, end, hold) {
  const P = [], n = pts.length;
  const g = (i) => pts[clamp(i, 0, n - 1)];
  for (let i = 0; i < n - 1; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let k = 0; k < 14; k++) {
      const t = k / 14, t2 = t * t, t3 = t2 * t;
      P.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
    }
  }
  P.push(pts[n - 1]);
  const L = [0];
  for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return { P, L, len: L[L.length - 1], ev, cruise, end, hold: hold || 0 };
}
const RING = { x: 247, y: 196, r: 44 };
const PATHS = {
  // both ramps arc over the bumper field and drop the ball into the orbit lane on their own side
  rampL: mkPath([[148, 318], [148, 256], [128, 214], [84, 206], [46, 238], [41, 296]], [0, 300], 520, 'rampLEnd'),
  rampR: mkPath([[328, 318], [328, 256], [350, 214], [402, 206], [444, 238], [451, 296]], [0, 300], 520, 'rampREnd'),
  // the Ring ramp: the ball is caught and held inside the Ring, then dropped into the bumper field
  ring: mkPath([[247, 318], [247, 262], [RING.x, RING.y]], [0, 140], 560, 'ringEnd', 1.25),
  kickL: mkPath([[38, 872], [38, 812], [48, 772], [76, 770]], [0, 150], 620, 'kickEnd'),
  kickR: mkPath([[MX(38), 872], [MX(38), 812], [MX(48), 772], [MX(76), 770]], [0, 150], 620, 'kickEnd'),
};
function pathAt(P, s, out) {
  let lo = 0, hi = P.L.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.L[m] <= s) lo = m; else hi = m; }
  const t = (s - P.L[lo]) / Math.max(1e-6, P.L[hi] - P.L[lo]);
  out.x = P.P[lo][0] + (P.P[hi][0] - P.P[lo][0]) * t; out.y = P.P[lo][1] + (P.P[hi][1] - P.P[lo][1]) * t;
}

// ---------------- dynamic state ----------------
let balls = [];
const events = [];
const spinners = { spinL: { x: 41, y: 335, v: 0, a: 0, acc: 0 }, spinR: { x: 451, y: 335, v: 0, a: 0, acc: 0 } };
const plunger = { charge: 0, held: false };
function emit(id, b, extra) { events.push({ id, b, x: extra }); }
function newBall(x, y, vx, vy) {
  const b = { x, y, vx: vx || 0, vy: vy || 0, path: null, hid: 0, still: 0, ins: {}, h: 0, auto: 0, age: 0, spin: 0 };
  balls.push(b); return b;
}
function inShooter(b) { return b.x > 478 && b.y > 300 && !b.path; }

function collideSeg(b, s) {
  let t = ((b.x - s.x1) * s.dx + (b.y - s.y1) * s.dy) / s.l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  let nx = b.x - (s.x1 + t * s.dx), ny = b.y - (s.y1 + t * s.dy);
  const R = BR + s.w, d2 = nx * nx + ny * ny;
  if (d2 >= R * R) return;
  const d = Math.sqrt(d2) || 1e-6; nx /= d; ny /= d;
  if (s.off) return;
  const vn = b.vx * nx + b.vy * ny;
  if (s.ow) { if (nx * s.ow[0] + ny * s.ow[1] <= 0.2 || vn >= 0) return; }
  b.x += nx * (R - d); b.y += ny * (R - d);
  if (vn >= 0) return;
  const imp = -vn, e = imp > 45 ? s.e : 0;
  b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
  if (imp > 45) { const tx = -ny, ty = nx, vt = b.vx * tx + b.vy * ty; b.vx -= tx * vt * 0.03; b.vy -= ty * vt * 0.03; }
  if (s.kick && imp > 70) { b.vx += nx * s.kick; b.vy += ny * s.kick; }
  if (s.id && imp > (s.kick ? 70 : 55)) { s.flash = 1; emit(s.id, b, imp); }
}
function collideCirc(b, c) {
  let nx = b.x - c.x, ny = b.y - c.y; const R = BR + c.r, d2 = nx * nx + ny * ny;
  if (d2 >= R * R) return;
  const d = Math.sqrt(d2) || 1e-6; nx /= d; ny /= d;
  b.x += nx * (R - d); b.y += ny * (R - d);
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return;
  const imp = -vn;
  if (c.core) {
    if (imp > 60) { const a = Math.atan2(ny, nx) + rnd(-0.7, 0.7), sp = Math.max(420, imp * 0.7); b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp; c.flash = 1; emit('core', b); }
    else { b.vx -= vn * nx; b.vy -= vn * ny; }
  } else if (c.bump && imp > 35) {
    const sp = Math.max(560, Math.min(900, imp * 0.6 + 480));
    const tx = -ny, ty = nx, vt = (b.vx * tx + b.vy * ty) * 0.5;
    b.vx = nx * sp + tx * vt; b.vy = ny * sp + ty * vt;
    c.flash = 1; emit('bump', b, c.i);
  } else {
    const e = imp > 45 ? c.e : 0;
    b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
  }
}
function moveFlipper(f, dt) {
  const target = f.on ? f.up : f.rest, diff = target - f.a;
  if (diff === 0) { f.w = 0; return; }
  const dir = diff > 0 ? 1 : -1, sp = f.on ? f.su : f.sd;
  let na = f.a + dir * sp * dt;
  if ((target - na) * dir <= 0) { na = target; f.w = 0; } else f.w = dir * sp;
  f.a = na;
}
function collideFlipper(b, f) {
  const c = Math.cos(f.a), s = Math.sin(f.a);
  let t = ((b.x - f.px) * c + (b.y - f.py) * s) / f.len;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = f.px + c * f.len * t, cy = f.py + s * f.len * t;
  let nx = b.x - cx, ny = b.y - cy;
  const R = BR + f.r0 + (f.r1 - f.r0) * t, d2 = nx * nx + ny * ny;
  if (d2 >= (R + 0.9) * (R + 0.9)) return;
  const d = Math.sqrt(d2) || 1e-6; nx /= d; ny /= d;
  const touching = d < R;
  if (touching) { b.x += nx * (R - d); b.y += ny * (R - d); }
  const sx = -f.w * (cy - f.py), sy = f.w * (cx - f.px);
  const vn = (b.vx - sx) * nx + (b.vy - sy) * ny;
  let hard = false;
  if (touching && vn < 0) {
    const imp = -vn, e = imp > 120 ? (f.w === 0 && imp < 500 ? 0.12 : 0.42) : 0;
    b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny; hard = imp > 120;
  } else if (!touching && Math.abs(vn) > 40) return;
  // rubber grip: firm on impacts, gentle rolling drag while the ball rides the flipper
  const tx = -ny, ty = nx, vt = (b.vx - sx) * tx + (b.vy - sy) * ty, k = hard ? 0.06 : FLIP_DRAG;
  b.vx -= tx * vt * k; b.vy -= ty * vt * k;
  b.onFlip = 2;
}
function physStep(dt) {
  for (const f of flippers) moveFlipper(f, dt);
  for (const b of balls) {
    if (b.path || b.hid > 0) continue;
    b.vy += GRAV * dt;
    const k = 1 - 0.12 * dt; b.vx *= k; b.vy *= k;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 2050) { b.vx *= 2050 / sp; b.vy *= 2050 / sp; }
    // gentle ramp assist: fast upward shots that are slightly off line drift toward the ramp mouth
    if (b.vy < -380 && b.y > 356 && b.y < 480) {
      const dl = 148 - b.x, dr = 328 - b.x;
      if (dl > -44 && dl < 44) b.vx += dl * ASSIST * dt; else if (dr > -44 && dr < 44) b.vx += dr * ASSIST * dt;
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    for (const f of flippers) collideFlipper(b, f);
    for (let i = 0; i < segs.length; i++) collideSeg(b, segs[i]);
    for (let i = 0; i < circs.length; i++) collideCirc(b, circs[i]);
  }
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
    const a = balls[i], b = balls[j];
    if (a.path || b.path || a.hid > 0 || b.hid > 0) continue;
    let nx = b.x - a.x, ny = b.y - a.y; const d2 = nx * nx + ny * ny;
    if (d2 >= 4 * BR * BR || d2 === 0) continue;
    const d = Math.sqrt(d2); nx /= d; ny /= d;
    const pen = (2 * BR - d) / 2; a.x -= nx * pen; a.y -= ny * pen; b.x += nx * pen; b.y += ny * pen;
    const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (vn < 0) { const j2 = -0.95 * vn; a.vx -= nx * j2; a.vy -= ny * j2; b.vx += nx * j2; b.vy += ny * j2; if (-vn > 150) emit('clack', a, -vn); }
  }
}
function startPath(b, name, speed) {
  const P = PATHS[name];
  b.path = { P, s: 0, v: clamp(speed || P.cruise, P.cruise * 0.8, 1100), name };
  b.vx = b.vy = 0;
}
const _pt = { x: 0, y: 0 };
// one fixed frame of 1/120 s
const FRAME = 1 / 120, SUB = 5;
function engineFrame() {
  for (let i = 0; i < SUB; i++) physStep(FRAME / SUB);
  const dt = FRAME;
  for (const s of segs) if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 5);
  for (const c of circs) if (c.flash > 0) c.flash = Math.max(0, c.flash - dt * 6);
  // spinners
  for (const k in spinners) { const sp = spinners[k];
    if (Math.abs(sp.v) > 0.5) {
      const turn = sp.v * dt; sp.a += turn * TAU; sp.acc += Math.abs(turn) * 2;
      while (sp.acc >= 1) { sp.acc -= 1; emit('spinTick', null, k); }
      sp.v *= Math.pow(0.5, dt / 0.85);
    } else if (sp.v !== 0) { sp.v = 0; sp.a = Math.round(sp.a / Math.PI) * Math.PI; } }
  for (let bi = balls.length - 1; bi >= 0; bi--) {
    const b = balls[bi];
    b.age += dt;
    if (b.hid > 0) {
      b.hid -= dt;
      if (b.hid <= 0) { b.x = b.ox; b.y = b.oy; b.vx = b.ovx; b.vy = b.ovy; sensors.forEach((s, i) => { if (b.x > s.x0 && b.x < s.x1 && b.y > s.y0 && b.y < s.y1) b.ins[i] = 1; }); emit('eject', b); }
      continue;
    }
    if (b.path) {
      const p = b.path, P = p.P;
      p.v += (P.cruise - p.v) * Math.min(1, dt * 2.2); p.s += p.v * dt;
      if (p.s >= P.len && P.hold && !(p.held >= P.hold)) {
        if (p.held === undefined) { p.held = 0; emit(P.end + 'Hold', b); }
        p.held += dt; const e = P.P[P.P.length - 1]; b.x = e[0] + rnd(-1.2, 1.2); b.y = e[1] + rnd(-1.2, 1.2); b.h = 1;
      } else if (p.s >= P.len) {
        const e = P.P[P.P.length - 1]; b.x = e[0]; b.y = e[1]; b.vx = P.ev[0]; b.vy = P.ev[1]; b.h = 0; b.path = null; b.ins = {};
        emit(P.end, b);
      } else { pathAt(P, p.s, _pt); b.x = _pt.x; b.y = _pt.y; b.h = Math.sin(Math.PI * p.s / P.len); }
      continue;
    }
    b.spin += Math.hypot(b.vx, b.vy) * dt / BR;
    if (b.onFlip > 0) b.onFlip--;
    // sensors (edge triggered)
    for (let i = 0; i < sensors.length; i++) {
      const s = sensors[i], inside = b.x > s.x0 && b.x < s.x1 && b.y > s.y0 && b.y < s.y1;
      if (inside && !b.ins[i]) { b.ins[i] = 1; emit(s.id, b); }
      else if (!inside && b.ins[i]) b.ins[i] = 0;
    }
    if (b.y > 1052 || b.x < -30 || b.x > W + 30 || b.y < -30 || !(b.x === b.x)) { balls.splice(bi, 1); emit('drain', b); continue; }
    // stuck-ball search: a ball that has not travelled for a while gets a kick
    const cradled = b.onFlip > 0 && (FL.on || FR.on);
    if (b.sx === undefined || Math.hypot(b.x - b.sx, b.y - b.sy) > 9 || inShooter(b) || cradled) { b.sx = b.x; b.sy = b.y; b.still = 0; }
    else if ((b.still += dt) > 3.5) { b.still = 0; b.vx = rnd(-220, 220); b.vy = -rnd(260, 420); emit('search', b); }
  }
}
