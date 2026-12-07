// Tropical water, sky dome, sun + shadows, clouds, and animated features (lava, waterfall, fires, smoke).
import * as THREE from "three";
import type { World } from "./world";
import { shared, stylized } from "./materials";
import { CURVE_GLSL } from "./curve";

// golden hour: low warm sun, teal sky, peach horizon haze
export const SKY = {
  horizon: new THREE.Color("#e9cdb2"),
  zenith: new THREE.Color("#3f7f9c"),
  warm: new THREE.Color("#f2a77a"),
  fog: new THREE.Color("#b9c3bb"),
};
/** night matches: call setNight() before the sky and the water are built */
export const NIGHT = { on: false };
export function setNight(on: boolean) {
  NIGHT.on = on;
  if (on) {
    SKY.horizon.set("#131c2b"); SKY.zenith.set("#03060d"); SKY.warm.set("#27324a"); SKY.fog.set("#0b111a");
  } else {
    SKY.horizon.set("#e9cdb2"); SKY.zenith.set("#3f7f9c"); SKY.warm.set("#f2a77a"); SKY.fog.set("#b9c3bb");
  }
}
export const SUN_DIR = new THREE.Vector3(-0.62, 0.36, 0.55).normalize();

function depthTexture(world: World) {
  const R = 1024;
  const d = new Uint8Array(R * R);
  const step = (world.res - 1) / R;
  for (let z = 0; z < R; z++)
    for (let x = 0; x < R; x++) {
      const h = world.heights[Math.round(z * step) * world.res + Math.round(x * step)];
      d[z * R + x] = Math.max(0, Math.min(255, Math.round((h + 40) * (255 / 50))));
    }
  const t = new THREE.DataTexture(d, R, R, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const GERSTNER = /* glsl */ `
  // direction (x,z), wavelength, steepness
  const int NW = 5;
  vec4 W[5] = vec4[5](
    vec4(0.80, 0.60, 64.0, 0.22), vec4(0.30, 0.95, 37.0, 0.24), vec4(-0.55, 0.83, 21.0, 0.26),
    vec4(0.97, -0.24, 11.0, 0.22), vec4(-0.20, -0.98, 6.5, 0.18));
  vec3 gerstner(vec2 p, float t, float amp, out vec3 nrm, out float crest) {
    vec3 o = vec3(0.0); vec3 n = vec3(0.0, 1.0, 0.0); crest = 0.0;
    for (int i = 0; i < NW; i++) {
      vec2 d = normalize(W[i].xy); float L = W[i].z; float q = W[i].w;
      float k = 6.28318 / L; float c = sqrt(9.8 / k); float a = q / k * amp;
      float f = k * (dot(d, p) - c * t);
      float cf = cos(f), sf = sin(f);
      o.x += d.x * a * cf; o.z += d.y * a * cf; o.y += a * sf;
      n.x -= d.x * k * a * cf; n.z -= d.y * k * a * cf; n.y -= q * amp * sf;
      crest += max(0.0, sf) * q * amp;
    }
    nrm = normalize(n);
    return o;
  }
`;

export class Water {
  readonly mesh: THREE.Mesh;
  readonly far: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private farMat: THREE.ShaderMaterial;

  constructor(world: World) {
    const depth = depthTexture(world);
    const make = (far: boolean) =>
      new THREE.ShaderMaterial({
        transparent: true,
        fog: true,
        defines: far ? { FAR: 1 } : {},
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uDepth: { value: depth },
            uSize: { value: world.size },
            uSun: { value: SUN_DIR },
            uH: { value: SKY.horizon },
            uZ: { value: SKY.zenith },
            uWarm: { value: SKY.warm },
            uWave: { value: 1 },
            uTime: { value: 0 },
            uHigh: { value: 0 },
          },
        ]),
        vertexShader: /* glsl */ `
          uniform float uTime; uniform float uWave; uniform sampler2D uDepth; uniform float uSize;
          varying vec3 vW; varying vec3 vN; varying float vCrest; varying float vDepth;
          #include <fog_pars_vertex>
          ${CURVE_GLSL}
          ${GERSTNER}
          void main(){
            vec4 w = modelMatrix * vec4(position, 1.0);
            vec2 uv = (w.xz + uSize * 0.5) / uSize;
            float terr = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? -60.0 : texture2D(uDepth, uv).r * 50.0 - 40.0;
            vDepth = max(0.0, -terr);
            vec3 n = vec3(0.0, 1.0, 0.0); float crest = 0.0;
            #ifndef FAR
              float dc = length(w.xz - cameraPosition.xz);
              // waves calm down in the shallows and far from the camera (no shimmering)
              float amp = uWave * mix(0.35, 1.0, smoothstep(0.5, 9.0, vDepth)) * (1.0 - smoothstep(700.0, 1200.0, dc));
              vec3 g = gerstner(w.xz, uTime, amp, n, crest);
              w.xyz += g;
            #endif
            vN = n; vCrest = crest; vW = w.xyz;
            vec4 mvPosition = viewMatrix * rrCurve(w);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uDepth; uniform float uSize; uniform vec3 uSun; uniform vec3 uH; uniform vec3 uZ; uniform vec3 uWarm; uniform float uTime; uniform float uHigh;
          varying vec3 vW; varying vec3 vN; varying float vCrest; varying float vDepth;
          #include <fog_pars_fragment>
          float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hsh(i), hsh(i + vec2(1,0)), f.x), mix(hsh(i + vec2(0,1)), hsh(i + vec2(1,1)), f.x), f.y); }
          // micro ripples: analytic sum of small waves in many directions
          vec3 ripples(vec2 p, float t) {
            vec2 g = vec2(0.0);
            for (int i = 0; i < 7; i++) {
              float a = float(i) * 2.399 + 0.3; vec2 d = vec2(cos(a), sin(a));
              float k = 1.3 + float(i) * 0.9; float s = 1.0 / (1.0 + float(i) * 0.7);
              g += d * cos(dot(d, p) * k + t * (1.2 + float(i) * 0.35)) * k * s;
            }
            return normalize(vec3(-g.x * 0.045, 1.0, -g.y * 0.045));
          }
          vec3 skyCol(vec3 d) {
            float h = max(d.y, 0.0);
            vec3 c = mix(uH, uZ, pow(smoothstep(-0.02, 0.6, h), 0.7));
            vec2 dh = d.xz / max(length(d.xz), 1e-4); vec2 sh = uSun.xz / max(length(uSun.xz), 1e-4);
            c = mix(c, uWarm, (1.0 - smoothstep(0.0, 0.35, h)) * (0.35 + 0.55 * pow(max(dot(dh, sh), 0.0), 3.0)));
            return c;
          }
          void main(){
            vec3 v = normalize(cameraPosition - vW);
            float dist = length(cameraPosition - vW);
            vec3 rp = ripples(vW.xz * 0.9, uTime);
            float rk = 1.0 - smoothstep(60.0, 700.0, dist);
            vec3 n = normalize(vN + (rp - vec3(0.0, 1.0, 0.0)) * rk);
            float depth = vDepth;
            // body colour: light absorbed with depth, sandy floor glows through the shallows
            vec3 deep = vec3(0.008, 0.075, 0.13);
            vec3 mid = vec3(0.02, 0.26, 0.36);
            vec3 shallow = vec3(0.13, 0.58, 0.58);
            vec3 sand = vec3(0.86, 0.80, 0.62);
            vec3 body = mix(mix(sand * 0.9, shallow, smoothstep(0.0, 1.6, depth)), mid, smoothstep(1.5, 9.0, depth));
            body = mix(body, deep, smoothstep(8.0, 45.0, depth));
            float caus = vn(vW.xz * 0.45 + uTime * 0.35) * vn(vW.zx * 0.6 - uTime * 0.27);
            body += smoothstep(0.32, 0.6, caus) * 0.22 * (1.0 - smoothstep(0.5, 6.0, depth));
            // subsurface glow through backlit wave crests
            float sss = pow(max(dot(v, -uSun), 0.0), 3.0) * 0.5 + 0.5 * max(0.0, dot(n, uSun));
            body += vec3(0.05, 0.42, 0.38) * vCrest * sss * 0.9;
            // wave relief: light the facets so swells read even from straight above
            body *= 0.72 + 0.42 * max(dot(n, normalize(uSun + vec3(0.0, 1.2, 0.0))), 0.0);
            // reflection (Schlick fresnel)
            vec3 r = reflect(-v, n);
            r.y = abs(r.y);
            float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
            vec3 col = mix(body, skyCol(r), clamp(fres * 1.15, 0.0, 0.92));
            // sun glitter
            vec3 hv = normalize(uSun + v);
            float nh = max(dot(n, hv), 0.0);
            col += vec3(1.0, 0.86, 0.62) * (pow(nh, 900.0) * 9.0 + pow(nh, 120.0) * 0.7) * (0.6 + 0.4 * rk);
            // foam: whitecaps on steep crests, breaking swell bands on the beach, and a lapping edge
            float fn = vn(vW.xz * 0.7 + uTime * 0.25) * 0.65 + vn(vW.xz * 2.3 - uTime * 0.4) * 0.35;
            float cap = smoothstep(0.62, 0.95, vCrest + fn * 0.35) * smoothstep(3.0, 12.0, depth);
            float band = sin(depth * 3.2 - uTime * 1.6 + fn * 2.0) * 0.5 + 0.5;
            float surf = smoothstep(0.6, 0.92, band) * (1.0 - smoothstep(0.3, 3.2, depth)) * smoothstep(0.25, 0.45, fn);
            float edge = 1.0 - smoothstep(0.0, 0.7 + 0.35 * sin(uTime * 1.3 + vW.x * 0.07), depth);
            float foam = clamp(cap * 0.8 + surf * 0.85 + edge * smoothstep(0.25, 0.6, fn + 0.25), 0.0, 1.0);
            col = mix(col, vec3(0.95, 0.97, 0.96), foam);
            float alpha = mix(0.5, 0.97, smoothstep(0.25, 7.0, depth));
            alpha = max(alpha, foam * 0.95);
            alpha = max(alpha, fres * 0.9);
            // from orbit the open ocean is drawn by the planet globe; keep only the island's waters
            alpha *= 1.0 - uHigh * smoothstep(3400.0, 5200.0, length(vW.xz));
            gl_FragColor = vec4(col, alpha);
            #include <fog_fragment>
          }`,
      });
    this.mat = make(false);
    this.farMat = make(true);
    this.mat.uniforms.uTime = shared.time;
    this.farMat.uniforms.uTime = shared.time;
    const g = new THREE.PlaneGeometry(1600, 1600, 400, 400);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    const fg = new THREE.RingGeometry(790, 32000, 96, 6);
    fg.rotateX(-Math.PI / 2);
    this.far = new THREE.Mesh(fg, this.farMat);
    this.far.renderOrder = 2;
    this.far.frustumCulled = false;
  }

  update(cam: THREE.Vector3) {
    const snap = 4;
    this.mesh.position.set(Math.round(cam.x / snap) * snap, 0, Math.round(cam.z / snap) * snap);
    this.far.position.copy(this.mesh.position);
    this.far.position.y = -0.05;
    const hi = THREE.MathUtils.smoothstep(cam.y, 1200, 3500);
    this.mat.uniforms.uHigh.value = hi;
    this.farMat.uniforms.uHigh.value = hi;
  }
}

