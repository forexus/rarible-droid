// Rarible Point: nine holes on a headland. Every hole is built from its plan below: ground heights on a half-metre grid,
// distances to the edge of every surface (so edges are sharp at any zoom), trees, hazards and flags.
import { SURF, SURF_BY_ID, PIN_H, YD } from './physics.js';

export const W = 320, L = 640, X0 = -160, Z0 = -560, ST = 0.5, NX = W / ST + 1, NZ = L / ST + 1;
export const SEA = 0;

// path: [x, z, half width of the fairway, height]; the first point is the tee, the last the green.
// green: size, turn, slope (rise per metre to the right / towards the back), bumps [dx, dz, height, radius].
// bunkers: [x, z, size, stretch, turn, depth]. lakes: { y, pts }. sea: side with the shoreline as [along, across].
// sun: where the sun stands, degrees clockwise from straight ahead.
export const HOLES = [
  { n: 1, name: 'OPENING BELL', par: 4, sun: 62, wood: 'pine', bank: 5, relief: 2.2,
    path: [[0, 0, 0, 24], [2, -120, 17, 21], [14, -230, 18, 19], [38, -355, 13, 22]], fw: [74, 326],
    green: { rx: 15, rz: 17, rot: 0.3, slope: [0.004, 0.018], bumps: [[-6, -5, 0.22, 7], [7, 6, -0.12, 6]], lift: 0.9 },
    pins: [[-5, 6], [6, -6], [-6, -7], [4, 7]],
    bunkers: [[37, -216, 8, 1.5, 0.4, 1.3], [44, -233, 6, 1.3, 1.1, 1.2], [-14, -246, 7, 1.7, 0.2, 1.1], [19, -347, 6.5, 1.6, 1.3, 1.5], [57, -360, 6, 1.7, 1.4, 1.5], [45, -334, 4.5, 1.4, 0, 1.3]],
    sea: [{ side: 'R', cw: 12, pts: [[200, 260], [0, 240], [-200, 215], [-400, 230], [-700, 260]] }], cart: 1, tip: 'A gentle bend to the right. Left centre of the fairway opens up the green.' },
  { n: 2, name: 'PINE CATHEDRAL', par: 5, sun: -68, wood: 'pine', bank: 8, relief: 3, dense: 1.3,
    path: [[0, 0, 0, 24], [-6, -150, 17, 20], [10, -300, 16, 22], [-14, -400, 13, 25], [-30, -481, 11, 28]], fw: [80, 452],
    green: { rx: 14, rz: 19, rot: -0.35, slope: [-0.006, 0.02], bumps: [[0, -9, 0.3, 8], [5, 5, -0.15, 6]], lift: 1.1 },
    pins: [[-4, 9], [4, -10], [-5, -2], [5, 5]],
    bunkers: [[20, -214, 7, 1.5, 0.5, 1.2], [-24, -238, 7.5, 1.4, -0.4, 1.3], [28, -338, 6, 1.6, 0.8, 1.2], [-11, -474, 6, 1.8, 1.4, 1.6], [-49, -486, 5.5, 1.7, 1.3, 1.6], [-32, -455, 5, 1.6, 0.1, 1.4]],
    lakes: [{ y: 21.2, pts: [[-58, -398], [-40, -392], [-33, -410], [-35, -432], [-44, -448], [-62, -446], [-74, -425], [-70, -405]] }], cart: -1, tip: 'Three good shots, or two brave ones past the pond on the left.' },
  { n: 3, name: 'MIRROR LAKE', par: 3, sun: 128, wood: 'mixed', bank: 7, relief: 2,
    path: [[0, 0, 0, 23], [0, -60, 9, 17], [0, -154, 14, 17.5]], fw: [134, 146],
    green: { rx: 18, rz: 13, rot: 0.12, slope: [0.007, 0.02], bumps: [[8, -3, 0.25, 7], [-8, 2, -0.1, 7]], lift: 0.6 },
    pins: [[-9, 1], [9, -2], [0, 4], [3, -5]],
    bunkers: [[-23, -151, 6, 1.6, 1.4, 1.5], [22, -160, 6, 1.5, 1.2, 1.5], [2, -174, 6, 2, 0.05, 1.3]],
    lakes: [{ y: 15.2, pts: [[-46, -40], [-18, -32], [14, -34], [44, -44], [60, -70], [58, -104], [40, -128], [20, -136], [0, -135], [-20, -137], [-40, -124], [-60, -100], [-62, -66]] }], cart: 1, tip: 'All carry over the lake. The bank in front feeds short balls back into the water.' },
  { n: 4, name: 'LIGHTHOUSE BEND', par: 4, sun: -50, wood: 'cypress', bank: 3, relief: 1.8, light: [-104, -452],
    path: [[0, 0, 0, 19], [12, -130, 16, 16], [4, -235, 17, 15], [-38, -380, 12, 17]], fw: [78, 350],
    green: { rx: 14, rz: 16, rot: 0.5, slope: [-0.01, 0.015], bumps: [[-5, -6, 0.2, 7], [5, 0, 0.14, 5]], lift: 0.8 },
    pins: [[-6, 2], [5, -7], [6, 5], [-3, -6]],
    bunkers: [[33, -196, 7, 1.6, 0.2, 1.2], [30, -232, 8, 1.4, -0.3, 1.3], [-17, -374, 6.5, 1.5, 1.2, 1.5], [-26, -400, 5.5, 1.7, 0.6, 1.4], [-20, -352, 5, 1.4, 0.4, 1.3]],
    sea: [{ side: 'L', cw: 9, pts: [[260, -80], [60, -56], [0, -44], [-90, -36], [-170, -34], [-240, -46], [-310, -68], [-380, -84], [-450, -128], [-560, -160], [-760, -190]] }], cart: 1, tip: 'The more sea you carry, the shorter the way home.' },
  { n: 5, name: 'SHORT FUSE', par: 4, sun: 98, wood: 'mixed', bank: 4, relief: 2.6,
    path: [[0, 0, 0, 27], [-14, -140, 14, 19], [6, -290, 13, 17]], fw: [92, 262],
    green: { rx: 15, rz: 14, rot: 0, slope: [0.004, 0.02], bumps: [[0, 3, 0.18, 6], [-8, -5, 0.2, 6]], lift: 1.2 },
    pins: [[-7, 4], [7, 4], [0, -7], [8, -5]],
    bunkers: [[10, -168, 8, 1.3, 0.6, 1.4], [-36, -176, 7, 1.5, 0.2, 1.3], [16, -212, 7.5, 1.4, -0.4, 1.4], [-22, -226, 6, 1.4, 0.9, 1.3], [2, -238, 5.5, 1.5, 0.1, 1.3], [-14, -286, 6, 1.7, 1.4, 1.7], [26, -292, 6, 1.6, 1.5, 1.7], [7, -266, 5, 1.8, 0.05, 1.6], [6, -312, 5, 2, 0, 1.4]],
    sea: [{ side: 'B', cw: 14, pts: [[-400, -470], [-150, -452], [0, -440], [150, -455], [400, -480]] }], cart: -1, tip: 'The green is in reach from the tee. So are nine bunkers.' },
  { n: 6, name: 'ISLAND KEY', par: 3, sun: 150, wood: 'palm', bank: 3, relief: 1.2,
    path: [[0, 0, 0, 10], [0, -40, 6, 6], [0, -139, 14, 5.2]], fw: [120, 128],
    green: { rx: 15, rz: 13, rot: 0.2, slope: [-0.005, 0.016], bumps: [[6, -4, 0.2, 6], [-7, 3, 0.12, 6]], lift: 0.5 },
    pins: [[-7, 2], [6, -4], [1, 5], [-3, -6]],
    bunkers: [[-14, -125, 4.5, 1.7, 0.5, 1.0], [17, -146, 4.2, 1.6, 1.2, 1.0]],
    lakes: [{ y: 2.6, pts: [[-70, -34], [-30, -26], [10, -24], [46, -30], [78, -52], [96, -100], [94, -160], [70, -204], [24, -222], [-30, -220], [-74, -200], [-98, -150], [-94, -84]], island: [[-22, -122], [-6, -117], [12, -118], [23, -128], [25, -144], [17, -156], [0, -161], [-16, -158], [-25, -144]] }],
    sea: [{ side: 'B', cw: 26, beach: 1, pts: [[-400, -330], [-150, -300], [0, -290], [150, -305], [400, -340]] }], cart: 1, tip: 'Take enough club. Long is wet, short is wet, left and right are wet.' },
  { n: 7, name: 'CLIFFHANGER', par: 5, sun: 74, wood: 'cypress', bank: 4, relief: 2.4,
    path: [[0, 0, 0, 25], [-10, -170, 17, 21], [8, -330, 16, 19], [30, -499, 12, 20]], fw: [84, 470],
    green: { rx: 15, rz: 18, rot: -0.2, slope: [0.008, 0.018], bumps: [[-5, 6, 0.2, 7], [6, -7, 0.16, 6]], lift: 0.8 },
    pins: [[-5, 8], [6, 2], [-6, -8], [5, -9]],
    bunkers: [[-34, -212, 8, 1.5, 0.3, 1.3], [-30, -240, 6.5, 1.5, -0.2, 1.2], [-14, -362, 7, 1.6, 0.4, 1.3], [12, -492, 6.5, 1.7, 1.3, 1.6], [16, -516, 5, 1.6, 0.7, 1.5], [20, -470, 5, 1.7, 0.2, 1.3]],
    sea: [{ side: 'R', cw: 9, pts: [[260, 90], [60, 60], [0, 48], [-90, 40], [-170, 34], [-250, 44], [-330, 50], [-420, 58], [-500, 62], [-580, 72], [-800, 130]] }], cart: -1, tip: 'The cliff runs all the way down the right. Aim left and let the wind bring it back.' },
  { n: 8, name: 'HARD FORK', par: 4, sun: -112, wood: 'mixed', bank: 7, relief: 3,
    path: [[0, 0, 0, 19], [-8, -150, 16, 18], [10, -270, 15, 24], [6, -409, 12, 33]], fw: [80, 380],
    green: { rx: 14, rz: 18, rot: 0.1, slope: [-0.004, 0.024], bumps: [[0, -8, 0.35, 9], [-6, 7, 0.1, 5]], lift: 1.2 },
    pins: [[-5, 8], [5, 7], [-5, -9], [5, -9]],
    bunkers: [[14, -218, 7.5, 1.5, 0.4, 1.4], [-20, -244, 7, 1.5, -0.3, 1.3], [-13, -400, 6.5, 1.8, 1.3, 1.9], [25, -404, 6, 1.7, 1.6, 1.8], [-4, -372, 5.5, 1.7, 0.3, 1.5]],
    cart: 1, tip: 'The longest walk on the course, and all of it uphill. Take one more club to the green.' },
  { n: 9, name: 'HOME TURF', par: 4, sun: 118, wood: 'mixed', bank: 5, relief: 2, house: [-26, -436],
    path: [[0, 0, 0, 28], [8, -130, 17, 20], [-10, -250, 16, 18], [-34, -366, 13, 18.4]], fw: [80, 338],
    green: { rx: 17, rz: 16, rot: 0.4, slope: [0.008, 0.018], bumps: [[-7, -5, 0.28, 8], [7, 4, -0.1, 6]], lift: 0.9 },
    pins: [[-7, 6], [8, -2], [-7, -6], [5, 7]],
    bunkers: [[30, -206, 7.5, 1.5, 0.2, 1.3], [-34, -232, 7, 1.6, -0.3, 1.3], [-54, -360, 6.5, 1.8, 1.4, 1.6], [-46, -384, 5.5, 1.6, 0.8, 1.5]],
    lakes: [{ y: 15.4, pts: [[8, -276], [26, -270], [46, -282], [56, -306], [54, -340], [40, -368], [16, -384], [-4, -380], [-12, -366], [-10, -348], [2, -322], [2, -296]] }], cart: -1, tip: 'Water guards the whole right side of the green. The clubhouse is watching.' },
];
for (const h of HOLES) { let d = 0; for (let i = 1; i < h.path.length; i++) d += Math.hypot(h.path[i][0] - h.path[i - 1][0], h.path[i][1] - h.path[i - 1][1]); h.len = d; h.yards = Math.round(d / YD); }
export const COURSE_PAR = HOLES.reduce((s, h) => s + h.par, 0);

