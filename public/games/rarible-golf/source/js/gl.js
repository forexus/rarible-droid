// Shared light, air and ground code for every shader in the game, so grass, trees, water and sky always agree.
import * as THREE from 'three';
import SKIES from '../skies.json';
import { W, L, X0, Z0, ST, NX, NZ } from './course.js';

export const WEATHER = {
  day:   { sun: [20.3, 18.2, 15.2], el: 47, expo: 0.45, fill: 1.15, fog: 1 / 5200, treeK: 2.6, soft: 1.0, wet: 0, warm: [1, 1, 1], treeGain: 1.85 },
  gold:  { sun: [16.5, 9.6, 4.1], el: 9, expo: 0.92, fill: 1.8, fog: 1 / 3600, treeK: 1.8, soft: 1.6, wet: 0, warm: [1, 1, 1], treeGain: 1.7 },
  storm: { sun: [0, 0, 0], el: 38, expo: 3.9, fill: 1.0, fog: 1 / 1500, treeK: 0.34, soft: 1.0, wet: 1, warm: [1, 1, 1], treeGain: 1.5 },
};
export { SKIES };

/** Uniforms every material shares (same objects, so one change reaches all of them). */
export const U = { uFill: { value: 0 },
  uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uSkyUp: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
  uSunAz: { value: 0 }, uSkyK: { value: 4 }, tSky: { value: null }, uFog: { value: 1 / 5000 }, uWet: { value: 0 }, uFlash: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) },
  tShA: { value: null }, uShA: { value: new THREE.Matrix4() }, uShAon: { value: 0 }, uShAtx: { value: new THREE.Vector2(1 / 2048, 1 / 2048) }, tShB: { value: null }, uShB: { value: new THREE.Matrix4() }, uShBon: { value: 0 }, uShBtx: { value: 1 / 1024 },
  tH: { value: null }, tN: { value: null }, tA: { value: null }, tB: { value: null }, tDet: { value: null }, tDetN: { value: null }, tNoise: { value: null },
  uStripe: { value: new THREE.Vector4(0, 1, 1, 0) }, uCam: { value: new THREE.Vector3() }, uPin: { value: new THREE.Vector3() }, uGreenC: { value: new THREE.Vector2() },
};
export const pick = (...n) => Object.fromEntries(n.map((k) => [k, U[k]]));
export const AIR = ['uTime', 'uSunDir', 'uSunCol', 'uSkyUp', 'uHor', 'uGround', 'uSunAz', 'uSkyK', 'tSky', 'uFog', 'uFlash', 'uCam'];
export const SHADE = ['tShA', 'uShA', 'uShAon', 'uShAtx', 'tShB', 'uShB', 'uShBon', 'uShBtx'];
export const GROUND = ['tH', 'tN', 'tA', 'tB', 'tDet', 'tDetN', 'tNoise', 'uStripe', 'uWet', 'uWind', 'uPin', 'uGreenC'];

