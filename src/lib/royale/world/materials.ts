// Shared stylised (Fortnite-like) materials.
import * as THREE from "three";
import { dirtTex, grassTex, paveTex, rockTex, sandTex } from "./textures";

let grad: THREE.DataTexture | null = null;
/** 4-step toon ramp, bright and soft */
export function toonGradient() {
  if (grad) return grad;
  const d = new Uint8Array([120, 170, 220, 255]);
  grad = new THREE.DataTexture(d, d.length, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter;
  grad.needsUpdate = true;
  return grad;
}

export const shared = { time: { value: 0 } };

/** top-down cutaway: hides roofs/upper floors around the player and anything between camera and player */
export const cut = {
  uPlayer: { value: new THREE.Vector3(0, -9999, 0) },
  uCam: { value: new THREE.Vector3(0, 9999, 0) },
  uIndoor: { value: 0 },
  /** local up (the planet's up changes with where you stand) */
  uUp: { value: new THREE.Vector3(0, 1, 0) },
  /** radius of the opened-up roof while indoors */
  uIndoorR: { value: 34 },
  /** scales the see-through cylinder between camera and player */
  uCutK: { value: 1 },
};
export const CUT_GLSL = `
uniform vec3 uPlayer; uniform vec3 uCam; uniform float uIndoor; uniform vec3 uUp; uniform float uIndoorR; uniform float uCutK;
float rrCut(vec3 w, float radius){
  vec3 rel = w - uPlayer;
  float hy = dot(rel, uUp);
  float hd = length(rel - uUp * hy);
  if (uIndoor > 0.5 && hy > 2.95 && hd < uIndoorR) return 1.0;
  vec3 a = uPlayer + uUp;
  vec3 ab = uCam - a;
  float t = clamp(dot(w - a, ab) / dot(ab, ab), 0.0, 1.0);
  float d = length(w - (a + ab * t));
  float rr = radius * uCutK;
  if (hy > 2.6 && d < rr + t * rr * 1.4) return 1.0;
  return 0.0;
}
`;
function addCut(s: { uniforms: Record<string, THREE.IUniform> ; fragmentShader: string }, radius: number) {
  s.uniforms.uPlayer = cut.uPlayer;
  s.uniforms.uCam = cut.uCam;
  s.uniforms.uIndoor = cut.uIndoor;
  s.uniforms.uUp = cut.uUp;
  s.uniforms.uIndoorR = cut.uIndoorR;
  s.uniforms.uCutK = cut.uCutK;
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", "#include <common>\n" + CUT_GLSL)
    .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (rrCut(vWPos, " + radius.toFixed(1) + ") > 0.5) discard;");
}
export { addCut };

/** Painterly-realistic base material (lit by the sky environment map + golden-hour sun). */
export function stylized(p: THREE.MeshStandardMaterialParameters & { gradientMap?: unknown } = {}) {
  const { gradientMap: _g, ...rest } = p;
  void _g;
  return new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, ...rest });
}

// Aerial haze: linear fog reads as a wall; this thickens gently from the near distance and never fully hides the far hills.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
  "float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );",
  "float fogT = clamp( ( vFogDepth - fogNear ) / ( fogFar - fogNear ), 0.0, 1.0 ); float fogFactor = ( 1.0 - exp( - fogT * 1.7 ) ) * 1.1;",
);

/** world-space value-noise helpers injected into shaders */
export const NOISE_GLSL = `
float rrHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float rrNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(rrHash(i), rrHash(i+vec2(1,0)), f.x), mix(rrHash(i+vec2(0,1)), rrHash(i+vec2(1,1)), f.x), f.y); }
float rrFbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*rrNoise(p); p*=2.03; a*=0.5; } return s; }
`;