// ---- helpers ----
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hash(ix, iz) { let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** Smooth value noise, -1..1. */
export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export const fbm = (x, z, o = 4) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * noise(x, z); n += a; x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; a *= 0.5; } return s / n; };

/** Closed organic outline: an ellipse with a few lobes. */
function blob(cx, cz, rx, rz, rot, seed, wob = 0.13, n = 44) {
  const p = [], c = Math.cos(rot), s = Math.sin(rot), a1 = hash(seed, 1) * 6.28, a2 = hash(seed, 2) * 6.28, a3 = hash(seed, 3) * 6.28;
  for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, k = 1 + wob * (0.75 * Math.sin(2 * t + a1) + 0.6 * Math.sin(3 * t + a2) + 0.3 * Math.sin(5 * t + a3)), x = Math.cos(t) * rx * k, z = Math.sin(t) * rz * k; p.push([cx + x * c - z * s, cz + x * s + z * c]); }
  return p;
}
/** Rounds a hand-drawn outline (closed Catmull-Rom). */
function roundPoly(pts, k = 6) {
  const o = [], n = pts.length;
  for (let i = 0; i < n; i++) { const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], d = pts[(i + 2) % n]; for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t; o.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); } }
  return o;
}
/** Signed distance to an outline, negative inside. */
function polyDist(p, x, z) {
  let d = 1e18, s = 1;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const ax = p[i][0], az = p[i][1], ex = p[j][0] - ax, ez = p[j][1] - az, wx = x - ax, wz = z - az, t = clamp((wx * ex + wz * ez) / (ex * ex + ez * ez), 0, 1), bx = wx - ex * t, bz = wz - ez * t, q = bx * bx + bz * bz;
    if (q < d) d = q;
    const c1 = z >= az, c2 = z < p[j][1], c3 = ex * wz > ez * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
/** Smooth curve through the plan points, sampled every few metres: [x, z, width, height, distance]. */
function spline(P, step = 4) {
  const out = []; let dist = 0, last = null;
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)], n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let j = 0; j < n + (i === P.length - 2 ? 1 : 0); j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t, q = [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)), u = t * t * (3 - 2 * t);
      if (last) dist += Math.hypot(q[0] - last[0], q[1] - last[1]); last = q; out.push([q[0], q[1], mix(b[2], c[2], u), mix(b[3], c[3], u), dist]);
    }
  }
  return out;
}
function interp(pts, v) { // pts sorted by falling or rising first value
  const up = pts[pts.length - 1][0] > pts[0][0]; let i = 0; while (i < pts.length - 2 && (up ? v > pts[i + 1][0] : v < pts[i + 1][0])) i++;
  const t = clamp((v - pts[i][0]) / (pts[i + 1][0] - pts[i][0]), 0, 1), u = t * t * (3 - 2 * t); return mix(pts[i][1], pts[i + 1][1], u);
}

