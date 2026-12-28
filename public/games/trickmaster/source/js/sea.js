// The open sea as numbers: ten long swells and, now and then, a rogue wave. The jet ski rides on exactly the same water
// the graphics card draws; swellGLSL below is the same sum for the shaders.
export const G = 9.81, WIND = Math.PI;                         // the swell runs towards −z
// length (m), height for four states of the sea (m), direction off the wind (degrees), phase
const W = [[96, 0.62, 1.30, 1.95, 2.50, 0, 0.4], [79, 0.36, 0.85, 1.20, 1.60, 13, 2.1], [62, 0.28, 0.62, 0.98, 1.30, -17, 4.4], [47, 0.20, 0.44, 0.76, 1.02, 27, 1.2], [36, 0.13, 0.30, 0.52, 0.72, -32, 5.3], [27, 0.09, 0.21, 0.37, 0.52, 8, 3.3], [19, 0.06, 0.14, 0.25, 0.36, -46, 0.9], [13.5, 0.045, 0.095, 0.165, 0.25, 50, 2.7], [9.6, 0.03, 0.065, 0.11, 0.17, -21, 5.9], [6.9, 0.02, 0.045, 0.075, 0.115, 33, 1.7]];
export const NW = W.length;
export const WAVES = W.map(([len, , , , , off, ph]) => { const k = 2 * Math.PI / len, a = WIND + off * Math.PI / 180; return { k, w: Math.sqrt(G * k), dx: Math.sin(a), dz: Math.cos(a), ph }; });
const Q = 0.92;                                               // how sharp the crests are
const sech2 = (x) => { const c = Math.cosh(Math.min(12, Math.abs(x))); return 1 / (c * c); };
export class Sea {
  constructor() { this.t = 0; this.state = 1; this.amp = new Float64Array(NW); this.rogue = { on: false, x: 0, z: 0, dx: 0, dz: -1, t0: 0, h: 0, c: 15, now: 0 }; this.set(1); }
  /** 0 calm, 1 swell, 2 heavy, 3 storm; everything in between blends. */
  set(s) { this.state = Math.max(0, Math.min(3, s)); const i = Math.min(2, Math.floor(this.state)), f = this.state - i; for (let j = 0; j < NW; j++) this.amp[j] = W[j][1 + i] * (1 - f) + W[j][2 + i] * f; }
  get height() { let s = 0; for (const a of this.amp) s += a * a / 2; return 4 * Math.sqrt(s); }
  /** Sends one huge wave on its way: it starts ahead of (x, z) and rolls towards it. */
  callRogue(x, z, yaw, h = 7.5, far = 150) { const r = this.rogue; r.on = true; r.t0 = this.t; r.h = h; r.dx = -Math.sin(yaw); r.dz = -Math.cos(yaw); r.x = x + Math.sin(yaw) * far; r.z = z + Math.cos(yaw) * far; r.c = 14; }
  step(dt) { this.t += dt; const r = this.rogue; if (r.on) { const a = this.t - r.t0, s = (q) => { q = Math.max(0, Math.min(1, q)); return q * q * (3 - 2 * q); }; r.now = r.h * s(a / 4) * (1 - s((a - 17) / 6)); if (a > 23) { r.on = false; r.now = 0; } } }
  rog(x, z) { const r = this.rogue; if (!r.on) return 0; const px = x - r.x, pz = z - r.z, s = px * r.dx + pz * r.dz - r.c * (this.t - r.t0), l = px * -r.dz + pz * r.dx, e = Math.exp(-Math.pow(l / 95, 4)); return r.now * e * sech2(s / (s > 0 ? 8.5 : 17)); }
  /** Where the water that rests at (x, z) is now. */
  disp(x, z, o) { let X = 0, Y = 0, Z = 0; const t = this.t; for (let i = 0; i < NW; i++) { const w = WAVES[i], a = this.amp[i], p = w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph, s = Math.sin(p) * a * Q; X -= w.dx * s; Z -= w.dz * s; Y += a * Math.cos(p); } o[0] = X; o[1] = Y; o[2] = Z; return o; }
  /** Height of the surface above a point of the map. */
  at(x, z) { const o = this._o ??= [0, 0, 0]; let u = x, v = z; for (let i = 0; i < 3; i++) { this.disp(u, v, o); u = x - o[0]; v = z - o[2]; } this.disp(u, v, o); return o[1] + this.rog(x, z); }
  /** Height, slope and vertical speed of the surface: [y, dy/dx, dy/dz, dy/dt]. */
  full(x, z, r = []) { const e = 0.35, y = this.at(x, z), t = this.t; r[0] = y; r[1] = (this.at(x + e, z) - this.at(x - e, z)) / (2 * e); r[2] = (this.at(x, z + e) - this.at(x, z - e)) / (2 * e); this.t = t + 0.02; r[3] = (this.at(x, z) - y) / 0.02; this.t = t; return r; }
}
const f = (x) => { const s = x.toFixed(6); return s; };
export const swellGLSL = `
uniform float uT; uniform float uAmp[${NW}]; uniform vec4 uRog, uRog2; // x z dx dz | travelled, height now
const vec4 WV[${NW}] = vec4[${NW}](${WAVES.map((w) => `vec4(${f(w.dx * w.k)}, ${f(w.dz * w.k)}, ${f(w.w)}, ${f(w.ph)})`).join(', ')});
const vec2 WD[${NW}] = vec2[${NW}](${WAVES.map((w) => `vec2(${f(w.dx)}, ${f(w.dz)})`).join(', ')});
float sech2(float x){ x = min(abs(x), 12.); float e = exp(x), c = .5 * (e + 1. / e); return 1. / (c * c); }
float rogue(vec2 p){ if (uRog2.y < .01) return 0.; vec2 q = p - uRog.xy; float s = dot(q, uRog.zw) - uRog2.x, l = q.x * -uRog.w + q.y * uRog.z; l /= 95.; l *= l; return uRog2.y * exp(-l * l) * sech2(s / (s > 0. ? 8.5 : 17.)); }
vec3 swell(vec2 x, float cut){ vec3 o = vec3(0.); for (int i = 0; i < ${NW}; i++) { float a = uAmp[i] * clamp(2.2 - length(WV[i].xy) * cut, 0., 1.), p = dot(WV[i].xy, x) - WV[i].z * uT + WV[i].w, s = sin(p) * a * ${f(Q)}; o.xz -= WD[i] * s; o.y += a * cos(p); } return o; }
/** normal of the swell at resting point x, and how much the surface is squeezed there (small = breaking) */
vec4 swellN(vec2 x){ vec3 B = vec3(1., 0., 0.), T = vec3(0., 0., 1.); for (int i = 0; i < ${NW}; i++) { float a = uAmp[i], p = dot(WV[i].xy, x) - WV[i].z * uT + WV[i].w, c = cos(p) * a * ${f(Q)}, s = sin(p) * a; vec2 k = WV[i].xy, d = WD[i]; B -= vec3(d.x * k.x * c, k.x * s, d.y * k.x * c); T -= vec3(d.x * k.y * c, k.y * s, d.y * k.y * c); } vec3 n = cross(T, B); return vec4(n, B.x * T.z - B.z * T.x); }
`;