/** terrain: painted grass / sand / rock / dirt textures blended by height and slope, tinted by biome colours */
export function terrainMaterial(paved: THREE.Vector4 = new THREE.Vector4(0, 0, 0, 0)) {
  const m = stylized({ vertexColors: true, roughness: 0.96 });
  m.onBeforeCompile = (s) => {
    s.uniforms.tPave = { value: paveTex() };
    s.uniforms.uPaved = { value: paved };
    s.uniforms.tGrass = { value: grassTex() };
    s.uniforms.tSand = { value: sandTex() };
    s.uniforms.tRock = { value: rockTex() };
    s.uniforms.tDirt = { value: dirtTex() };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * normal);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D tGrass; uniform sampler2D tSand; uniform sampler2D tRock; uniform sampler2D tDirt; uniform sampler2D tPave; uniform vec4 uPaved;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n" + NOISE_GLSL)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 uv = vWPos.xz;
        float n1 = rrFbm(uv * 0.03);
        float n2 = rrFbm(uv * 0.21);
        vec3 grass = texture2D(tGrass, uv / 7.0).rgb * 0.6 + texture2D(tGrass, uv / 23.0 + 0.37).rgb * 0.4;
        vec3 sand = texture2D(tSand, uv / 9.0).rgb;
        vec3 dirt = texture2D(tDirt, uv / 6.0).rgb;
        vec3 rock = mix(texture2D(tRock, vWPos.xy / 14.0).rgb, texture2D(tRock, vWPos.zy / 14.0).rgb, abs(vWNorm.x));
        rock = mix(rock, texture2D(tRock, uv / 14.0).rgb, smoothstep(0.6, 0.9, vWNorm.y));
        vec3 biome = diffuseColor.rgb;
        // grass tinted by the biome colour (jungle darker, meadows lighter)
        float lum = dot(biome, vec3(0.3, 0.59, 0.11));
        vec3 g = grass * mix(vec3(0.82), vec3(1.15), smoothstep(0.18, 0.45, lum)) * (0.88 + 0.24 * n1);
        g = mix(g, dirt, smoothstep(0.66, 0.8, n2) * 0.55);
        float sandW = 1.0 - smoothstep(1.6, 3.2, vWPos.y + (n2 - 0.5) * 1.5);
        vec3 c = mix(g, sand, sandW);
        float under = 1.0 - smoothstep(-0.3, 0.4, vWPos.y);
        c = mix(c, sand * vec3(0.72, 0.86, 0.82), under);
        float steep = 1.0 - smoothstep(0.58, 0.8, vWNorm.y);
        float high = smoothstep(330.0, 440.0, vWPos.y + n1 * 40.0);
        c = mix(c, rock, max(steep * step(0.5, vWPos.y), high));
        if (vWPos.y > 470.0) c *= vec3(0.62, 0.58, 0.58);
        vec2 pq = step(uPaved.xy, vWPos.xz) * step(vWPos.xz, uPaved.zw);
        c = mix(c, texture2D(tPave, uv / 12.0).rgb * (0.92 + 0.12 * n2), pq.x * pq.y);
        diffuseColor.rgb = c;
        `,
      );
  };
  return m;
}

/**
 * One material for all static architecture. Per-vertex `aStyle`:
 * 0 plain, 1 glass facade, 2 plaster wall with windows, 3 emissive (lava/lamps), 4 pool water, 5 stairs stripes
 */
export function architectureMaterial() {
  const m = stylized({ vertexColors: true, roughness: 0.8 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = shared.time;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aStyle;\nvarying float vStyle;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStyle = aStyle;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * normal);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vStyle;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n" + NOISE_GLSL)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float side = step(abs(vWNorm.y), 0.5);
        float u = abs(vWNorm.x) > 0.5 ? vWPos.z : vWPos.x;
        vec3 emissiveBoost = vec3(0.0);
        // weathering / grime so walls and roofs don't read as flat plastic
        float grime = rrFbm(vec2(u, vWPos.y) * 0.35 + vWPos.xz * 0.02);
        diffuseColor.rgb *= 0.86 + 0.2 * grime;
        if (vWNorm.y > 0.5) diffuseColor.rgb *= 0.92 + 0.12 * rrNoise(vWPos.xz * 1.3);
        if (vStyle > 0.5 && vStyle < 1.5 && side > 0.5) {
          float fl = fract(vWPos.y / 4.0);
          float mul = fract(u / 3.0);
          float frame = step(fl, 0.16) + step(mul, 0.06);
          vec3 glass = diffuseColor.rgb * (0.65 + 0.5 * smoothstep(0.1, 1.0, fl)) + vec3(0.06, 0.1, 0.16);
          float lit = step(0.83, fract(sin(dot(floor(vec2(u / 3.0, vWPos.y / 4.0)), vec2(12.9898, 78.233))) * 43758.5453));
          glass += lit * vec3(0.25, 0.22, 0.1);
          diffuseColor.rgb = mix(glass, vec3(0.86, 0.88, 0.9), clamp(frame, 0.0, 1.0));
        } else if (vStyle > 1.5 && vStyle < 2.5 && side > 0.5) {
          float fl = fract((vWPos.y + 0.2) / 3.6);
          float cw = fract(u / 3.4);
          float win = step(0.32, fl) * step(fl, 0.78) * step(0.28, cw) * step(cw, 0.72);
          float frame = step(0.28, fl) * step(fl, 0.82) * step(0.24, cw) * step(cw, 0.76) - win;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.55, 0.72) + 0.25 * fl, win);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.97), frame);
        } else if (vStyle > 2.5 && vStyle < 3.5) {
          float f = 0.6 + 0.4 * sin(uTime * 2.0 + vWPos.x * 0.15 + vWPos.z * 0.11);
          emissiveBoost = diffuseColor.rgb * (1.2 + f);
        } else if (vStyle > 3.5 && vStyle < 4.5) {
          float c = sin(vWPos.x * 1.7 + uTime * 1.5) * sin(vWPos.z * 1.9 - uTime * 1.2);
          diffuseColor.rgb += smoothstep(0.75, 0.95, c) * 0.35;
          emissiveBoost = diffuseColor.rgb * 0.35;
        } else if (vStyle > 4.5) {
          float st = fract(dot(vWPos.xz, vec2(1.0)) * 0.0 + vWPos.y / 0.2);
          diffuseColor.rgb *= 0.88 + 0.18 * step(0.5, st);
        }
        `
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += emissiveBoost;");
    addCut(s, 7.0);
  };
  return m;
}