const f = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + '.0'; };
export const GLSL = {
  air: /* glsl */`
    uniform float uTime, uSunAz, uSkyK, uFog, uFlash; uniform vec3 uSunDir, uSunCol, uSkyUp, uHor, uGround, uCam; uniform sampler2D tSky;
    const float PI = 3.14159265;
    vec2 skyUV(vec3 d){ float az = atan(d.x, -d.z) - uSunAz; float el = max(asin(clamp(d.y, -1., 1.)), 0.); return vec2(az / (2. * PI) + .5, 1. - pow(el / (PI * .5), .6667)); }
    vec3 skyDecode(vec3 c){ return pow(c, vec3(2.2)) * uSkyK; }
    vec3 skyAt(vec3 d, float lod){ return skyDecode(textureLod(tSky, skyUV(d), lod).rgb) * (1. + uFlash * 2.2); }
    // distance haze takes the colour of the sky behind it
    vec3 hazeCol(vec3 v){ vec3 h = normalize(vec3(v.x, max(v.y, .0) * .5 + .035, v.z)); return skyAt(h, 5.); }
    vec3 haze(vec3 col, vec3 wp){ vec3 v = wp - uCam; float d = length(v); v /= max(d, 1e-3); float t = 1. - exp(-pow(d * uFog, 1.25)); return mix(col, hazeCol(v), clamp(t, 0., .96)); }
    vec3 ambient(vec3 n){ float u = n.y * .5 + .5; return mix(uGround, mix(uHor * .75, uSkyUp, smoothstep(.45, 1., u)), smoothstep(.0, .62, u)) * (1. + uFlash * 2.); }`,
  shadow: /* glsl */`
    uniform highp sampler2DShadow tShA, tShB; uniform mat4 uShA, uShB; uniform float uShAon, uShBon, uShBtx; uniform vec2 uShAtx;
    float shA(vec3 p, float r){ if (uShAon < .5) return 1.; vec3 s = (uShA * vec4(p, 1.)).xyz; if (any(lessThan(s.xy, vec2(.002))) || any(greaterThan(s.xy, vec2(.998)))) return 1.; float v = 0.; vec2 o = uShAtx * r;
      #ifdef LITE
      return (texture(tShA, s) + texture(tShA, vec3(s.xy + o * vec2(.8, .5), s.z)) + texture(tShA, vec3(s.xy - o * vec2(.8, .5), s.z))) / 3.;
      #endif
      v += texture(tShA, s) * 2.; v += texture(tShA, vec3(s.xy + vec2(o.x, o.y * .4), s.z)); v += texture(tShA, vec3(s.xy + vec2(-o.x * .4, o.y), s.z)); v += texture(tShA, vec3(s.xy + vec2(-o.x, -o.y * .4), s.z)); v += texture(tShA, vec3(s.xy + vec2(o.x * .4, -o.y), s.z)); return v / 6.; }
    float shB(vec3 p){ if (uShBon < .5) return 1.; vec3 s = (uShB * vec4(p, 1.)).xyz; if (any(lessThan(s.xy, vec2(.01))) || any(greaterThan(s.xy, vec2(.99))) || s.z > 1.) return 1.; float v = 0.; float o = uShBtx * 1.3;
      v += texture(tShB, s) * 2.; v += texture(tShB, vec3(s.xy + vec2(o, o * .4), s.z)); v += texture(tShB, vec3(s.xy + vec2(-o * .4, o), s.z)); v += texture(tShB, vec3(s.xy + vec2(-o, -o * .4), s.z)); v += texture(tShB, vec3(s.xy + vec2(o * .4, -o), s.z)); return v / 6.; }
    float shade(vec3 p, float r){ return min(shA(p, r), shB(p)); }`,
  field: /* glsl */`
    uniform highp sampler2D tH; uniform sampler2D tN, tA, tB;
    const vec2 F0 = vec2(${f(X0)}, ${f(Z0)}), FS = vec2(${f(W)}, ${f(L)}); const float TX = ${f(ST)}; const ivec2 FN = ivec2(${NX}, ${NZ});
    vec2 fuv(vec2 p){ return ((p - F0) / TX + .5) / vec2(FN); }
    float hAt(vec2 p){ vec2 q = clamp((p - F0) / TX, vec2(0.), vec2(FN - 2) + .999); ivec2 i = ivec2(q); vec2 a = q - vec2(i); float h0 = texelFetch(tH, i, 0).r, h1 = texelFetch(tH, i + ivec2(1, 0), 0).r, h2 = texelFetch(tH, i + ivec2(0, 1), 0).r, h3 = texelFetch(tH, i + ivec2(1, 1), 0).r; return mix(mix(h0, h1, a.x), mix(h2, h3, a.x), a.y); }`,
  // colour of the turf before light: rough, fairway, green ... with mowing stripes and natural patches
  turf: /* glsl */`
    uniform vec4 uStripe; uniform float uWet; uniform sampler2D tNoise; uniform vec2 uGreenC;
    struct Turf { vec3 col; float fair, green, sand, tee, path, straw, semi, deep, fringe; };
    vec3 mac(vec2 p){ return vec3(texture(tNoise, p / 173.).r, texture(tNoise, p / 41. + .37).g, texture(tNoise, p / 9.7 + .71).b); }
    Turf turfAt(vec2 p, vec4 A, vec4 B, vec3 n0, vec3 view, float aa){
      Turf t; float e = max(aa, .02);
      t.fair = 1. - smoothstep(-e, e, A.r); t.green = 1. - smoothstep(-e, e, A.g); t.fringe = 1. - smoothstep(1.3 - e, 1.3 + e, A.g); t.sand = 1. - smoothstep(-e, e, A.b + (n0.z - .5) * .16); t.tee = 1. - smoothstep(-e, e, B.r); t.path = 1. - smoothstep(-e, e, B.g + (n0.z - .5) * .10);
      t.semi = 1. - smoothstep(2.0 - e, 2.0 + e, min(A.r, A.g - 1.8)); t.semi = max(t.semi, 1. - smoothstep(1.2, 1.8, B.r)); t.deep = smoothstep(13., 20., min(A.r, A.g + 2.) + (n0.y - .5) * 9.); t.straw = smoothstep(.42, .78, B.b + (n0.z - .5) * .5 + (n0.y - .5) * .35) * smoothstep(5., 10., A.r);
      vec3 rough = mix(vec3(.052, .098, .020), vec3(.078, .118, .026), n0.y); rough = mix(rough, vec3(.105, .125, .034), smoothstep(.55, .95, n0.x) * .45);
      vec3 deepc = mix(vec3(.054, .094, .020), vec3(.118, .126, .040), smoothstep(.45, .85, n0.y * .6 + n0.x * .4)); 
      vec3 semi = mix(vec3(.062, .120, .024), vec3(.080, .132, .028), n0.y);
      vec3 fair = mix(vec3(.080, .150, .030), vec3(.105, .172, .038), n0.y * .7 + n0.x * .3);
      vec3 grn = mix(vec3(.105, .192, .046), vec3(.122, .206, .054), n0.y);
      // mowing: blades lean away from or towards you, so the stripes flip when you look from the other side
      vec2 vh = normalize(view.xz + 1e-4); vec2 d = uStripe.xy, d2 = vec2(-d.y, d.x); float ss = clamp(1. - aa * .55, 0., 1.);
      float a = dot(p, d2) / 4.6, b = dot(p, normalize(d + d2 * uStripe.z)) / 4.6; float w = clamp(aa / 4.6 * 1.6, .012, .5);
      #define SQ(x, w) (smoothstep(-(w), (w), abs(fract(x) - .5) - .25) * 2. - 1.)
      float s1 = SQ(a, w), s2 = SQ(b, w); float along = dot(vh, d);
      float st = (s1 * .62 + s2 * .38 * uStripe.w) * (.55 + .45 * abs(along)) * clamp(along * 3.5, -1., 1.); fair *= 1. + st * .155 * ss;
      vec2 g2 = normalize(vec2(d.x + d2.x * .9, d.y + d2.y * .9)); float ga = dot(p, vec2(-g2.y, g2.x)) / 1.35; float gw = clamp(aa / 1.35 * 1.5, .012, .5); float gs = SQ(ga, gw) * clamp(dot(vh, g2) * 3.5, -1., 1.) * clamp(1. - aa * 1.4, 0., 1.); grn *= 1. + gs * .11;
      float ta = SQ(p.x / 1.25, clamp(aa * 1.2, .012, .5)) * clamp(-vh.y * 3.5, -1., 1.); vec3 teec = fair / (1. + st * .155 * ss) * (1. + ta * .12 * ss);
      vec3 c = mix(rough, deepc, t.deep); c = mix(c, semi, t.semi); c = mix(c, fair, t.fair * (1. - step(A.g, 1.3))); c = mix(c, mix(fair, grn, .35) * .94, t.fringe); c = mix(c, grn, t.green); c = mix(c, teec, t.tee); c *= .84 + .32 * n0.x; 
      t.col = c * (1. - uWet * .22); return t; }`,
};