export class Sky {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly dome: THREE.Mesh;
  private clouds: THREE.InstancedMesh;
  private cloudData: { x: number; z: number; y: number; s: number; v: number }[] = [];
  private tmp = new THREE.Object3D();
  private mist: THREE.Sprite[] = [];

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer, mistSpots: { x: number; y: number; z: number; r: number }[] = [], opts: { clouds?: boolean } = {}) {
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uH: { value: SKY.horizon }, uZ: { value: SKY.zenith }, uSun: { value: SUN_DIR }, uWarm: { value: SKY.warm }, uSpace: { value: 0 }, uNight: { value: NIGHT.on ? 1 : 0 } },
      vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w*0.99999; }",
      fragmentShader: `uniform vec3 uH; uniform vec3 uZ; uniform vec3 uSun; uniform vec3 uWarm; uniform float uSpace; uniform float uNight; varying vec3 vD;
        float starHash(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vD);
          float h = max(d.y, 0.0);
          float s = max(dot(d, uSun), 0.0);
          // teal zenith -> warm peach horizon, warmer toward the sun
          vec3 c = mix(uH, uZ, pow(smoothstep(-0.02, 0.6, h), 0.7));
          vec2 dh = d.xz / max(length(d.xz), 1e-4); vec2 sh = uSun.xz / max(length(uSun.xz), 1e-4);
          float towardSun = pow(max(dot(dh, sh), 0.0), 3.0);
          c = mix(c, uWarm, (1.0 - smoothstep(0.0, 0.35, h)) * (0.35 + 0.55 * towardSun));
          c += vec3(1.0, 0.82, 0.55) * (pow(s, 1200.0) * 6.0 + pow(s, 40.0) * 0.35 + pow(s, 6.0) * 0.12) * (1.0 - uNight);
          if (uNight > 0.0) {
            // night: a moon where the sun was, and stars
            c += vec3(0.82, 0.88, 1.0) * (smoothstep(0.9993, 0.9996, s) * 1.6 + pow(s, 90.0) * 0.12);
            vec3 nc = floor(d * 380.0);
            c += vec3(step(0.9972, starHash(nc)) * (0.35 + 0.65 * starHash(nc + 3.1))) * smoothstep(0.02, 0.3, h);
          }
          if (d.y < 0.0) c = mix(uH, vec3(0.16, 0.32, 0.36) * (1.0 - 0.9 * uNight), smoothstep(0.0, -0.15, d.y));
          if (uSpace > 0.0) {
            // orbit: black sky, stars, a hard sun
            vec3 cell = floor(d * 420.0);
            float st = step(0.9975, starHash(cell)) * (0.5 + 0.5 * starHash(cell + 3.1));
            vec3 space = vec3(0.004, 0.008, 0.02) + vec3(st) + vec3(1.0, 0.92, 0.8) * (pow(s, 3000.0) * 12.0 + pow(s, 200.0) * 0.4);
            c = mix(c, space, uSpace);
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24), skyMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    this.group.add(this.dome);

    // image-based ambient light from the sky itself
    if (renderer) {
      const envScene = new THREE.Scene();
      const envDome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat.clone());
      (envDome.material as THREE.ShaderMaterial).uniforms = skyMat.uniforms;
      envScene.add(envDome);
      const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 24), new THREE.MeshBasicMaterial({ color: "#3b5a34" }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -5;
      envScene.add(ground);
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(envScene, 0.04).texture;
      scene.environmentIntensity = 0.55;
      pm.dispose();
    }

    this.hemi = new THREE.HemisphereLight(NIGHT.on ? "#6f86b8" : "#bfe0ff", NIGHT.on ? "#161a22" : "#4d5b33", NIGHT.on ? 0.32 : 0.55);
    this.group.add(this.hemi);
    this.sun = new THREE.DirectionalLight(NIGHT.on ? "#9db4ff" : "#ffd3a1", NIGHT.on ? 0.55 : 3.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -110;
    sc.right = sc.top = 110;
    sc.near = 1;
    sc.far = 1400;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.7;
    scene.add(this.sun, this.sun.target);
    scene.fog = new THREE.Fog(SKY.fog, 350, 6200);

    // soft painterly clouds, warm on the sun side
    const cg = new THREE.IcosahedronGeometry(1, 2);
    const cm = new THREE.MeshStandardMaterial({ color: "#fff4ea", roughness: 1, emissive: "#d9a99a", emissiveIntensity: 0.35, transparent: true, opacity: 0.92, fog: false });
    this.clouds = new THREE.InstancedMesh(cg, cm, 520);
    let k = 0;
    for (let c = 0; c < 70; c++) {
      const x = (Math.random() - 0.5) * 18000, z = (Math.random() - 0.5) * 18000, y = 1100 + Math.random() * 700;
      const puffs = 5 + Math.floor(Math.random() * 4);
      for (let p = 0; p < puffs && k < 520; p++, k++)
        this.cloudData.push({ x: x + (Math.random() - 0.5) * 420, z: z + (Math.random() - 0.5) * 200, y: y + Math.random() * 60, s: 70 + Math.random() * 120, v: 3 + Math.random() * 2 });
    }
    this.clouds.count = k;
    this.clouds.frustumCulled = false;
    if (opts.clouds !== false) this.group.add(this.clouds);

    // valley mist clinging to the mountains
    const mt = mistTexture();
    for (const m of mistSpots) {
      for (let i = 0; i < 6; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mt, color: "#f4efe8", transparent: true, opacity: 0.38, depthWrite: false, fog: false }));
        const a = Math.random() * Math.PI * 2, d = m.r * (0.3 + Math.random() * 0.8);
        sp.position.set(m.x + Math.cos(a) * d, m.y + (Math.random() - 0.3) * 40, m.z + Math.sin(a) * d);
        const s = m.r * (0.7 + Math.random() * 0.7);
        sp.scale.set(s, s * 0.32, 1);
        this.mist.push(sp);
        this.group.add(sp);
      }
    }
  }

  update(cam: THREE.Vector3, dt: number) {
    // follow the camera with the shadow frustum, snapped to texels to avoid shimmering
    const snap = 220 / 2048;
    const cx = Math.round(cam.x / snap) * snap, cz = Math.round(cam.z / snap) * snap;
    this.sun.position.set(cx + SUN_DIR.x * 600, cam.y + SUN_DIR.y * 600, cz + SUN_DIR.z * 600);
    this.sun.target.position.set(cx, cam.y, cz);
    let i = 0;
    for (const c of this.cloudData) {
      c.x += c.v * dt;
      if (c.x > 9000) c.x -= 18000;
      this.tmp.position.set(c.x, c.y, c.z);
      this.tmp.scale.set(c.s, c.s * 0.5, c.s * 0.75);
      this.tmp.updateMatrix();
      this.clouds.setMatrixAt(i++, this.tmp.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    this.dome.position.copy(cam);
    (this.dome.material as THREE.ShaderMaterial).uniforms.uSpace.value = THREE.MathUtils.smoothstep(cam.y, 6000, 22000);
    const t = shared.time.value;
    for (let k = 0; k < this.mist.length; k++) {
      const m = this.mist[k];
      m.material.opacity = 0.26 + Math.sin(t * 0.15 + k) * 0.08;
      m.position.x += Math.sin(t * 0.05 + k) * dt * 2;
    }
  }
}

function mistTexture() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,0.9)");
  grd.addColorStop(0.5, "rgba(255,255,255,0.35)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

/** lava lake, waterfall, fires and smoke columns */
export class Features {
  readonly group = new THREE.Group();
  private smoke: { mesh: THREE.InstancedMesh; src: { x: number; y: number; z: number; s: number }[]; parts: { i: number; t: number; life: number; dx: number; dz: number }[] } | null = null;
  private tmp = new THREE.Object3D();
  private fires: THREE.Mesh[] = [];

  constructor(world: World) {
    const sources: { x: number; y: number; z: number; s: number }[] = [];
    for (const f of world.features) {
      if (f.type === "lava") {
        const m = new THREE.Mesh(new THREE.CircleGeometry(f.r * 1.05, 48), lavaMaterial());
        m.rotation.x = -Math.PI / 2;
        m.position.set(f.x, f.y, f.z);
        this.group.add(m);
        const light = new THREE.PointLight("#ff7a2a", 3, 600, 1.2);
        light.position.set(f.x, f.y + 40, f.z);
        this.group.add(light);
        for (let k = 0; k < 4; k++) sources.push({ x: f.x + (Math.random() - 0.5) * 80, y: f.y + 10, z: f.z + (Math.random() - 0.5) * 80, s: 60 });
      } else if (f.type === "waterfall") {
        const h = Math.max(10, f.top - f.bottom);
        const g = new THREE.PlaneGeometry(f.w, h, 1, 8);
        const m = new THREE.Mesh(g, waterfallMaterial());
        m.position.set(f.x, f.bottom + h / 2, f.z);
        m.rotation.y = -0.6;
        this.group.add(m);
        const foam = new THREE.Mesh(new THREE.CircleGeometry(f.w * 0.8, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7 }));
        foam.rotation.x = -Math.PI / 2;
        foam.position.set(f.x, f.bottom + 0.3, f.z);
        this.group.add(foam);
      } else if (f.type === "bridge") {
        this.group.add(bridgeDressing(f));
      } else if (f.type === "fire") {
        const fire = new THREE.Mesh(new THREE.ConeGeometry(f.s * 0.35, f.s * 0.9, 7), new THREE.MeshBasicMaterial({ color: "#ff8a1f", transparent: true, opacity: 0.85 }));
        fire.position.set(f.x, f.y + f.s * 0.4, f.z);
        this.fires.push(fire);
        this.group.add(fire);
        sources.push({ x: f.x, y: f.y + f.s, z: f.z, s: f.s * 2.5 });
      }
    }
    if (sources.length) {
      const N = 420;
      const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), stylized({ color: "#3b3b40", transparent: true, opacity: 0.8 }), N);
      mesh.frustumCulled = false;
      const parts = [];
      for (let i = 0; i < N; i++) parts.push({ i: i % sources.length, t: Math.random() * 14, life: 14, dx: Math.random() - 0.5, dz: Math.random() - 0.5 });
      this.smoke = { mesh, src: sources, parts };
      this.group.add(mesh);
    }
  }

  update(dt: number) {
    const t = shared.time.value;
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      f.scale.set(1 + Math.sin(t * 9 + i) * 0.12, 1 + Math.sin(t * 7 + i * 2) * 0.2, 1 + Math.cos(t * 8 + i) * 0.12);
    }
    if (!this.smoke) return;
    const { mesh, src, parts } = this.smoke;
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      p.t += dt;
      if (p.t > p.life) p.t = 0;
      const s = src[p.i];
      const a = p.t / p.life;
      this.tmp.position.set(s.x + p.dx * s.s * a * 2 + a * 40, s.y + a * s.s * 4, s.z + p.dz * s.s * a * 2);
      const sc = s.s * (0.15 + a * 0.6);
      this.tmp.scale.set(sc, sc, sc);
      this.tmp.updateMatrix();
      mesh.setMatrixAt(k, this.tmp.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}

function lavaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: shared.time },
    vertexShader: "varying vec2 vU;\n" + CURVE_GLSL + "\nvoid main(){ vU = position.xy; gl_Position = projectionMatrix*viewMatrix*rrCurve(modelMatrix*vec4(position,1.0)); }",
    fragmentShader: `uniform float uTime; varying vec2 vU;
      void main(){ float n = sin(vU.x*0.08 + uTime*0.6)*sin(vU.y*0.07 - uTime*0.5) + sin((vU.x+vU.y)*0.15 + uTime);
      vec3 c = mix(vec3(1.0,0.32,0.05), vec3(1.0,0.85,0.2), smoothstep(0.6, 1.4, n));
      c = mix(vec3(0.25,0.05,0.02), c, smoothstep(-1.2, 0.2, n));
      gl_FragColor = vec4(c*1.3, 1.0); }`,
  });
}

function waterfallMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.time },
    vertexShader: "varying vec2 vUv;\n" + CURVE_GLSL + "\nvoid main(){ vUv = uv; gl_Position = projectionMatrix*viewMatrix*rrCurve(modelMatrix*vec4(position,1.0)); }",
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){ float s = fract(vUv.y*6.0 + uTime*1.8 + sin(vUv.x*40.0)*0.15);
      vec3 c = mix(vec3(0.55,0.9,1.0), vec3(1.0), step(0.75, s));
      gl_FragColor = vec4(c, 0.82); }`,
  });
}