// ---- trees ----
// h: height, cr: crown radius, cy / ch: middle and half height of the crown, trunkH, tr: trunk radius, dens: how thick the crown is
export const SPECIES = {
  pine:    { h: 19, cr: 3.7, cy: 0.62, ch: 0.40, trunk: 0.34, tr: 0.28, dens: 0.42 },
  pine2:   { h: 15, cr: 4.6, cy: 0.70, ch: 0.30, trunk: 0.46, tr: 0.27, dens: 0.40 },
  oak:     { h: 12, cr: 6.0, cy: 0.60, ch: 0.42, trunk: 0.24, tr: 0.38, dens: 0.40 },
  cypress: { h: 10.5, cr: 5.6, cy: 0.70, ch: 0.30, trunk: 0.40, tr: 0.36, dens: 0.46 },
  birch:   { h: 13, cr: 3.2, cy: 0.62, ch: 0.38, trunk: 0.28, tr: 0.15, dens: 0.30 },
  palm:    { h: 11, cr: 3.2, cy: 0.88, ch: 0.14, trunk: 0.82, tr: 0.19, dens: 0.25 },
  bush:    { h: 1.7, cr: 1.3, cy: 0.5, ch: 0.5, trunk: 0.05, tr: 0.05, dens: 1.1 },
};
const WOODS = { pine: [['pine', 0.62], ['pine2', 0.9], ['oak', 1]], mixed: [['oak', 0.42], ['pine2', 0.62], ['birch', 0.82], ['pine', 1]], cypress: [['cypress', 0.72], ['pine2', 1]], palm: [['palm', 0.7], ['oak', 0.85], ['pine2', 1]] };

