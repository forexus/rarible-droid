// The course you see: ground, 3D grass, trees, water and the land around the hole.
import * as THREE from 'three';
import { U, GLSL, AIR, SHADE, GROUND, pick, WEATHER } from './gl.js';
import { W, L, X0, Z0, ST, NX, NZ, SEA, noise } from './course.js';

const half = THREE.DataUtils.toHalfFloat;
const NOFOG = { fog: false, lights: false };
let LITE = false;
const mat = (o) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...NOFOG, defines: LITE ? { LITE: 1 } : {}, ...o });

// ---- the ground ----
const CH = 80, LODS = [1, 2, 5, 10];                         // chunk of 40 m, four levels of detail
function chunkGeo(step) {
  const n = CH / step, P = [], I = [], id = (i, j) => j * (n + 1) + i; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) P.push(i * step, 0, j * step);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1); I.push(a, c, b, b, c, d); }
  const skirt = (list, flip) => { let last = -1, lo = -1; for (const v of list) { const k = P.length / 3; P.push(P[v * 3], -1.2 * step ** 0.6, P[v * 3 + 2]); if (last >= 0) { I.push(last, v, lo, v, k, lo, last, lo, v, v, lo, k); void flip; } last = v; lo = k; } };
  const R = [...Array(n + 1).keys()]; skirt(R.map((i) => id(i, 0)), true); skirt(R.map((i) => id(i, n)), false); skirt(R.map((j) => id(0, j)), false); skirt(R.map((j) => id(n, j)), true);
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); return g;
}
const V_GROUND = /* glsl */`in vec2 aOrg; out vec3 vP; ${GLSL.field}
  void main(){ ivec2 q = clamp(ivec2(aOrg + position.xz + .5), ivec2(0), FN - 1); float h = texelFetch(tH, q, 0).r; vP = vec3(F0.x + float(q.x) * TX, h, F0.y + float(q.y) * TX); gl_Position = projectionMatrix * viewMatrix * vec4(vP + vec3(0., min(position.y, 0.), 0.), 1.); }`;
export const GROUND_LIGHT = /* glsl */`
  vec3 grassLight(vec3 alb, vec3 N, vec3 V, float sh, float ao, vec3 wp, float gloss){
    float nl = max(dot(N, uSunDir), 0.), lit = mix(nl, .52 * sqrt(nl), .45); vec3 c = alb * (uSunCol * lit * sh + ambient(N) * ao);
    float back = pow(max(dot(-V, uSunDir), 0.), 3.); c += alb * vec3(1.25, 1.2, .5) * uSunCol * sh * back * .42;
    float fr = pow(1. - max(dot(N, V), 0.), 4.); c += (uHor * .055 * ao + uSunCol * sh * back * .012) * fr * (1. + gloss * 5.); return c; }`;