/** railings, and pylons + suspension cables on the big gorge bridges (visual only; posts collide) */
function bridgeDressing(f: { w: number; big: boolean; pts: [number, number, number][] }) {
  const g = new THREE.Group();
  const steel = stylized({ color: "#c9cdd2", roughness: 0.45, metalness: 0.6 });
  const red = stylized({ color: "#c2443a", roughness: 0.55, metalness: 0.3 });
  const P = f.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  if (P.length < 2) return g;
  const side = (s: number, y: number) =>
    P.map((p, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
      return new THREE.Vector3(p.x - t.z * s, p.y + y, p.z + t.x * s);
    });
  for (const s of [-1, 1]) {
    const pts = side(s * (f.w / 2 - 0.2), 1.05);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 2), 0.07, 5), steel);
    g.add(tube);
    const mid = side(s * (f.w / 2 - 0.2), 0.55);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mid), Math.max(8, pts.length * 2), 0.04, 4), steel));
  }
  if (f.big && P.length >= 6) {
    const i1 = Math.floor(P.length * 0.2), i2 = Math.floor(P.length * 0.8);
    const H = 34;
    const tops: THREE.Vector3[][] = [[], []];
    for (const i of [i1, i2]) {
      for (const [k, s] of [[0, -1], [1, 1]] as const) {
        const q = side(s * (f.w / 2 + 0.6), 0)[i];
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.4, H, 1.4), red);
        leg.position.set(q.x, q.y + H / 2, q.z);
        leg.castShadow = true;
        g.add(leg);
        tops[k].push(new THREE.Vector3(q.x, q.y + H, q.z));
      }
      const a = side(-(f.w / 2 + 0.6), H - 2)[i], b = side(f.w / 2 + 0.6, H - 2)[i];
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1.4, a.distanceTo(b)), red);
      beam.position.copy(a).add(b).multiplyScalar(0.5);
      beam.lookAt(b);
      g.add(beam);
    }
    for (const [k, s] of [[0, -1], [1, 1]] as const) {
      const deck = side(s * (f.w / 2 + 0.6), 0);
      const cable: THREE.Vector3[] = [];
      const n = 40;
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const idx = t * (P.length - 1);
        const i0 = Math.floor(idx), fr = idx - i0;
        const d = deck[i0].clone().lerp(deck[Math.min(P.length - 1, i0 + 1)], fr);
        // sag between pylons, anchored to the deck at both ends
        let y: number;
        const u1 = i1 / (P.length - 1), u2 = i2 / (P.length - 1);
        if (t < u1) y = (t / u1) * H;
        else if (t > u2) y = ((1 - t) / (1 - u2)) * H;
        else { const m = (t - u1) / (u2 - u1); y = 3 + (H - 3) * (2 * m - 1) * (2 * m - 1); }
        cable.push(new THREE.Vector3(d.x, d.y + y, d.z));
        if (j % 2 === 0 && y > 2.5) {
          const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, y, 4), steel);
          hg.position.set(d.x, d.y + y / 2, d.z);
          g.add(hg);
        }
      }
      void tops[k];
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cable), 80, 0.28, 6), steel));
    }
  }
  return g;
}
