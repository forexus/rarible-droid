// Tropical water, sky dome, sun + shadows, clouds, and animated features (lava, waterfall, fires, smoke).
import * as THREE from "three";
import type { World } from "./world";
import { shared, stylized } from "./materials";

// golden hour: low warm sun, teal sky, peach horizon haze
export const SKY = {
  horizon: new THREE.Color("#e9cdb2"),
  zenith: new THREE.Color("#3f7f9c"),
  warm: new THREE.Color("#f2a77a"),
  fog: new THREE.Color("#b9c3bb"),
};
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

export class Water {
  readonly mesh: THREE.Mesh;
  readonly far: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(world: World) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uDepth: { value: depthTexture(world) },
          uSize: { value: world.size },
          uSun: { value: SUN_DIR },
          uSky: { value: SKY.horizon },
          uWave: { value: 1 },
        },
      ]),
      vertexShader: `
        uniform float uTime; uniform float uWave;
        varying vec3 vW; varying vec3 vN;
        #include <fog_pars_vertex>
        float wave(vec2 p){
          return sin(p.x*0.08 + uTime*1.1)*0.22 + sin(p.y*0.11 - uTime*0.9)*0.18 + sin((p.x+p.y)*0.21 + uTime*1.7)*0.08;
        }
        void main(){
          vec4 w = modelMatrix * vec4(position,1.0);
          float h = wave(w.xz) * uWave;
          float hx = wave(w.xz + vec2(0.5,0.0))*uWave - h;
          float hz = wave(w.xz + vec2(0.0,0.5))*uWave - h;
          w.y += h;
          vN = normalize(vec3(-hx*2.0, 0.5, -hz*2.0));
          vW = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uDepth; uniform float uSize; uniform vec3 uSun; uniform vec3 uSky; uniform float uTime;
        varying vec3 vW; varying vec3 vN;
        #include <fog_pars_fragment>
        float n2(vec2 p){ return sin(p.x)*sin(p.y); }
        void main(){
          vec2 uv = (vW.xz + uSize*0.5)/uSize;
          float terr = texture2D(uDepth, uv).r * 50.0 - 40.0;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) terr = -60.0;
          float depth = max(0.0, vW.y - terr);
          vec3 shallow = vec3(0.28, 0.80, 0.74);
          vec3 mid = vec3(0.07, 0.48, 0.58);
          vec3 deep = vec3(0.03, 0.19, 0.27);
          vec3 col = mix(shallow, mid, smoothstep(0.5, 6.0, depth));
          col = mix(col, deep, smoothstep(6.0, 32.0, depth));
          vec3 n = normalize(vN + vec3(n2(vW.xz*0.9 + uTime*0.7)*0.08, 0.0, n2(vW.zx*1.1 - uTime*0.6)*0.08));
          vec3 v = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
          col = mix(col, uSky * vec3(1.0, 0.92, 0.85), fres*0.7);
          vec3 h = normalize(uSun + v);
          float spec = pow(max(dot(n, h), 0.0), 220.0);
          col += vec3(1.0, 0.8, 0.55) * (spec * 2.2);
          // caustic sparkle in shallows
          float c = n2(vW.xz*0.35 + uTime*0.4) * n2(vW.zx*0.43 - uTime*0.33);
          col += smoothstep(0.55, 0.9, c) * 0.18 * (1.0 - smoothstep(0.5, 5.0, depth));
          // shoreline foam
          float foamLine = 1.0 - smoothstep(0.0, 1.1 + 0.4*sin(uTime*1.3 + vW.x*0.05), depth);
          float foamNoise = step(0.2, n2(vW.xz*0.6 + uTime*0.3) + 0.6);
          col = mix(col, vec3(1.0), foamLine * foamNoise * 0.9);
          float alpha = mix(0.55, 0.96, smoothstep(0.3, 8.0, depth));
          alpha = max(alpha, foamLine*0.9);
          gl_FragColor = vec4(col, alpha);
          #include <fog_fragment>
        }`,
    });
    this.mat.uniforms.uTime = shared.time;
    const g = new THREE.PlaneGeometry(3000, 3000, 220, 220);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    const fg = new THREE.RingGeometry(1450, 30000, 64, 1);
    fg.rotateX(-Math.PI / 2);
    this.far = new THREE.Mesh(fg, this.mat);
    this.far.renderOrder = 2;
    this.far.frustumCulled = false;
  }

  update(cam: THREE.Vector3) {
    const snap = 25;
    this.mesh.position.set(Math.round(cam.x / snap) * snap, 0, Math.round(cam.z / snap) * snap);
    this.far.position.copy(this.mesh.position);
    this.far.position.y = -0.05;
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

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer, mistSpots: { x: number; y: number; z: number; r: number }[] = []) {
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uH: { value: SKY.horizon }, uZ: { value: SKY.zenith }, uSun: { value: SUN_DIR }, uWarm: { value: SKY.warm } },
      vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w*0.99999; }",
      fragmentShader: `uniform vec3 uH; uniform vec3 uZ; uniform vec3 uSun; uniform vec3 uWarm; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD);
          float h = max(d.y, 0.0);
          float s = max(dot(d, uSun), 0.0);
          // teal zenith -> warm peach horizon, warmer toward the sun
          vec3 c = mix(uH, uZ, pow(smoothstep(-0.02, 0.6, h), 0.7));
          vec2 dh = d.xz / max(length(d.xz), 1e-4); vec2 sh = uSun.xz / max(length(uSun.xz), 1e-4);
          float towardSun = pow(max(dot(dh, sh), 0.0), 3.0);
          c = mix(c, uWarm, (1.0 - smoothstep(0.0, 0.35, h)) * (0.35 + 0.55 * towardSun));
          c += vec3(1.0, 0.82, 0.55) * (pow(s, 1200.0) * 6.0 + pow(s, 40.0) * 0.35 + pow(s, 6.0) * 0.12);
          if (d.y < 0.0) c = mix(uH, vec3(0.16, 0.32, 0.36), smoothstep(0.0, -0.15, d.y));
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

    this.hemi = new THREE.HemisphereLight("#bfe0ff", "#4d5b33", 0.55);
    this.group.add(this.hemi);
    this.sun = new THREE.DirectionalLight("#ffd3a1", 3.1);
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
    this.group.add(this.clouds);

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
    vertexShader: "varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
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
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){ float s = fract(vUv.y*6.0 + uTime*1.8 + sin(vUv.x*40.0)*0.15);
      vec3 c = mix(vec3(0.55,0.9,1.0), vec3(1.0), step(0.75, s));
      gl_FragColor = vec4(c, 0.82); }`,
  });
}