export class Hole {
  constructor(index, opts = {}) {
    const d = this.def = HOLES[index]; this.index = index; this.n = d.n; this.par = d.par; this.name = d.name;
    this.back = !!opts.back;                                             // the second loop of 18 is played from the back tees
    this.line = spline(d.path); this.gx = d.path[d.path.length - 1][0]; this.gz = d.path[d.path.length - 1][1];
    const p1 = this.line[Math.min(6, this.line.length - 1)]; this.teeDir = Math.atan2(p1[0], -p1[1]);
    this.tee = { x: 0, z: this.back ? 12 : 0 };
    const pin = d.pins[(opts.pin || 0) % d.pins.length], g = d.green, c = Math.cos(0), s = 0; this.pin = { x: this.gx + pin[0] * c - pin[1] * s, z: this.gz + pin[1], y: 0 };
    this.len = d.len + (this.back ? 12 : 0); this.yards = Math.round(this.len / YD);
    this.obR = d.ob || 64; this.fast = opts.fast || 1; this.pinIn = true;
    this.shapes(); this.build(); this.plant();
    this.pin.y = this.h(this.pin.x, this.pin.z);
  }

  shapes() {
    const d = this.def, g = d.green;
    this.greenPoly = blob(this.gx, this.gz, g.rx, g.rz, g.rot, d.n * 7 + 3, 0.09, 56);
    this.bunkers = d.bunkers.map((b, i) => ({ x: b[0], z: b[1], r: b[2], depth: b[5], poly: blob(b[0], b[1], b[2], b[2] / b[3], b[4], d.n * 31 + i * 5, 0.2, 44) }));
    this.lakes = (d.lakes || []).map((l) => ({ y: l.y, poly: roundPoly(l.pts), island: l.island ? roundPoly(l.island) : null }));
    // a cart path swings along one side of the hole
    const side = d.cart || 1, P = []; for (let i = 0; i < this.line.length; i += 9) { const q = this.line[i], n = this.line[Math.min(i + 1, this.line.length - 1)], m = this.line[Math.max(i - 1, 0)], a = Math.atan2(n[0] - m[0], -(n[1] - m[1])), ca = Math.cos(a) * side, sa = Math.sin(a) * side; let off = q[2] + 15 + 4 * Math.sin(i * 0.23 + d.n); for (let k = 0; k < 14; k++) { const X = q[0] + ca * off, Z = q[1] + sa * off; if (!d.bunkers.some((b) => Math.hypot(b[0] - X, b[1] - Z) < b[2] + 7) && Math.hypot(X - this.gx, Z - this.gz) > g.rx + 15) break; off += 1.6; } P.push([q[0] + ca * off, q[1] + sa * off, 1.15, 0]); }
    P.unshift([8 * side, 20, 1.15, 0]);
    this.cart = spline(P, 3).filter((q) => this.lakeDist(q[0], q[1]) > 4 && this.seaDist(q[0], q[1]) > 14);
  }
  lakeDist(x, z) { let v = 1e3; for (const l of this.lakes) { let q = polyDist(l.poly, x, z); if (l.island) q = Math.max(q, -polyDist(l.island, x, z)); v = Math.min(v, q); } return v; }
  /** Distance to the shoreline, positive on land. */
  seaDist(x, z) {
    let v = 1e3; this.seaCw = 10; this.seaBeach = 0;
    for (const s of this.def.sea || []) {
      const along = s.side === 'B' ? x : z, wob = 5 * noise(along * 0.045 + 7, this.n) + 2.2 * noise(along * 0.16, this.n + 5) + 14 * noise(along * 0.008 + 3, this.n + 9) * smooth(200, 900, Math.abs(along + 200)), c = interp(s.pts, along) + wob;
      const q = (s.side === 'R' ? c - x : s.side === 'L' ? x - c : z - c) * 0.96; if (q < v) { v = q; this.seaCw = s.cw; this.seaBeach = s.beach || 0; }
    }
    return v;
  }