const F_GROUND = /* glsl */`precision highp sampler2DArray; in vec3 vP; out vec4 oC; ${GLSL.air} ${GLSL.shadow} ${GLSL.field} ${GLSL.turf} ${GROUND_LIGHT}
  uniform sampler2DArray tDet, tDetN; uniform vec3 uPin; uniform float uSeaCw, uBeach, uHiQ, uLake;
  vec3 dc(float l, vec2 u){ return pow(texture(tDet, vec3(u, l)).rgb, vec3(2.2)); }
  void main(){
    vec2 p = vP.xz; vec3 to = uCam - vP; float dist = length(to); vec3 V = to / dist; float aa = max(length(dFdx(p)), length(dFdy(p)));
    vec2 cd = p - uPin.xz; if (dot(cd, cd) < .054 * .054) discard;
    vec2 uv = fuv(p); vec4 A = texture(tA, uv), B = texture(tB, uv), Q = texture(tN, uv); vec3 n0 = mac(p); Turf t = turfAt(p, A, B, n0, V, aa * .5);
    float steep = length(Q.xy), nearK = 1. / (1. + dist * dist * .0011), midK = 1. / (1. + dist * dist * .00006);
    // detail, twice at different sizes so the pattern never shows
    vec2 r2 = vec2(p.x * .8 - p.y * .6, p.x * .6 + p.y * .8); float mixN = smoothstep(.35, .65, n0.z);
    float fineU = max(t.green, t.fringe);
    #ifdef LITE
    vec2 q1 = mixN < .5 ? p : r2 * .7 + .3; vec3 dr = dc(0., q1 / 1.6) / vec3(.153, .256, .060), df = dc(1., q1 / mix(.8, .42, fineU)) / vec3(.146, .258, .058);
    #else
    vec3 dr = mix(dc(0., p / 1.6), dc(0., r2 / 2.3 + .3), mixN) / vec3(.153, .256, .060), df = mix(dc(1., p / mix(.8, .42, fineU)), dc(1., r2 / mix(1.25, .66, fineU) + .3), mixN) / vec3(.146, .258, .058);
    #endif
    float shortG = clamp(max(max(t.fair, t.fringe), max(t.tee, t.semi * .45)), 0., 1.); vec3 det = mix(dr, df, shortG);
    det = mix(vec3(dot(det, vec3(.3, .6, .1))), det, .7); float dk = mix(.30, 1., midK) * mix(1., .62, t.green); vec3 alb = t.col * mix(vec3(1.), det, dk);
    vec3 dn = mix(texture(tDetN, vec3(p / 1.6, 0.)).xyz, texture(tDetN, vec3(p / .8, 1.)).xyz, shortG); vec2 bump = (dn.xy * 2. - 1.) * nearK * mix(.55, .22, shortG); float gao = mix(1., mix(.62, 1.12, dn.z), nearK * (1. - shortG * .6));
    float soil = 0.;
    if (t.straw > .001) { vec3 s = dc(2., p / 1.6) / vec3(.329, .199, .106) * vec3(.150, .094, .052); alb = mix(alb, s * mix(.8, 1.2, n0.x), t.straw); }
    float beach = uBeach * (1. - smoothstep(14., 24., B.a + (n0.y - .5) * 10.)); float snd = max(t.sand, beach);
    vec3 N = normalize(vec3(Q.x - bump.x, 1., Q.y - bump.y));
    if (snd > .001) { vec2 su = vec2(p.x * uStripe.y + p.y * uStripe.x, p.y * uStripe.y - p.x * uStripe.x) + (n0.xy - .5) * 1.6; vec3 s = dc(3., su / 2.) / .22; vec3 sn = texture(tDetN, vec3(su / 2., 3.)).xyz * 2. - 1.; vec3 sc = mix(vec3(.60, .535, .42), vec3(.66, .60, .49), n0.z) * mix(vec3(1.), s, .8); sc *= 1. - uWet * .38; float low = beach * (1. - smoothstep(.15, .75, vP.y)); sc *= 1. - .5 * low;
      alb = mix(alb, sc, snd); vec3 Ns = normalize(vec3(Q.x + sn.x * .42 * midK, 1., Q.y + sn.y * .42 * midK)); N = normalize(mix(N, Ns, snd)); gao = mix(gao, 1., snd); }
    // the turf edge above a bunker: a dark lip of soil
    float lip = (1. - smoothstep(.0, .11 + aa, abs(A.b - .03))) * (1. - beach); alb = mix(alb, vec3(.060, .042, .024), lip * .72 * smoothstep(.6, .05, aa));
    if (t.path > .001) { vec3 c = vec3(.30, .285, .26) * (.8 + .4 * n0.z) * mix(1., dc(4., p / 3.).g / .22, .28); float ed = smoothstep(-.18, 0., B.g); alb = mix(alb, c * (1. - .25 * ed) * (1. - uWet * .4), t.path); N = normalize(mix(N, vec3(Q.x, 1., Q.y), t.path)); gao = mix(gao, 1., t.path); }
    // cliffs
    float rk = max(uSeaCw > 0. ? smoothstep(.62, .95, steep + (n0.z - .5) * .4) * step(B.a, 60.) : 0., uSeaCw > 0. ? (1. - uBeach) * (1. - smoothstep(uSeaCw * .75, uSeaCw * 1.05, B.a + (n0.z - .5) * 4.)) : 0.); rk *= 1. - max(t.sand, t.green);
    if (rk > .001) { vec3 an = abs(normalize(vec3(Q.x, .6, Q.y))); an = pow(an, vec3(3.)); an /= an.x + an.y + an.z; vec3 q = vP / 7.; q.y *= 1.5; vec3 c = dc(4., q.zy) * an.x + dc(4., q.xz) * an.y + dc(4., q.xy) * an.z; 
    #ifdef LITE
    c /= .22;
    #else
    vec3 c2 = dc(4., q.zy * 3.7) * an.x + dc(4., q.xz * 3.7) * an.y + dc(4., q.xy * 3.7) * an.z; c = c / .22 * mix(vec3(1.), c2 / .22, .45);
    #endif

      float strata = .82 + .3 * sin(vP.y * 2.1 + n0.y * 7.) * .5; vec3 rc = mix(vec3(.225, .20, .17), vec3(.30, .255, .20), n0.x) * c * strata; rc *= mix(.34, 1., smoothstep(.1, 2.6, vP.y + n0.z * 1.5)); alb = mix(alb, rc, rk); gao = mix(gao, .9, rk);
      vec3 rn = texture(tDetN, vec3(q.xz + q.yy * .5, 4.)).xyz * 2. - 1.; N = normalize(mix(N, normalize(vec3(Q.x + rn.x * .9, .75, Q.y + rn.y * .9)), rk)); }
    float grassy = 1. - max(max(snd, t.path), max(rk, t.straw * .7)); float under = B.b * (1. - t.fair) * (1. - t.green);
    float sh = shade(vP + vec3(0., .02, 0.), 1.4), ao = Q.z * (1. - .42 * under) * gao;
    vec3 c; vec3 gl = grassLight(alb, N, V, sh, ao, vP, uWet); vec3 pl = alb * (uSunCol * max(dot(N, uSunDir), 0.) * sh + ambient(N) * ao); vec3 H = normalize(V + uSunDir); float spk = pow(max(dot(N, H), 0.), mix(18., 90., uWet)); pl += (uSunCol * sh * spk * .02 + uHor * pow(1. - max(dot(N, V), 0.), 5.) * uWet * .35 * (snd + t.path));
    c = mix(pl, gl, grassy);
    c = haze(c, vP); oC = vec4(c, 1.); }`;