/** add the top-down cutaway to any standard material (used for imported city models) */
export function cutMaterial(m: THREE.MeshStandardMaterial) {
  if (!m || m.userData.rrCut) return m;
  m.userData.rrCut = true;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey();
  // the wrapper's source is the same for every material: keep the inner shader's key in the cache key
  m.customProgramCacheKey = () => "rrCut|" + prevKey;
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWPos;");
    addCut(s, 7.0);
  };
  m.needsUpdate = true;
  return m;
}

// ------------------------------------------------------------------------------------------------
// Greyscale world: the city, the ground, the props and the vehicles are drawn in neutral greys; the
// fighters, the weapons, the water, the sky and the effects keep their colour. Materials opt in with
// the GREY_WORLD define (set by greySweep on everything under the world's groups).
THREE.ShaderChunk.tonemapping_fragment =
  "#ifdef GREY_WORLD\n{ float rrL = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor.rgb = vec3(rrL); }\n#endif\n" + THREE.ShaderChunk.tonemapping_fragment;
const greySeen = new WeakSet<THREE.Material>();
/** the streets keep their look (asphalt, kerbs, pavement, markings) */
const STREET = /road|street|asphalt|pave|walk|kerb|curb|mark|lane|cross|paint|water/i;
export function greyMat(m: THREE.Material | null | undefined) {
  if (!m || greySeen.has(m)) return;
  greySeen.add(m);
  if (STREET.test(m.name)) return;
  const sm = m as THREE.ShaderMaterial;
  if (sm.isShaderMaterial && !sm.fragmentShader.includes("tonemapping_fragment")) {
    // hand-written shaders: desaturate the final colour at the end of main()
    const k = sm.fragmentShader.lastIndexOf("}");
    if (k > 0) sm.fragmentShader = sm.fragmentShader.slice(0, k) + "\n#ifdef GREY_WORLD\n{ float rrL = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor.rgb = vec3(rrL); }\n#endif\n}" + sm.fragmentShader.slice(k + 1);
  }
  m.defines = { ...(m.defines ?? {}), GREY_WORLD: 1 };
  m.needsUpdate = true;
}
/** flag every material under these groups (cheap to call again: new meshes that streamed in get picked up) */
export function greySweep(groups: (THREE.Object3D | null | undefined)[]) {
  for (const g of groups)
    g?.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mm) return;
      if (Array.isArray(mm)) mm.forEach(greyMat);
      else greyMat(mm);
    });
}