  /** The lie of the land before anything is dug or built: works far beyond the hole too, for the hills around it. */
  base(x, z) {
    const d = this.def, S = this.line; let sw = 0, se = 0, dm = 1e9;
    for (let i = 0; i < S.length; i += 2) { const dx = x - S[i][0], dz = z - S[i][1], q = dx * dx + dz * dz, w = 1 / ((q + 220) * (q + 220)); sw += w; se += w * S[i][3]; if (q < dm) dm = q; }
    dm = Math.sqrt(dm); const e = se / sw, k = smooth(12, 75, dm), far = Math.max(0, dm - 140);
    let h = e + 0.55 * noise(x * 0.028 + d.n * 3.1, z * 0.028) * (0.35 + 0.65 * smooth(4, 30, dm)) + 0.16 * noise(x * 0.075, z * 0.075 + d.n) + k * (d.relief * fbm(x * 0.013 + d.n * 11, z * 0.013, 3) + d.bank * 0.5 * (0.6 + noise(x * 0.009 - d.n * 5, z * 0.009)));
    // hills on the horizon, inland only
    if (far > 0) { const r = 1 - Math.abs(noise(x * 0.0021 + d.n, z * 0.0021 - 4)); h += Math.min(far, 900) * 0.02 * (1 + fbm(x * 0.004, z * 0.004 + d.n, 3)) + Math.pow(smooth(250, 1500, far), 1.3) * (60 + 190 * r * r * (0.7 + 0.5 * fbm(x * 0.0042, z * 0.0042, 4))); }
    return h;
  }
  /** Land meets sea: cliffs or a beach. */
  shore(h, x, z, ds) {
    const cw = this.seaCw;
    if (ds >= cw * 2.2) return h;
    if (ds < 0) return SEA - Math.min(9, 0.4 - ds * (this.seaBeach ? 0.09 : 0.45));
    if (this.seaBeach) { const t = smooth(0, cw * 2.2, ds); return mix(SEA - 0.4 + ds * 0.075, h, t * t); }
    const jag = 0.22 * noise(x * 0.21, z * 0.21) + 0.12 * noise(x * 0.6, z * 0.6), t = clamp(ds / cw + jag * (1 - ds / (cw * 2.2)), 0, 1), step = Math.pow(t, 0.62) * (1 - 0.12 * Math.max(0, Math.sin(t * 15))), lip = h - 0.9 * Math.exp(-Math.max(0, ds - cw) / 5);
    return ds >= cw ? mix(SEA - 0.4 + (lip - SEA + 0.4) * step, lip, smooth(cw, cw * 1.25, ds)) : SEA - 0.4 + (lip - SEA + 0.4) * step;
  }
  farHeight(x, z) { const ds = this.seaDist(x, z); let h = this.base(x, z); if (ds < 900) { const k = smooth(20, 900, ds); h = Math.min(h, 24 + 6 * noise(x * 0.01, z * 0.01) + k * k * 260); } return this.shore(h, x, z, ds); }

  greenH(x, z) { const g = this.def.green, dx = x - this.gx, dz = z - this.gz; let h = this.g0 + g.slope[0] * dx - g.slope[1] * dz; for (const b of g.bumps) { const ax = dx - b[0], az = dz - b[1]; h += b[2] * Math.exp(-(ax * ax + az * az) / (b[3] * b[3])); } return h; }