/** ACES-like film curve, the same for every weather. */
export const FILM = /* glsl */`vec3 film(vec3 x){ const mat3 a = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777), b = mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x = a * x; x = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .4329510) + .238081); return clamp(b * x, 0., 1.); }`;

/** Physically lit three.js materials (golfer, flag, clubhouse) use the same sun, shadow and haze. */
export function tame(mat, opts = {}) {
  mat.fog = false;
  mat.onBeforeCompile = (s) => {
    for (const k of [...AIR, ...SHADE, 'uFill']) s.uniforms[k] = U[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.)).xyz;');
    let fs = s.fragmentShader.replace('#include <common>', '#include <common>\n#define PI_ALT\nvarying vec3 vWP; uniform float uFill;\n' + GLSL.air.replace('const float PI = 3.14159265;', '').replace(/uniform vec3 uSunDir, uSunCol, uSkyUp, uHor, uGround, uCam;/, 'uniform vec3 uSunDir, uSunCol, uSkyUp, uHor, uGround, uCam;') + GLSL.shadow);
    fs = fs.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= ${opts.noShadow ? '1.' : 'shade(vWP + normalize(cross(dFdx(vWP), dFdy(vWP))) * .012, 1.)'};`));
    fs = fs.replace('#include <opaque_fragment>', `${opts.trans ? 'outgoingLight += diffuseColor.rgb * uSunCol * max(0., -dot(normalize(cross(dFdx(vWP), dFdy(vWP))) * sign(dot(cross(dFdx(vWP), dFdy(vWP)), uCam - vWP)), uSunDir)) * ' + opts.trans + ';' : ''}\noutgoingLight += diffuseColor.rgb * uFill * max(0., dot(normal, vec3(.38, .42, .824)));\noutgoingLight = haze(outgoingLight, vWP);\n#include <opaque_fragment>`);
    s.fragmentShader = fs; if (opts.patch) opts.patch(s);
  };
  mat.customProgramCacheKey = () => 'rg' + JSON.stringify({ n: opts.noShadow, t: opts.trans, k: opts.key });
  return mat;
}