// ---- land beyond the hole ----
const V_FAR = /* glsl */`in vec3 aN; out vec3 vP; out vec3 vN; void main(){ vP = position; vN = aN; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const F_FAR = /* glsl */`in vec3 vP; in vec3 vN; out vec4 oC; ${GLSL.air} ${GLSL.shadow} uniform sampler2D tNoise; uniform highp sampler2DArray tDet; uniform float uWet, uBeach;
  void main(){ vec3 V = normalize(uCam - vP); vec3 N = normalize(vN); vec2 p = vP.xz; float d = length(uCam - vP); vec3 n = vec3(texture(tNoise, p / 173.).r, texture(tNoise, p / 41. + .37).g, texture(tNoise, p / 9.7 + .71).b); vec3 cr = texture(tNoise, p / 63. + .2).rgb;
    float fine = 1. / (1. + d * d * 2e-6); vec3 alb = mix(vec3(.024, .046, .013), vec3(.052, .084, .022), n.y * .6 + n.z * .4) * mix(1., .45 + 1.1 * cr.b, fine); alb = mix(alb, vec3(.075, .098, .03), smoothstep(.62, .8, n.x) * .7);
    float steep = 1. - N.y; vec3 B = N; B.xz += (vec2(cr.g, n.z) - .5) * 1.1 * fine; B = normalize(B); float rk = smoothstep(.17, .32, steep + (n.z - .5) * .12); if (rk > 0.) { vec3 q = vP / 7.; vec3 r = pow(mix(texture(tDet, vec3(q.xy, 4.)).rgb, texture(tDet, vec3(q.zy, 4.)).rgb, step(abs(N.x) , abs(N.z)) < .5 ? 1. : 0.), vec3(2.2)) / .22; alb = mix(alb, mix(vec3(.225, .20, .17), vec3(.30, .255, .20), n.x) * r * mix(.4, 1., smoothstep(.1, 3., vP.y)), rk); }
    float bs = max(uBeach, .0) * (1. - smoothstep(1.4, 2.4, vP.y)); alb = mix(alb, vec3(.6, .53, .41) * (1. - .5 * (1. - smoothstep(.1, .7, vP.y))), bs);
    vec3 c = alb * (1. - uWet * .2) * (uSunCol * max(dot(B, uSunDir), 0.) * .92 * shade(vP, 1.) + ambient(B)); c = haze(c, vP); oC = vec4(c, 1.); }`;

// ---- water ----
const V_WATER = /* glsl */`out vec3 vP; out vec4 vC; void main(){ vP = (modelMatrix * vec4(position, 1.)).xyz; vC = projectionMatrix * viewMatrix * vec4(vP, 1.); gl_Position = vC; }`;
const F_WATER = /* glsl */`in vec3 vP; in vec4 vC; out vec4 oC; ${GLSL.air} ${GLSL.shadow} ${GLSL.field} uniform sampler2D tWave, tMir, tNoise; uniform float uSeaOn, uMir, uLevel, uWet; uniform vec2 uWind; uniform mat4 uMirM;
  vec3 wv(vec2 p, float s, vec2 v){ return texture(tWave, p / s + v * uTime / s).xyz; }
  void main(){ vec2 p = vP.xz; vec3 to = uCam - vP; float d = length(to); vec3 V = to / d; vec2 w = uWind;
    vec3 a = wv(p, mix(2.6, 7., uSeaOn), w * .16 + vec2(.05, .11)), b = wv(vec2(p.y, -p.x), mix(4.4, 17., uSeaOn), vec2(-.12, .16) + w.yx * .1), c = wv(p * mat2(.8, .6, -.6, .8), mix(9., 47., uSeaOn), w * .3 + vec2(.2, -.1));
    float farK = 1. / (1. + d * mix(.012, .0025, uSeaOn)); vec2 s = (a.xy + b.xy + c.xy * 1.3 - 1.65) * mix(.16 + .10 * uWet, .62, uSeaOn) * mix(.35, 1., farK);
    vec3 N = normalize(vec3(s.x, 1., s.y)); float nv = max(dot(N, V), .0); float fr = .02 + .98 * pow(1. - nv, 5.); 
    vec3 R = reflect(-V, N); R.y = abs(R.y) + .02; R = normalize(R); vec3 sky = skyAt(R, mix(1., 3.5, uSeaOn)); vec3 refl = sky;
    if (uMir > .5) { vec4 q = uMirM * vec4(vP, 1.); vec2 m = q.xy / q.w * .5 + .5; m += s * vec2(.22, .42) * clamp(6. / d, .05, .5); vec4 r = texture(tMir, m); refl = mix(sky, r.rgb, r.a); }
    float dep = 30.; if (p.x > F0.x && p.x < F0.x + FS.x && p.y > F0.y && p.y < F0.y + FS.y) dep = max(0., uLevel - hAt(p)); 
    vec3 deep = mix(vec3(.010, .028, .024), vec3(.006, .040, .060), uSeaOn), shal = mix(vec3(.060, .075, .040), vec3(.05, .20, .20), uSeaOn); float k = 1. - exp(-dep * mix(1.1, .42, uSeaOn)); vec3 body = mix(shal, deep, k) * (uSunCol * max(uSunDir.y, .1) * .9 * mix(1., shA(vP, 1.), 1. - uSeaOn) + ambient(vec3(0., 1., 0.)));
    if (uSeaOn > .5) body += vec3(.02, .10, .09) * uSunCol * max(0., c.z - .52) * .9 * max(0., dot(-V, uSunDir) * .5 + .5);
    vec3 col = mix(body, refl, fr); 
    float rough = mix(.0016, .010, uSeaOn) + d * mix(4e-6, 6e-6, uSeaOn); vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.), a2 = rough, D = a2 / (PI * pow(nh * nh * (a2 - 1.) + 1., 2.)); col += min(uSunCol * D * .021 * PI * mix(1., 1., uSeaOn), vec3(26.)) * step(.001, uSunCol.r) * (1. - uSeaOn * .35);
    float foam = 0.; if (uSeaOn > .5 && dep < 6.) { float tt = uTime * .22, n = texture(tNoise, p / 23. + tt * .05).g, e = texture(tNoise, p / 5.3 - tt * .11).b; float sw = .5 + .5 * sin(dep * 2.4 - uTime * 1.1 + n * 9.); foam = smoothstep(1.7, .0, dep - sw * 1.2 - n * .8) * smoothstep(.30, .72, e + sw * .28); foam = max(foam, smoothstep(.26, .0, dep)); }
    if (uSeaOn > .5) { float cap = smoothstep(.735, .80, c.z * .55 + b.z * .3 + a.z * .15) * (.30 + uWet); foam = max(foam, cap * farK * .75); }
    if (uSeaOn < .5) foam = smoothstep(.07, .0, dep) * .10;
    col = mix(col, vec3(.72, .76, .78) * (uSunCol * .30 + uSkyUp * .9), clamp(foam, 0., .92)); float al = uSeaOn > .5 ? clamp(k * 1.25 + fr + foam, 0., 1.) : clamp(k * 1.35 + fr * .9 + foam, 0., 1.);
    if (uWet > .5) { vec2 g = fract(p * .9) - .5, id = floor(p * .9); float h = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5), tt = fract(uTime * 1.1 + h * 7.), r = length(g + (h - .5) * .5); float ring = smoothstep(.03, .0, abs(r - tt * .38)) * (1. - tt) * exp(-d * .05); col += ring * uSkyUp * 1.6; }
    col = haze(col, vP); oC = vec4(col, al); }`;

// ---- trees ----
export const TREES = { pine: [8.6, 20.0, 8, 2], pine2: [10.6, 15.6, 8, 2], oak: [12.4, 12.4, 4, 4], cypress: [13.0, 10.6, 4, 4], birch: [6.8, 13.6, 8, 2], palm: [8.0, 13.2, 8, 2], bush: [2.9, 1.75, 4, 4] };
const V_TREE = /* glsl */`in vec4 aPos; in vec2 aVar; out vec2 vU; out vec3 vP; flat out vec2 vK; out float vF; out float vT; out float vGh; uniform vec4 uTree; ${GLSL.air} uniform vec2 uWind; uniform float uShadowPass;
  void main(){ vec3 b = aPos.xyz; vec2 to = uShadowPass > .5 ? uSunDir.xz : uCam.xz - b.xz; vec2 f = normalize(to + 1e-5); vec2 r = vec2(-f.y, f.x); float s = aPos.w; vec2 q = position.xy; 
    float h = q.y * uTree.y * s; vec3 p = b + vec3(r.x, 0., r.y) * q.x * uTree.x * s + vec3(0., h, 0.); float up = uShadowPass > .5 ? 0. : (uCam.y - b.y - h * .5) / max(length(to), 1.);
    if (up > .25) p.xz -= f * (q.y - .1) * uTree.y * s * clamp((up - .25) * .5, 0., .55);                                  // seen from above the card leans back a little
    p.xz += uWind * (sin(uTime * 1.35 + b.x * .31 + b.z * .23) * .5 + .5 + .4 * sin(uTime * 3.1 + b.x)) * q.y * q.y * s * .028;
    float az = atan(f.x, -f.y) - uSunAz; float k = mod(az / (2. * PI) * 16. + 32., 16.); vK = vec2(floor(k), mod(floor(k) + 1., 16.)); vF = fract(k); vU = vec2(q.x + .5, q.y); vP = p; vT = aVar.x; vGh = h; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
const F_TREE = /* glsl */`in vec2 vU; in vec3 vP; flat in vec2 vK; in float vF; in float vT; in float vGh; out vec4 oC; uniform sampler2D tTree; uniform vec4 uTree; uniform float uK, uGain, uShadowPass; ${GLSL.air} ${GLSL.shadow}
  vec4 cell(float k){ float C = uTree.z, R = uTree.w; vec2 u = vec2(clamp(vU.x, .004, .996), clamp(1. - vU.y, .004, .996)); vec2 g = vec2(mod(k, C), floor(k / C)); return texture(tTree, (g + u) / vec2(C, R), -.45); }
  void main(){ vec4 a = cell(vK.x); if (uShadowPass > .5) { if (a.a < .4) discard; oC = vec4(1.); return; } 
    #ifdef LITE
    vec4 c = vF < .5 ? a : cell(vK.y);
    #else
    vec4 b = cell(vK.y); float t = smoothstep(.3, .7, vF); vec4 c = mix(a, b, t);
    #endif
    float lod = max(0., .5 * log2(max(dot(dFdx(vU), dFdx(vU)), dot(dFdy(vU), dFdy(vU))) * 90000.)); float al = c.a * (1. + lod * .16);
    al = clamp((al - .42) / max(fwidth(al), .12) + .5, 0., 1.); if (al < .04) discard;
    vec3 col = pow(c.rgb, vec3(2.2)) * uK * uGain * mix(vec3(.84, .90, .86), vec3(1.16, 1.09, .96), vT); float sh = shA(vP + uSunDir * 5.5, 2.5); col *= mix(uSkyUp / (uSkyUp + uSunCol * .55), vec3(1.), sh); col *= mix(.62, 1., smoothstep(0., 1.4, vGh)); col *= 1. + uFlash * 2.; col = haze(col, vP); oC = vec4(col, al); }`;

// ---- blades of grass round the camera ----
const V_BLADE = /* glsl */`precision highp float; in vec2 aTile; in vec4 aB; out vec3 vC; out vec3 vP; out float vS; out float vY; ${GLSL.air} ${GLSL.shadow} ${GLSL.field} ${GLSL.turf} uniform vec2 uWind; uniform float uRange, uTileS, uBlade; uniform vec3 uPin;
  void main(){ vec2 p = aTile + aB.xy * uTileS; vec2 uv = fuv(p); float d = distance(p, uCam.xz); vec4 A = textureLod(tA, uv, 0.), B = textureLod(tB, uv, 0.); vec3 n0 = vec3(textureLod(tNoise, p / 173., 0.).r, textureLod(tNoise, p / 41. + .37, 0.).g, textureLod(tNoise, p / 9.7 + .71, 0.).b);
    float keep = 1. - smoothstep(.15, 1., d / uRange); float edge = .02; vec3 V = normalize(uCam - vec3(p.x, uCam.y - 1.5, p.y)); Turf t = turfAt(p, A, B, n0, V, .02);
    float hh = mix(.070, .165, t.deep) ; hh = mix(hh, .040, t.semi); hh = mix(hh, .0155, max(t.fair, t.fringe)); hh = mix(hh, .0125, t.tee); hh *= 1. - .55 * t.straw; float w = mix(.0042, .0024, max(t.fair, max(t.tee, t.fringe))) ;
    if (t.green > .5 || A.b < .015 || B.g < .03 || A.a < .25 || aB.w > keep || distance(p, uPin.xz) < .1) { gl_Position = vec4(2., 2., 2., 1.); vC = vec3(0.); vP = vec3(0.); vS = 0.; vY = 0.; return; }
    if (A.b < .5) hh *= .6 + A.b * .8; float rnd = aB.z * 6.283; hh *= .62 + .75 * fract(aB.z * 17.3); w *= 1. + d * .16; hh *= 1. + d * .012;
    float y = position.y; vec2 dir = vec2(cos(rnd), sin(rnd)); float gust = textureLod(tNoise, p / 23. - uWind * uTime * .055, 0.).g; vec2 lean = dir * (.28 + .5 * fract(aB.z * 31.7)) + uWind * (gust * .16 + .012 * sin(uTime * 9. + rnd * 7.)) * min(1., hh * 14.);
    float g = hAt(p); vec2 off = lean * y * y * hh; vec2 sd = normalize(vec2(-(uCam.z - p.y), uCam.x - p.x) + dir * .7); vec3 q = vec3(p.x + off.x + sd.x * position.x * w * uBlade, g + y * hh * (1. - .18 * dot(lean, lean) * y), p.y + off.y + sd.y * position.x * w * uBlade); vP = q; vY = y;
    vec3 c = t.col * mix(.55, 1.62, y) * (.8 + .45 * fract(aB.z * 7.7)); c = mix(c, vec3(.17, .15, .06) * mix(.6, 1.4, y), step(.93 - .22 * t.deep, fract(aB.z * 91.7)) * .75 * (1. - max(t.fair, t.tee))); vS = shade(vec3(p.x, g + .03, p.y), 1.); vC = c; gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.); }`;
const F_BLADE = /* glsl */`in vec3 vC; in vec3 vP; in float vS; in float vY; out vec4 oC; ${GLSL.air}
  void main(){ vec3 V = normalize(uCam - vP); float nl = max(uSunDir.y, 0.), back = pow(max(dot(-V, uSunDir), 0.), 2.); vec3 c = vC * (uSunCol * (mix(nl, .52 * sqrt(nl), .45) + back * .62 * vY) * vS + ambient(vec3(0., 1., 0.)) * mix(.5, 1., vY)); c = haze(c, vP); oC = vec4(c, 1.); }`;

export class Land {
  constructor(scene, tex, tier) {
    this.scene = scene; this.tex = tex; this.tier = tier; LITE = !!tier.half; this.group = new THREE.Group(); scene.add(this.group); this.treeMat = {}; this.treeMesh = {};
    U.tDet.value = tex.det; U.tDetN.value = tex.detN; U.tNoise.value = tex.noise;
    this.uG = { uSeaCw: { value: 0 }, uBeach: { value: 0 }, uHiQ: { value: 1 }, uLake: { value: 0 } };
    this.groundMat = mat({ vertexShader: V_GROUND, fragmentShader: F_GROUND, uniforms: { ...pick(...AIR, ...SHADE, ...GROUND), ...this.uG } });
    this.lods = LODS.map((s) => { const g = chunkGeo(s), a = new THREE.InstancedBufferAttribute(new Float32Array(2 * 128), 2); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aOrg', a); const m = new THREE.Mesh(g, this.groundMat); m.frustumCulled = false; m.layers.enable(1); this.group.add(m); return m; });
    this.farMat = mat({ vertexShader: V_FAR, fragmentShader: F_FAR, uniforms: { ...pick(...AIR, ...SHADE, 'tNoise', 'tDet', 'uWet'), uBeach: this.uG.uBeach } }); this.far = null;
    const wu = () => ({ ...pick(...AIR, ...SHADE, 'tH', 'tN', 'tA', 'tB', 'tNoise', 'uWind', 'uWet'), tWave: { value: tex.wave }, tMir: { value: null }, uMir: { value: 0 }, uMirM: { value: new THREE.Matrix4() }, uSeaOn: { value: 0 }, uLevel: { value: 0 } });
    this.seaMat = mat({ vertexShader: V_WATER, fragmentShader: F_WATER, uniforms: wu(), transparent: true, depthWrite: true }); this.seaMat.uniforms.uSeaOn.value = 1; this.lakeMat = mat({ vertexShader: V_WATER, fragmentShader: F_WATER, uniforms: wu(), transparent: true, depthWrite: true });
    const R = [0, 60, 120, 220, 380, 620, 1000, 1700, 3000, 6000, 14000, 30000], P = [], I = [], n = 48; for (const r of R) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; P.push(Math.cos(a) * r, 0, -240 + Math.sin(a) * r); } for (let k = 0; k < R.length - 1; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n, c = a + n, d = b + n; I.push(a, b, c, b, d, c); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setIndex(I); this.sea = new THREE.Mesh(sg, this.seaMat); this.sea.frustumCulled = false; this.sea.position.y = SEA; this.sea.renderOrder = 5; this.group.add(this.sea); this.lakes = [];
    this.blades();
  }

  /** Data of a hole -> textures on the graphics card. */
  upload(hole) {
    const n = NX * NZ, tex = (data, fmt, type, linear) => { const t = new THREE.DataTexture(data, NX, NZ, fmt, type); t.minFilter = t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter; t.needsUpdate = true; return t; };
    for (const k of ['tH', 'tN', 'tA', 'tB']) U[k].value?.dispose();
    U.tH.value = tex(hole.H, THREE.RedFormat, THREE.FloatType, false);
    const N = new Uint16Array(n * 4), A = new Uint16Array(n * 4), B = new Uint16Array(n * 4), bl = blur(hole.H, 6), h1 = half(1); const w2 = W / 2 + 1;
    for (let j = 0, o = 0; j < NZ; j++) for (let i = 0; i < NX; i++, o++) {
      const q = o * 4, ao = Math.max(0.42, Math.min(1.06, 1 - (bl[o] - hole.H[o]) * 0.42)); N[q] = half(-hole.gxA[o]); N[q + 1] = half(-hole.gzA[o]); N[q + 2] = half(ao); N[q + 3] = h1;
      A[q] = half(hole.fD[o]); A[q + 1] = half(hole.gD[o]); A[q + 2] = half(hole.bD[o]); A[q + 3] = half(hole.wD[o]);
      const u = i / 4, v = j / 4, a = Math.min(w2 - 2, u | 0), b = Math.min(L / 2 - 1, v | 0), fa = u - a, fb = v - b, k = b * w2 + a, wd = (hole.woodA[k] * (1 - fa) + hole.woodA[k + 1] * fa) * (1 - fb) + (hole.woodA[k + w2] * (1 - fa) + hole.woodA[k + w2 + 1] * fa) * fb;
      B[q] = half(hole.tD[o]); B[q + 1] = half(hole.cD[o]); B[q + 2] = half(wd); B[q + 3] = half(hole.sD[o]);
    }
    U.tN.value = tex(N, THREE.RGBAFormat, THREE.HalfFloatType, true); U.tA.value = tex(A, THREE.RGBAFormat, THREE.HalfFloatType, true); U.tB.value = tex(B, THREE.RGBAFormat, THREE.HalfFloatType, true);
    const d = hole.def, dir = hole.teeDir + 0.0, l = Math.hypot(hole.gx, hole.gz); U.uStripe.value.set(hole.gx / l, hole.gz / l, 1.15 + 0.3 * Math.sin(d.n * 3), d.n % 3 === 0 ? 0 : 1); void dir;
    U.uPin.value.set(hole.pin.x, hole.pin.y, hole.pin.z); U.uGreenC.value.set(hole.gx, hole.gz); const s = d.sea && d.sea[0]; this.uG.uSeaCw.value = s ? s.cw : -40; this.uG.uBeach.value = s && s.beach ? 1 : 0; this.sea.visible = !!d.sea;
  }

  /** The country round the hole: rings that start exactly at its edge and run out to the hills. */
  surround(hole) {
    if (this.far) { this.group.remove(this.far); this.far.geometry.dispose(); }
    const E = [], step = 5, zx = [X0, X0 + W], zz = [Z0, Z0 + L]; for (let x = zx[0]; x < zx[1]; x += step) E.push([x, zz[0], 0, -1]); for (let z = zz[0]; z < zz[1]; z += step) E.push([zx[1], z, 1, 0]); for (let x = zx[1]; x > zx[0]; x -= step) E.push([x, zz[1], 0, 1]); for (let z = zz[1]; z > zz[0]; z -= step) E.push([zx[0], z, -1, 0]);
    const R = [0, 4, 9, 16, 25, 36, 50, 68, 90, 118, 152, 195, 250, 320, 410, 520, 660, 840, 1080, 1400, 1800, 2350, 3100, 4200], n = E.length, P = new Float32Array(n * R.length * 3), cx = X0 + W / 2, cz = Z0 + L / 2;
    for (let k = 0; k < R.length; k++) for (let i = 0; i < n; i++) {
      const e = E[i], r = R[k], a = Math.atan2(e[1] - cz, e[0] - cx), t = Math.min(1, r / 260), dx = e[2] * (1 - t) + Math.cos(a) * t, dz = e[3] * (1 - t) + Math.sin(a) * t; let ox = 0, oz = 0; if (e[2] && t < 1) { /* corners open up smoothly */ } ox = dx * r; oz = dz * r; const x = e[0] + ox, z = e[1] + oz, q = (k * n + i) * 3; P[q] = x; P[q + 2] = z;
      P[q + 1] = r === 0 ? hole.h(x, z) : hole.farHeight(x, z) + (r < 26 ? 0 : 0) + (r > 60 ? 1.5 * smooth(60, 300, r) : 0);
    }
    const I = []; for (let k = 0; k < R.length - 1; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n, c = a + n, d = b + n; I.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); g.setAttribute('aN', g.getAttribute('normal')); const N = g.getAttribute('normal'); let up = 0; for (let i = 0; i < 40; i++) up += N.getY(i * 50); if (up < 0) { for (let i = 0; i < N.array.length; i++) N.array[i] *= -1; for (let i = 0; i < I.length; i += 3) { const q = I[i]; I[i] = I[i + 1]; I[i + 1] = q; } g.setIndex(I); }
    this.far = new THREE.Mesh(g, this.farMat); this.far.frustumCulled = false; this.far.layers.enable(1); this.group.add(this.far);
  }

  water(hole) {
    for (const m of this.lakes) { this.group.remove(m); m.geometry.dispose(); } this.lakes = []; let level = null;
    for (const l of hole.lakes) { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of l.poly) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); e = Math.max(e, p[1]); } const g = new THREE.PlaneGeometry(b - a + 4, e - c + 4, 1, 1); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, this.lakeMat); m.position.set((a + b) / 2, l.y, (c + e) / 2); m.renderOrder = 6; this.group.add(m); this.lakes.push(m); level = l.y; }
    this.level = level; this.lakeMat.uniforms.uLevel.value = level ?? 0; this.seaMat.uniforms.uLevel.value = SEA;
  }

  /** One card per tree, drawn per species. */
  trees(hole, atlas, wx) {
    const by = {}; const T = hole.trees; const far = this.tier.farTrees; for (const t of T) (by[t.sp] ??= []).push(t);
    // a thinner belt further out so the hills look wooded
    const w = Object.keys(by).filter((s) => s !== 'bush'), d = hole.def; let sd = d.n * 977; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < far; i++) { const a = rnd() * Math.PI * 2, r = 130 + Math.pow(rnd(), 1.5) * 430, x = Math.cos(a) * (r + W / 2), z = Z0 + L / 2 + Math.sin(a) * (r + L / 2); if (x > X0 - 130 && x < X0 + W + 130 && z > Z0 - 90 && z < 190) continue; if (hole.seaDist(x, z) < 30) continue; if (noise(x * 0.008 + d.n, z * 0.008) < -0.45) continue; const sp = w[Math.floor(rnd() * w.length)]; by[sp].push({ x, z, y: hole.farHeight(x, z) + 1.2 * smooth(60, 300, r) - 0.6, s: 0.95 + rnd() * 0.55, id: i }); }
    for (const s of Object.keys(this.treeMesh)) this.treeMesh[s].visible = false;
    for (const s of Object.keys(by)) {
      const L0 = by[s], n = L0.length, pos = new Float32Array(n * 4), va = new Float32Array(n * 2); L0.forEach((t, i) => { pos.set([t.x, t.y, t.z, t.s], i * 4); va.set([(Math.sin(t.x * 12.9 + t.z * 78.2) * 43758.5 % 1 + 1) % 1, 0], i * 2); });
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aPos', new THREE.InstancedBufferAttribute(pos, 4)); g.setAttribute('aVar', new THREE.InstancedBufferAttribute(va, 2)); g.instanceCount = n;
      let m = this.treeMesh[s]; if (!m) { const q = TREES[s], mk = (sh) => mat({ vertexShader: V_TREE, fragmentShader: F_TREE, side: THREE.DoubleSide, alphaToCoverage: !sh && this.tier.msaa > 0, uniforms: { ...pick(...AIR, ...SHADE, 'uWind'), tTree: { value: null }, uTree: { value: new THREE.Vector4(...q) }, uK: { value: 1 }, uGain: { value: 1 }, uShadowPass: { value: sh ? 1 : 0 } } }); m = this.treeMesh[s] = new THREE.Mesh(g, mk(false)); m.userData.shadow = mk(true); m.frustumCulled = false; m.layers.enable(1); this.group.add(m); } else { m.geometry.dispose(); m.geometry = g; }
      m.visible = true; for (const k of [m.material, m.userData.shadow]) { k.uniforms.tTree.value = atlas[s]; k.uniforms.uK.value = WEATHER[wx].treeK; k.uniforms.uGain.value = WEATHER[wx].treeGain; } }
  }

  blades() {
    const T = this.tier, S = this.tileS = 2.5, n = T.blades; this.range = T.bladeRange; if (!n) return; const P = [], B = [], I = []; let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) { const o = i * 5, x = rnd(), z = rnd(), r = rnd(), k = i / n; P.push(-0.5, 0, 0, 0.5, 0, 0, -0.42, 0.5, 0, 0.42, 0.5, 0, 0, 1, 0); for (let j = 0; j < 5; j++) B.push(x, z, r, k); I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4)); g.setIndex(I); this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(2 * 700), 2); this.tiles.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', this.tiles);
    this.bladeMat = mat({ vertexShader: V_BLADE, fragmentShader: F_BLADE, side: THREE.DoubleSide, uniforms: { ...pick(...AIR, ...SHADE, 'tH', 'tN', 'tA', 'tB', 'tNoise', 'uStripe', 'uWet', 'uGreenC', 'uWind', 'uPin'), uRange: { value: this.range }, uTileS: { value: S }, uBlade: { value: 1 } } });
    this.blade = new THREE.Mesh(g, this.bladeMat); this.blade.frustumCulled = false; this.group.add(this.blade);
  }

  /** Picks the detail of every piece of ground and the grass tiles in view. */
  update(cam, hole) {
    const c = cam.position, dir = cam.getWorldDirection(new THREE.Vector3()), fov = Math.tan(cam.fov * Math.PI / 360) * Math.max(1, cam.aspect), cut = Math.cos(Math.atan(fov * 1.25) + 0.12), n = [0, 0, 0, 0], q = this.tier.lodScale;
    const h = Math.hypot(dir.x, dir.z) || 1;
    for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) {
      const x = X0 + i * 40 + 20, z = Z0 + j * 40 + 20, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz); if (d > 60 && (dx * dir.x + dz * dir.z) / h < d * cut - 34 && Math.abs(dir.y) < 0.75) continue;
      const near = Math.max(0, d - 26), detail = hole.detail[j * 8 + i]; let l = near < 34 * q ? 0 : near < 110 * q ? 1 : near < 260 * q ? 2 : 3; if (detail && l > 1 && near < 420) l = 1; const a = this.lods[l].geometry.getAttribute('aOrg'); a.setXY(n[l]++, i * CH, j * CH);
    }
    this.lods.forEach((m, l) => { m.geometry.instanceCount = n[l]; m.visible = n[l] > 0; const a = m.geometry.getAttribute('aOrg'); a.clearUpdateRanges(); a.addUpdateRange(0, n[l] * 2); a.needsUpdate = true; });
    if (this.blade) {
      const S = this.tileS, R = this.range, i0 = Math.floor((c.x - R) / S), i1 = Math.floor((c.x + R) / S), j0 = Math.floor((c.z - R) / S), j1 = Math.floor((c.z + R) / S); let k = 0; const gh = c.y - (hole.inside(c.x, c.z) ? hole.h(c.x, c.z) : -99);
      if (gh < 9) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = (i + 0.5) * S - c.x, dz = (j + 0.5) * S - c.z, d = Math.hypot(dx, dz); if (d > R + 1 || (d > S * 1.2 && (dx * dir.x + dz * dir.z) / h < d * cut - 2)) continue; if (k < 700) this.tiles.setXY(k++, i * S, j * S); }
      this.blade.geometry.instanceCount = k; this.blade.visible = k > 0; this.tiles.clearUpdateRanges(); this.tiles.addUpdateRange(0, k * 2); this.tiles.needsUpdate = true;
    }
  }
}
function smooth(a, b, v) { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
/** Running box blur of the heights: hollows are where the blurred ground lies above the real one. */
function blur(H, r) {
  const t = new Float32Array(H.length), o = new Float32Array(H.length), k = 1 / (2 * r + 1);
  for (let j = 0; j < NZ; j++) { let s = 0; const a = j * NX; for (let i = -r; i <= r; i++) s += H[a + Math.max(0, i)]; for (let i = 0; i < NX; i++) { t[a + i] = s * k; s += H[a + Math.min(NX - 1, i + r + 1)] - H[a + Math.max(0, i - r)]; } }
  for (let i = 0; i < NX; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[Math.max(0, j) * NX + i]; for (let j = 0; j < NZ; j++) { o[j * NX + i] = s * k; s += t[Math.min(NZ - 1, j + r + 1) * NX + i] - t[Math.max(0, j - r) * NX + i]; } }
  return o;
}