  build() {
    const n = NX * NZ, d = this.def, S = this.line, F = () => new Float32Array(n);
    const H = this.H = F(), gD = this.gD = F(), bD = this.bD = F(), fD = this.fD = F(), wD = this.wD = F(), tD = this.tD = F(), cD = this.cD = F(), pD = this.pD = F(), sD = this.sD = F();
    gD.fill(60); bD.fill(60); tD.fill(60); cD.fill(60); wD.fill(200); sD.fill(200);
    // slow-changing things on a coarse grid, blown up smoothly
    const CS = 4, cx = Math.round(W / CS) + 1, cz = Math.round(L / CS) + 1, A = new Float32Array(cx * cz), B = new Float32Array(cx * cz), C = new Float32Array(cx * cz);
    for (let j = 0; j < cz; j++) for (let i = 0; i < cx; i++) {
      const x = X0 + i * CS, z = Z0 + j * CS, o = j * cx + i; A[o] = this.base(x, z);
      let f = 1e9, p = 1e9;
      for (let k = 0; k < S.length - 1; k++) {
        const a = S[k], b = S[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez), 0, 1), q = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t); if (q < p) p = q;
        const s = a[4] + (b[4] - a[4]) * t; if (s > d.fw[0] && s < d.fw[1]) { const w = mix(a[2], b[2], t) * (1 + 0.17 * Math.sin(s * 0.031 + d.n * 2) + 0.07 * Math.sin(s * 0.083 + d.n * 5)) * smooth(d.fw[0] - 6, d.fw[0] + 26, s) ; if (q - w < f) f = q - w; }
      }
      B[o] = Math.min(f, 90); C[o] = p;
    }
    this.upsample(A, cx, cz, CS, H); this.upsample(B, cx, cz, CS, fD); this.upsample(C, cx, cz, CS, pD);
    for (let o = 0, j = 0; j < NZ; j++) for (let i = 0; i < NX; i++, o++) fD[o] += 0.7 * noise(i * 0.045, j * 0.045);
    const each = (x0, x1, z0, z1, fn) => { const i0 = Math.max(0, Math.floor((x0 - X0) / ST)), i1 = Math.min(NX - 1, Math.ceil((x1 - X0) / ST)), j0 = Math.max(0, Math.floor((z0 - Z0) / ST)), j1 = Math.min(NZ - 1, Math.ceil((z1 - Z0) / ST)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * NX + i, X0 + i * ST, Z0 + j * ST); };
    const box = (P, m, fn) => { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of P) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); e = Math.max(e, p[1]); } each(a - m, b + m, c - m, e + m, fn); };

    // the sea
    if (d.sea) for (let j = 0, o = 0; j < NZ; j++) for (let i = 0; i < NX; i++, o++) {
      const x = X0 + i * ST, z = Z0 + j * ST; let rough = 1e9; for (const s of d.sea) { const c = interpFast(s.pts, s.side === 'B' ? x : z); rough = Math.min(rough, s.side === 'R' ? c - x : s.side === 'L' ? x - c : z - c); }
      if (rough > 90) continue; const ds = this.seaDist(x, z); sD[o] = ds; if (ds < this.seaCw * 2.2) H[o] = this.shore(H[o], x, z, ds); wD[o] = ds;
    }
    // the tee boxes: three flat decks
    this.tees = [[0, 12], [0, 0], [-0.5, -13]]; const rd = this.teeDir * 0.6;
    for (const [tx, tz] of this.tees) {
      const c = Math.cos(rd), s = Math.sin(rd), lvl = this.at(H, tx, tz) + 0.55;
      each(tx - 16, tx + 16, tz - 16, tz + 16, (o, x, z) => { const dx = (x - tx) * c + (z - tz) * s, dz = -(x - tx) * s + (z - tz) * c, qx = Math.abs(dx) - 3.1, qz = Math.abs(dz) - 3.9, q = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 0.9; if (q < tD[o]) tD[o] = q; H[o] = mix(lvl, H[o], smooth(0.4, 5.5, q)); });
    }
    // the green on its pad, with mounds behind and beside it
    this.g0 = this.at(H, this.gx, this.gz) + d.green.lift;
    for (const l of this.lakes) if (this.g0 < l.y + 1.2 && l.island) this.g0 = l.y + 2.1;
    box(this.greenPoly, 26, (o, x, z) => {
      const q = polyDist(this.greenPoly, x, z); gD[o] = q; const ang = Math.atan2(z - this.gz, x - this.gx), back = clamp(-(z - this.gz) / 14 + 0.35, 0, 1);
      const mound = (this.lakes.some((l) => l.island) ? 0.15 : 0.9) * back * Math.exp(-(((q - 9) / 5) ** 2)) * (0.6 + 0.5 * Math.sin(ang * 5 + d.n));
      H[o] = mix(this.greenH(x, z), H[o] + mound, smooth(1.2, 17, q));
    });
    // fairways are rolled a little flatter than the land around them (already smooth), bunkers are dug in
    for (const b of this.bunkers) {
      const hc = this.at(H, b.x, b.z); b.y = hc;
      box(b.poly, 5, (o, x, z) => {
        const q = polyDist(b.poly, x, z); if (q < bD[o]) bD[o] = q;
        if (q < 0) { const p = 1 - Math.exp(q / 1.15); H[o] = mix(H[o], hc, 0.55 * smooth(0, -3, q)) - b.depth * p + 0.03 * noise(x * 1.7, z * 1.7); }
        else H[o] += 0.2 * Math.exp(-((q - 0.45) * (q - 0.45)) / 0.8);
      });
    }
    // lakes
    for (const l of this.lakes) box(l.poly, 16, (o, x, z) => {
      let q = polyDist(l.poly, x, z); if (l.island) q = Math.max(q, -polyDist(l.island, x, z)); if (q < wD[o]) wD[o] = q;
      if (q < 0) H[o] = l.y - Math.min(2.4, 0.1 - q * 0.4); else { const bank = l.y + 0.12 + q * 0.34, t = smooth(0.5, l.island && gD[o] < 20 ? 5 : 13, q); H[o] = mix(Math.min(bank, Math.max(H[o], l.y + 0.1)), Math.max(H[o], l.y + 0.12 + 0.05 * q), t); }
    });
    // the cart path
    const C2 = this.cart; for (let k = 0; k < C2.length - 1; k++) { const a = C2[k], b = C2[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], ll = ex * ex + ez * ez; if (ll > 100) continue; each(Math.min(a[0], b[0]) - 5, Math.max(a[0], b[0]) + 5, Math.min(a[1], b[1]) - 5, Math.max(a[1], b[1]) + 5, (o, x, z) => { const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / ll, 0, 1), q = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) - 1.15; if (q < cD[o]) cD[o] = q; }); }
    // which 40 m squares hold shapes worth drawing finely from far away
    this.detail = new Uint8Array(128); const mark = (x, z) => { const i = Math.floor((x - X0) / 40), j = Math.floor((z - Z0) / 40); if (i >= 0 && i < 8 && j >= 0 && j < 16) this.detail[j * 8 + i] = 1; }; for (const p of this.greenPoly) mark(p[0], p[1]); mark(this.gx, this.gz); for (const b of this.bunkers) for (const p of b.poly) mark(p[0], p[1]); for (const l of this.lakes) for (const p of l.poly) mark(p[0], p[1]);
    // slopes for the ball and the light
    const gx = this.gxA = F(), gzA = this.gzA = F();
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const o = j * NX + i, a = i ? o - 1 : o, b = i < NX - 1 ? o + 1 : o, c = j ? o - NX : o, e = j < NZ - 1 ? o + NX : o; gx[o] = (H[b] - H[a]) / ((b - a) * ST); gzA[o] = (H[e] - H[c]) / (((e - c) / NX) * ST); }
  }
  upsample(src, cx, cz, cs, out) { // cubic B-spline: no creases
    const k = cs / ST, wx = [], w = (t) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6]; for (let i = 0; i < k; i++) wx.push(w(i / k));
    const tmp = new Float32Array(NX * cz);
    for (let j = 0; j < cz; j++) for (let i = 0; i < NX; i++) { const c = Math.floor(i / k), q = wx[i - c * k]; let s = 0; for (let a = 0; a < 4; a++) { const ii = c + a - 1; let v; if (ii < 0) v = 2 * src[j * cx] - src[j * cx + 1]; else if (ii >= cx) v = src[j * cx + cx - 1] + (ii - cx + 1) * (src[j * cx + cx - 1] - src[j * cx + cx - 2]); else v = src[j * cx + ii]; s += q[a] * v; } tmp[j * NX + i] = s; }
    for (let j = 0; j < NZ; j++) { const c = Math.floor(j / k), q = wx[j - c * k]; for (let i = 0; i < NX; i++) { let s = 0; for (let a = 0; a < 4; a++) { const jj = c + a - 1; let v; if (jj < 0) v = 2 * tmp[i] - tmp[NX + i]; else if (jj >= cz) v = tmp[(cz - 1) * NX + i] + (jj - cz + 1) * (tmp[(cz - 1) * NX + i] - tmp[(cz - 2) * NX + i]); else v = tmp[jj * NX + i]; s += q[a] * v; } out[j * NX + i] = s; } }
  }

  /** Trees: woods along the edges, thinner towards the fairway, never on a line of play that must stay open. */
  plant() {
    const d = this.def, T = this.trees = [], w = WOODS[d.wood], grid = this.treeGrid = new Map(), step = 5.6; this.woodA = new Float32Array((W / 2 + 1) * (L / 2 + 1)); let id = 0;
    const add = (x, z, sp, s) => {
      const q = SPECIES[sp], y = this.inside(x, z) ? this.h(x, z) : this.farHeight(x, z); const t = { x, z, y: y - 0.12, sp, s, id: id++, h: q.h * s, cr: q.cr * s, cy: q.h * s * q.cy, ch: q.h * s * q.ch, trunkH: q.h * s * q.trunk, tr: q.tr * s, dens: q.dens }; T.push(t);
      if (this.inside(x, z)) { const r = Math.ceil(t.cr / 8); const gi = Math.floor((x - X0) / 8), gj = Math.floor((z - Z0) / 8); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const k = (gj + a) * 100 + gi + b; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
        const wr = sp === 'bush' ? 1.4 : q.cr * s * 0.95, nx = W / 2 + 1, i0 = Math.max(0, Math.floor((x - X0 - wr * 1.6) / 2)), i1 = Math.min(nx - 1, Math.ceil((x - X0 + wr * 1.6) / 2)), j0 = Math.max(0, Math.floor((z - Z0 - wr * 1.6) / 2)), j1 = Math.min(L / 2, Math.ceil((z - Z0 + wr * 1.6) / 2)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const e = Math.hypot(X0 + i * 2 - x, Z0 + j * 2 - z) / wr; this.woodA[j * nx + i] = Math.min(1, this.woodA[j * nx + i] + 0.75 * Math.exp(-e * e * 1.1)); } }
      return t;
    };
    const dense = d.dense || 1, lh = d.light, hs = d.house;
    for (let z = Z0 - 90; z < 80 + 110; z += step) for (let x = X0 - 130; x < X0 + W + 130; x += step) {
      const a = Math.round(x * 3), b = Math.round(z * 3), r = hash(a, b * 7 + d.n), px = x + (hash(a + 1, b) - 0.5) * step * 0.95, pz = z + (hash(a, b + 1) - 0.5) * step * 0.95, ins = this.inside(px, pz);
      const pd = ins ? this.at(this.pD, px, pz) : 70 + Math.max(X0 - px, px - X0 - W, Z0 - pz, pz - 80, 0); let keep = smooth(24, 58, pd) * 0.62 + 0.02;
      if (ins) {
        const f = this.at(this.fD, px, pz); if (f < 9) continue; if (this.at(this.gD, px, pz) < 13 || this.at(this.bD, px, pz) < 4.5 || this.at(this.tD, px, pz) < 6 || this.at(this.cD, px, pz) < 2.4) continue;
        if (pz > -110 && pz < 34 && Math.abs(px) < 15 + Math.max(0, -pz) * 0.05) continue;       // the view from the tee
        if (d.par === 3 && pz < 10 && pz > this.gz && Math.abs(px) < 30) continue;
      }
      if (this.lakeDist(px, pz) < 5) continue; const ds = this.seaDist(px, pz); if (ds < this.seaCw + (this.seaBeach ? 26 : 7)) continue; if (this.seaDist(px, pz) < 40) keep *= 0.35;
      if (lh && Math.hypot(px - lh[0], pz - lh[1]) < 20) continue; if (hs && Math.abs(px - hs[0]) < 44 && pz > hs[1] - 26 && pz < this.gz - 6) continue;
      const clump = 0.5 + 0.8 * noise(px * 0.022 + d.n * 2, pz * 0.022); keep *= clamp(clump, 0.12, 1.15) * dense; if (!ins) keep = Math.max(keep, 0.3) * 1.05;
      if (r > keep) continue; const u = hash(a + 5, b + 9); let sp = w[0][0]; for (const q of w) if (u <= q[1]) { sp = q[0]; break; }
      add(px, pz, sp, 0.78 + 0.45 * hash(a + 3, b + 4));
    }
    // shrubs at the edge of the woods, by the water and round the tee
    for (let i = 0; i < 260; i++) { const px = X0 + 10 + hash(i, d.n * 13) * (W - 20), pz = Z0 + 10 + hash(i + 400, d.n * 17) * (L - 20), pd = this.at(this.pD, px, pz); if (pd < 26 || pd > 85 || this.at(this.fD, px, pz) < 11 || this.at(this.gD, px, pz) < 15 || this.at(this.bD, px, pz) < 4 || this.at(this.wD, px, pz) < 3 || this.at(this.cD, px, pz) < 2 || this.at(this.tD, px, pz) < 5) continue; if (this.seaDist(px, pz) < this.seaCw + 5) continue; add(px, pz, 'bush', 0.7 + 0.8 * hash(i, 77)); }
    this.playTrees = T;
  }
  treesNear(x, z) { return this.treeGrid.get(Math.floor((z - Z0) / 8) * 100 + Math.floor((x - X0) / 8)); }

  // ---- questions the ball asks ----
  inside(x, z) { return x > X0 + 1 && x < X0 + W - 1 && z > Z0 + 1 && z < Z0 + L - 1; }
  outside(x, z) { return !this.inside(x, z); }
  at(A, x, z) { const u = clamp((x - X0) / ST, 0, NX - 1.001), v = clamp((z - Z0) / ST, 0, NZ - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * NX + i; return (A[o] * (1 - a) + A[o + 1] * a) * (1 - b) + (A[o + NX] * (1 - a) + A[o + NX + 1] * a) * b; }
  h(x, z) { return this.at(this.H, x, z); }
  slopeAt(x, z, out) { out[0] = this.at(this.gxA, x, z); out[1] = this.at(this.gzA, x, z); return out; }
  normal(x, z, out) { const a = -this.at(this.gxA, x, z), b = -this.at(this.gzA, x, z), k = 1 / Math.sqrt(a * a + b * b + 1); out[0] = a * k; out[1] = k; out[2] = b * k; return out; }
  wood(x, z) { const nx = W / 2 + 1, i = clamp(Math.round((x - X0) / 2), 0, nx - 1), j = clamp(Math.round((z - Z0) / 2), 0, L / 2); return this.woodA[j * nx + i]; }
  waterLevel(x, z) { if (this.at(this.wD, x, z) > 1.5) return null; if (this.at(this.sD, x, z) < 1.5) return SEA; for (const l of this.lakes) if (polyDist(l.poly, x, z) < 1.5) return l.y; return null; }
  surf(x, z) {
    if (this.at(this.wD, x, z) < 0 && (this.waterLevel(x, z) ?? -99) > this.h(x, z)) return SURF.water;
    if (this.at(this.bD, x, z) < 0) return SURF.sand;
    const g = this.at(this.gD, x, z); if (g < 0) return SURF.green; if (g < 1.3) return SURF.fringe;
    if (this.at(this.tD, x, z) < 0) return SURF.tee; if (this.at(this.cD, x, z) < 0) return SURF.path;
    const s = this.at(this.sD, x, z); if (this.def.sea && s < 60) { const b = this.def.sea.some((q) => q.beach); if (s < (b ? 20 : 11)) return b ? SURF.sand : SURF.rock; }
    const f = this.at(this.fD, x, z); if (f < 0) return SURF.fairway; if (f < 2.2 || g < 4) return SURF.semi;
    if (this.wood(x, z) > 0.55 && f > 8) return SURF.woods;
    return f > 17 && g > 16 ? SURF.deep : SURF.rough;
  }
  speedFactor(id) { return id === 6 ? 1 / this.fast : 1; }
  /** Out of bounds: the white stakes stand obR metres from the middle of the hole. */
  isOB(x, z) { if (!this.inside(x, z)) return true; return this.at(this.pD, x, z) > this.obR && this.at(this.sD, x, z) > 0 && this.at(this.wD, x, z) > 0; }
  toPin(x, z) { return Math.hypot(x - this.pin.x, z - this.pin.z); }
  /** How far along the hole a point is, and the point of the line that lies `ahead` metres further on. */
  along(x, z) { let b = 1e9, s = 0; for (const p of this.line) { const q = (x - p[0]) ** 2 + (z - p[1]) ** 2; if (q < b) { b = q; s = p[4]; } } return s; }
  lineAt(s) { const S = this.line; for (let i = 1; i < S.length; i++) if (S[i][4] >= s) { const a = S[i - 1], b = S[i], t = (s - a[4]) / (b[4] - a[4]); return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; } const e = S[S.length - 1]; return [e[0], e[1], e[2]]; }
}
function interpFast(pts, v) { return interp(pts, v); }
