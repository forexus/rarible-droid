// Shared shader pieces, the four skies and what the light does in each of them.
import * as THREE from 'three'; import SK from '../skies.json';
export const U = { uT: { value: 0 }, uSunD: { value: new THREE.Vector3(0, 0.5, 1) }, uSunC: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uSkyA: { value: null }, uSkyB: { value: null }, uMix: { value: 0 }, uK: { value: new THREE.Vector2(4, 4) }, uAz: { value: 0 }, uFl: { value: 0 }, uFlD: { value: new THREE.Vector3(0, 0.3, 1) }, uHaze: { value: 1 }, uSkyDim: { value: 1 } };
// sun: light on a surface facing it; css: colour of light scattered in the water; deep: water without it
export const WX = {
  day: { sun: [19.0, 17.0, 14.2], el: 47, expo: 0.300, css: [0.010, 0.118, 0.128], deep: [0.0012, 0.011, 0.020], haze: 0.9, sat: 1.10 },
  gold: { sun: [12.5, 7.6, 3.4], el: 11, expo: 0.42, css: [0.012, 0.092, 0.088], deep: [0.0014, 0.010, 0.017], haze: 1.2, sat: 1.10 },
  storm: { sun: [0.16, 0.18, 0.20], el: 38, expo: 2.75, css: [0.012, 0.085, 0.085], deep: [0.0016, 0.012, 0.017], haze: 1.6, sat: 0.95, rain: 1 },
  night: { sun: [0.62, 0.72, 0.86], el: 27, expo: 3.10, css: [0.006, 0.070, 0.095], deep: [0.0008, 0.009, 0.020], haze: 1.0, sat: 1.05 },
};
for (const k in WX) Object.assign(WX[k], { K: SK[k].K, up: SK[k].up, hor: SK[k].hor });
export const sm = (o) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...o });
export const FS = 'in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
export const skyGLSL = `uniform sampler2D uSkyA, uSkyB; uniform float uMix, uAz, uFl, uSkyDim; uniform vec2 uK; uniform vec3 uFlD;
vec3 skyT(sampler2D t, float K, vec2 q, float l){ vec3 c = textureLod(t, q, l).rgb; return pow(c, vec3(2.2)) * K; }
vec3 sky(vec3 d, float l){ float az = atan(d.x, d.z) - uAz, el = asin(clamp(d.y, 0., 1.)); vec2 q = vec2(fract(az / 6.2831853 + .5), pow(el / 1.5707963, .6666667)); q.y = clamp(q.y, .004, .996); vec3 c = uMix < .002 ? skyT(uSkyA, uK.x, q, l) : uMix > .998 ? skyT(uSkyB, uK.y, q, l) : mix(skyT(uSkyA, uK.x, q, l), skyT(uSkyB, uK.y, q, l), uMix); if (uFl > .001) c += uFl * vec3(.50, .56, .72) * (.10 + 1.5 * exp((dot(d, uFlD) - 1.) * 9.)) * .55; return c * uSkyDim; }`;
export const HASH = `float h11(float p){ return fract(sin(p * 127.1) * 43758.5453); } float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } vec2 h22(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }`;
export const pickU = (...n) => Object.fromEntries(n.map((k) => [k, U[k]]));
export const SKYU = ['uSkyA', 'uSkyB', 'uMix', 'uAz', 'uFl', 'uSkyDim', 'uK', 'uFlD'];
