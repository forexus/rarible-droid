// Planet rendering: cube-sphere terrain chunks with LOD, a water sphere, roads and bridges laid on the
// sphere, every building/part placed in its own frame, instanced vegetation, and an atmosphere shell.
import * as THREE from "three";
import { architectureMaterial, cut, NOISE_GLSL, stylized } from "../world/materials";
import { roadTexture, Writer } from "../world/architecture";
import { boulder, broadleafTree, foliageMaterial, jungleTree, leafyPlant, palm, swayShader, type Kind } from "../world/vegetation";
import { barkTex, frondTex, leafTex, rockTex } from "../world/textures";
import { SUN_DIR } from "../world/environment";
import { shared } from "../world/materials";
import { Frame, type Planet } from "./data";
import { asset } from "../assets";

const CH = 32; // cells per chunk side (each face: N / CH chunks per side)

type TChunk = { f: number; ci: number; cj: number; center: THREE.Vector3; mesh: THREE.Mesh; lod: number; geos: (THREE.BufferGeometry | null)[]; radius: number };

function biome(h: number, slope: number, lat: number, jungle: number, c: THREE.Color) {
  if (h < 2.4) return c.setRGB(0.86, 0.78, 0.58);
  if (h > 330 || (h > 120 && Math.abs(lat) > 62)) return c.setRGB(0.92, 0.94, 0.96);
  if (slope > 0.75 || h > 190) return c.setRGB(0.47, 0.44, 0.41);
  const g = 0.78 + 0.1 * Math.sin(h * 0.1);
  c.setRGB(0.42 * g + 0.04, 0.7 * g, 0.28 * g);
  if (jungle > 0) c.lerp(_jc, Math.min(0.75, jungle));
  if (slope > 0.45) c.lerp(_rc, (slope - 0.45) * 2.4);
  return c;
}
const _jc = new THREE.Color(0.2, 0.48, 0.2);
const _rc = new THREE.Color(0.47, 0.44, 0.41);

export class PlanetTerrain {
  readonly group = new THREE.Group();
  private chunks: TChunk[] = [];
  private mat: THREE.MeshStandardMaterial;
  constructor(private P: Planet) {
    // The ground is shaded per pixel from height, slope and layered noise (not per vertex): meadows that vary in
    // tone, dirt then rock strata as the slope steepens, snow caps, and beaches that run from wet sand at the
    // waterline to dry sand with ripples. Transitions follow the noise, so no edge follows the mesh grid.
    this.mat = stylized({ vertexColors: false, roughness: 0.93, side: THREE.DoubleSide });
    const jd0 = (() => {
      const lo = (-72 * Math.PI) / 180, la = (12 * Math.PI) / 180;
      return new THREE.Vector3(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    })();
    this.mat.onBeforeCompile = (s) => {
      s.uniforms.uR = { value: P.R };
      s.uniforms.uJ = { value: jd0 };
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * normal);");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform float uR;\nuniform vec3 uJ;\n" + NOISE_GLSL)
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 tUp = normalize(vWP);
          float tH = length(vWP) - uR;
          float tSl = clamp(1.0 - dot(normalize(vWN), tUp), 0.0, 1.0);
          vec3 tw = abs(tUp); tw /= (tw.x + tw.y + tw.z);
          #define TNO(sc) (rrNoise(vWP.xz * sc) * tw.y + rrNoise(vWP.xy * sc) * tw.z + rrNoise(vWP.yz * sc) * tw.x)
          #define TFB(sc) (rrFbm(vWP.xz * sc) * tw.y + rrFbm(vWP.xy * sc) * tw.z + rrFbm(vWP.yz * sc) * tw.x)
          float nL = TNO(0.011) * 0.65 + TNO(0.031) * 0.35;
          float nM = TFB(0.075);
          float nS = TNO(0.55);
          float nF = TNO(2.6);
          float jungle = clamp(1.0 - acos(clamp(dot(tUp, uJ), -1.0, 1.0)) * uR / 650.0, 0.0, 1.0);
          vec3 grass = mix(vec3(0.25, 0.49, 0.16), vec3(0.43, 0.63, 0.23), smoothstep(0.28, 0.72, nL));
          grass = mix(grass, vec3(0.62, 0.60, 0.30), smoothstep(0.56, 0.82, nM) * 0.42);
          grass = mix(grass, vec3(0.12, 0.38, 0.13), jungle * 0.7);
          grass *= 0.84 + 0.30 * nS;
          vec3 rock = mix(vec3(0.37, 0.35, 0.33), vec3(0.62, 0.58, 0.52), nM);
          rock *= 0.88 + 0.16 * sin(tH * 0.85 + nL * 9.0);
          rock *= 0.78 + 0.42 * nF;
          vec3 dirt = vec3(0.47, 0.37, 0.25) * (0.80 + 0.40 * nS);
          float sl = tSl + (nM - 0.5) * 0.10;
          vec3 tc = mix(grass, dirt, smoothstep(0.09, 0.19, sl) * 0.65);
          tc = mix(tc, rock, smoothstep(0.15, 0.29, sl));
          tc = mix(tc, rock, smoothstep(150.0, 205.0, tH + nL * 40.0));
          float lat = abs(asin(clamp(tUp.y, -1.0, 1.0))) * 57.2958;
          float snowK = max(smoothstep(250.0, 300.0, tH + nM * 30.0), smoothstep(100.0, 130.0, tH + nM * 20.0) * smoothstep(58.0, 66.0, lat));
          tc = mix(tc, vec3(0.93, 0.95, 0.98) * (0.94 + 0.08 * nS), snowK * (1.0 - smoothstep(0.34, 0.55, sl)));
          float bh = tH + (nM - 0.5) * 1.3;
          vec3 sand = mix(vec3(0.60, 0.52, 0.39), vec3(0.91, 0.83, 0.63), smoothstep(0.15, 1.5, bh));
          sand *= (0.92 + 0.16 * nF) * (0.965 + 0.035 * sin((vWP.x + vWP.z + vWP.y) * 1.5 + nS * 6.0));
          tc = mix(tc, sand, (1.0 - smoothstep(2.3, 4.4, bh)) * (1.0 - smoothstep(0.30, 0.52, sl) * 0.75));
          tc = mix(tc, vec3(0.23, 0.36, 0.36), (1.0 - smoothstep(-7.0, -0.4, tH)) * 0.85);
          diffuseColor.rgb = tc;`);
    };
    this.mat.customProgramCacheKey = () => "planetTerrain2";
    const n = P.N / CH;
    const c = new THREE.Vector3();
    for (let f = 0; f < 6; f++)
      for (let ci = 0; ci < n; ci++)
        for (let cj = 0; cj < n; cj++) {
          this.dirAt(f, (ci + 0.5) * CH, (cj + 0.5) * CH, c);
          const center = P.surface(c, new THREE.Vector3());
          const mesh = new THREE.Mesh(undefined, this.mat);
          mesh.receiveShadow = true;
          mesh.castShadow = false;
          mesh.frustumCulled = true;
          this.group.add(mesh);
          this.chunks.push({ f, ci, cj, center, mesh, lod: -1, geos: [null, null, null], radius: (CH * 2 * Math.PI * P.R) / 4 / P.N });
        }
  }

  dirAt(f: number, i: number, j: number, out: THREE.Vector3) {
    const F = this.P.faces[f];
    const u = -1 + (2 * j) / this.P.N, v = -1 + (2 * i) / this.P.N;
    return out.copy(F.n).addScaledVector(F.u, u).addScaledVector(F.v, v).normalize();
  }

  private build(ch: TChunk, step: number) {
    const P = this.P;
    const n = CH / step + 1;
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
    const d = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), r = new THREE.Vector3(), nn = new THREE.Vector3();
    const color = new THREE.Color();
    const jungleD = new THREE.Vector3().setFromSphericalCoords(1, 0, 0);
    void jungleD;
    const jd = (() => {
      const lo = (-72 * Math.PI) / 180, la = (12 * Math.PI) / 180;
      return new THREE.Vector3(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    })();
    const eps = 0.6;
    const grid: THREE.Vector3[] = [];
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const i = ch.ci * CH + a * step, j = ch.cj * CH + b * step;
        this.dirAt(ch.f, i, j, d);
        const h = P.height(d);
        p.copy(d).multiplyScalar(P.R + h);
        grid.push(p.clone());
        // normal from neighbouring samples (half a cell away)
        this.dirAt(ch.f, i + eps, j, q);
        q.multiplyScalar(P.R + P.height(q));
        this.dirAt(ch.f, i, j + eps, r);
        r.multiplyScalar(P.R + P.height(r));
        nn.copy(r).sub(p).cross(q.clone().sub(p)).normalize();
        if (nn.dot(d) < 0) nn.negate();
        pos.push(p.x, p.y, p.z);
        nor.push(nn.x, nn.y, nn.z);
        const slope = Math.sqrt(Math.max(0, 1 - nn.dot(d) ** 2)) / Math.max(0.2, nn.dot(d));
        const lat = (Math.asin(d.y) * 180) / Math.PI;
        const jungle = Math.max(0, 1 - (Math.acos(Math.max(-1, Math.min(1, d.dot(jd)))) * P.R) / 650);
        biome(h, slope, lat, jungle, color);
        col.push(color.r, color.g, color.b);
      }
    for (let a = 0; a < n - 1; a++)
      for (let b = 0; b < n - 1; b++) {
        const k = a * n + b;
        idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    // skirts hide cracks between LODs
    const edge = (a0: number, b0: number) => a0 * n + b0;
    const sk = (list: number[]) => {
      for (let t = 0; t < list.length - 1; t++) {
        const i0 = list[t], i1 = list[t + 1];
        const base = pos.length / 3;
        for (const ii of [i0, i1]) {
          const v = new THREE.Vector3(pos[ii * 3], pos[ii * 3 + 1], pos[ii * 3 + 2]);
          v.multiplyScalar(1 - 5 / v.length());
          pos.push(v.x, v.y, v.z);
          nor.push(nor[ii * 3], nor[ii * 3 + 1], nor[ii * 3 + 2]);
          col.push(col[ii * 3], col[ii * 3 + 1], col[ii * 3 + 2]);
        }
        idx.push(i0, base, i1, i1, base, base + 1, i0, i1, base, i1, base + 1, base);
      }
    };
    const top: number[] = [], bot: number[] = [], lef: number[] = [], rig: number[] = [];
    for (let t = 0; t < n; t++) {
      top.push(edge(0, t));
      bot.push(edge(n - 1, t));
      lef.push(edge(t, 0));
      rig.push(edge(t, n - 1));
    }
    sk(top); sk(bot); sk(lef); sk(rig);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  update(cam: THREE.Vector3, player: THREE.Vector3) {
    for (const c of this.chunks) {
      const d = c.center.distanceTo(player) - c.radius;
      const lod = d < 420 ? 0 : d < 1600 ? 1 : 2;
      if (lod !== c.lod) {
        const step = [1, 4, 16][lod];
        let g = c.geos[lod];
        if (!g) g = c.geos[lod] = this.build(c, step);
        c.mesh.geometry = g;
        c.lod = lod;
      }
    }
    void cam;
  }

  /** build every chunk at low detail up front so the planet is complete from orbit */
  prebuild() {
    for (const c of this.chunks) {
      c.geos[2] = this.build(c, 16);
      c.mesh.geometry = c.geos[2];
      c.lod = 2;
    }
  }
}

// ------------------------------------------------------------------------------------------------
export function waterSphere(P: Planet) {
  const g = new THREE.SphereGeometry(P.R, 360, 180);
  const pos = g.getAttribute("position");
  const depth = new Float32Array(pos.count);
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    depth[i] = Math.max(0, -P.height(d));
  }
  g.setAttribute("aDepth", new THREE.BufferAttribute(depth, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTime: shared.time, uSun: { value: new THREE.Vector3().copy(SUN_DIR) } },
    vertexShader: /* glsl */ `
      attribute float aDepth; varying float vDepth; varying vec3 vW; varying vec3 vN;
      void main(){ vDepth = aDepth; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uSun; varying float vDepth; varying vec3 vW; varying vec3 vN;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        vec3 up = normalize(vN);
        vec3 p = vW * 0.12 + vec3(uTime * 0.25, uTime * 0.1, -uTime * 0.2);
        float e = 0.6;
        float a0 = n3(p), ax = n3(p + vec3(e,0,0)), ay = n3(p + vec3(0,e,0)), az = n3(p + vec3(0,0,e));
        vec3 g = vec3(ax - a0, ay - a0, az - a0);
        vec3 p2 = vW * 0.5 - vec3(uTime * 0.6, 0.0, uTime * 0.45);
        float b0 = n3(p2);
        vec3 g2 = vec3(n3(p2 + vec3(e,0,0)) - b0, n3(p2 + vec3(0,e,0)) - b0, n3(p2 + vec3(0,0,e)) - b0);
        vec3 n = normalize(up - (g - up * dot(g, up)) * 1.2 - (g2 - up * dot(g2, up)) * 0.5);
        vec3 v = normalize(cameraPosition - vW);
        vec3 shallow = vec3(0.13, 0.6, 0.6), mid = vec3(0.02, 0.27, 0.37), deep = vec3(0.008, 0.075, 0.13), sand = vec3(0.86, 0.8, 0.62);
        vec3 body = mix(mix(sand, shallow, smoothstep(0.0, 1.6, vDepth)), mid, smoothstep(1.5, 9.0, vDepth));
        body = mix(body, deep, smoothstep(8.0, 30.0, vDepth));
        body *= 0.75 + 0.4 * max(dot(n, normalize(uSun + up * 1.2)), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 sky = mix(vec3(0.9, 0.82, 0.72), vec3(0.3, 0.55, 0.7), max(dot(reflect(-v, n), up), 0.0));
        vec3 col = mix(body, sky, clamp(fres * 1.1, 0.0, 0.9));
        vec3 hv = normalize(uSun + v);
        col += vec3(1.0, 0.86, 0.62) * pow(max(dot(n, hv), 0.0), 400.0) * 5.0;
        float fn = n3(vW * 0.7 + uTime * 0.3);
        float band = sin(vDepth * 3.0 - uTime * 1.6 + fn * 2.0) * 0.5 + 0.5;
        float foam = smoothstep(0.65, 0.95, band) * (1.0 - smoothstep(0.3, 2.8, vDepth)) * smoothstep(0.3, 0.5, fn);
        foam = max(foam, 1.0 - smoothstep(0.0, 0.6, vDepth));
        col = mix(col, vec3(0.95, 0.97, 0.96), foam);
        float alpha = max(mix(0.55, 0.96, smoothstep(0.3, 7.0, vDepth)), max(foam * 0.95, fres * 0.9));
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 2;
  return { mesh: m, mat };
}

export function atmosphere(P: Planet) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(P.R * 1.08, 96, 48),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uFade: { value: 0 } },
      vertexShader: "varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(position); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `uniform float uFade; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 v = normalize(vW - cameraPosition); float rim = pow(clamp(1.0 + dot(v, normalize(vN)), 0.0, 1.0), 5.0);
        gl_FragColor = vec4(vec3(0.3, 0.6, 1.0) * rim * 1.6 * uFade, 1.0); }`,
    }),
  );
  m.renderOrder = 0;
  return m;
}

// ------------------------------------------------------------------------------------------------
/** road ribbons and bridge decks on the sphere */
export function roadsMesh(P: Planet, cityStreets = true, countryRoads = false) {
  const grp = new THREE.Group();
  const tex = roadTexture();
  const mats = [0, 1, 2, 3].map((k) => stylized({ map: tex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 - k, polygonOffsetUnits: -4 - k * 2 }));
  const up = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3(), c = new THREE.Vector3();
  let ri = 0;
  // country roads in the city style: textured asphalt, painted edge lines and centre line, a granite
  // curb stone and a gravel shoulder on both sides
  const tl = new THREE.TextureLoader();
  const ptex = (n: string, srgb: boolean) => {
    const t = tl.load(asset(`planet/tex/${n}.webp`));
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const setMat = (n: string, k: number) => {
    const orm = ptex(`${n}_orm`, false);
    const m = new THREE.MeshStandardMaterial({ map: ptex(`${n}_albedo`, true), normalMap: ptex(`${n}_normal`, false), roughnessMap: orm, aoMap: orm, roughness: 1, metalness: 0,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 - k, polygonOffsetUnits: -40 - k * 20 });
    return m;
  };
  const asphaltM = setMat("asphalt", 1), gravelM = setMat("gravel", 0), curbM = setMat("curb", 0);
  const paintM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -90 });
  // road ends (junctions, city gates): keep paint off them
  const ends: THREE.Vector3[] = [];
  for (const r of P.data.roads) {
    if (r.kind === "street" || r.pts.length < 2) continue;
    for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) ends.push(new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(P.R));
  }
  type Buf = { pos: number[]; uv: number[]; col: number[]; idx: number[] };
  const nb = (): Buf => ({ pos: [], uv: [], col: [], idx: [] });
  const B = { asphalt: nb(), gravel: nb(), curb: nb(), paint: nb() };
  const WHITE = [0.92, 0.92, 0.9], YELLOW = [0.95, 0.74, 0.18];
  /** a strip between lateral offsets a..b along the road, lifted by y, only where keep(dist) is true */
  const strip = (buf: Buf, pts: THREE.Vector3[], sides: THREE.Vector3[], dists: number[], a: number, b: number, lift: number, tile: number, col: number[] | null, keep?: (d: number) => boolean) => {
    let open = false;
    for (let i = 0; i < pts.length; i++) {
      const ok = !keep || keep(dists[i]);
      const n = buf.pos.length / 3;
      const upv = _rd.copy(pts[i]).normalize().multiplyScalar(lift);
      const pa = _ra.copy(pts[i]).addScaledVector(sides[i], a).add(upv), pb = _rb.copy(pts[i]).addScaledVector(sides[i], b).add(upv);
      buf.pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      buf.uv.push(a / tile, dists[i] / tile, b / tile, dists[i] / tile);
      if (col) buf.col.push(...col, ...col);
      if (open && ok) buf.idx.push(n - 2, n - 1, n, n - 1, n + 1, n);
      open = ok;
    }
  };
  // pass 1: dense centre lines for every country road
  type RL = { r: (typeof P.data.roads)[number]; pts: THREE.Vector3[]; sides: THREE.Vector3[]; dists: number[] };
  const lines: RL[] = [];
  for (const r of P.data.roads) {
    if (r.kind === "street" && (P.data.decals?.length || (r.mesh && cityStreets))) continue; // city streets come as decals or Blender meshes
    if (r.kind !== "street" && r.mesh && countryRoads) continue; // country roads come as Blender road charts
    const raw = r.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(P.R + p[3] + 0.18));
    if (raw.length < 2) continue;
    // 2 m samples so dashes and curves come out clean
    const pts: THREE.Vector3[] = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const n = Math.max(1, Math.ceil(raw[i].distanceTo(raw[i - 1]) / 2));
      for (let k = 1; k <= n; k++) pts.push(raw[i - 1].clone().lerp(raw[i], k / n));
    }
    const sides: THREE.Vector3[] = [], dists: number[] = [];
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      up.copy(pts[i]).normalize();
      t.copy(pts[Math.min(pts.length - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]);
      sides.push(t.clone().cross(up).normalize());
      if (i > 0) dist += pts[i].distanceTo(pts[i - 1]);
      dists.push(dist);
    }
    lines.push({ r, pts, sides, dists });
  }
  // spatial hash of every sample, to find where two roads cross or join
  const CELL = 12;
  const hash = new Map<string, [number, number][]>();
  const key = (v: THREE.Vector3) => `${Math.floor(v.x / CELL)},${Math.floor(v.y / CELL)},${Math.floor(v.z / CELL)}`;
  lines.forEach((L, li) => L.pts.forEach((p, i) => {
    if (i % 2) return;
    const k = key(p);
    let l = hash.get(k);
    if (!l) hash.set(k, (l = []));
    l.push([li, i]);
  }));
  const cities = (P.data.citymesh ?? []).map((c) => ({ d: new THREE.Vector3(c.d[0], c.d[1], c.d[2]).normalize(), R: c.R }));
  // pass 2: build the strips
  lines.forEach((L, li) => {
    const { r, pts, sides, dists } = L;
    const hw = r.w / 2;
    const near = new Uint8Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (ends.some((e) => e.distanceToSquared(p) < (hw + 9) ** 2)) { near[i] = 1; continue; }
      const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL);
      outer: for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            for (const [lj, j] of hash.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
              if (lj === li) continue;
              const o = lines[lj];
              if (o.pts[j].distanceToSquared(p) < (hw + o.r.w / 2 + 2) ** 2) { near[i] = 1; break outer; }
            }
          }
    }
    // stop the paint a few metres before every junction or crossing
    const nearEnd = Array.from(near, (_, i) => { for (let k = Math.max(0, i - 4); k <= Math.min(near.length - 1, i + 4); k++) if (near[k]) return true; return false; });
    let ci = 0;
    const clear = (d: number) => {
      while (ci < dists.length - 1 && dists[ci] < d) ci++;
      while (ci > 0 && dists[ci] > d) ci--;
      return !nearEnd[ci];
    };
    // curbs and shoulders fade out where the road runs into a city (its sidewalks take over)
    const inCity = pts.map((p) => cities.some((c) => _rd.copy(p).normalize().angleTo(c.d) * P.R < c.R + 46));
    let rk = 0;
    const rural = (d: number) => {
      while (rk < dists.length - 1 && dists[rk] < d) rk++;
      while (rk > 0 && dists[rk] > d) rk--;
      return !inCity[rk];
    };
    strip(B.gravel, pts, sides, dists, -hw - 1.9, -hw - 0.3, -0.04, 3, null, rural);
    strip(B.gravel, pts, sides, dists, hw + 0.3, hw + 1.9, -0.04, 3, null, rural);
    strip(B.curb, pts, sides, dists, -hw - 0.3, -hw, 0.0, 2, null, rural);
    strip(B.curb, pts, sides, dists, hw, hw + 0.3, 0.0, 2, null, rural);
    strip(B.asphalt, pts, sides, dists, -hw, hw, 0.0, 12, null);
    if (r.w >= 6) {
      strip(B.paint, pts, sides, dists, -hw + 0.35, -hw + 0.5, 0.02, 1, WHITE, clear);
      strip(B.paint, pts, sides, dists, hw - 0.5, hw - 0.35, 0.02, 1, WHITE, clear);
      if (r.w >= 10) {
        strip(B.paint, pts, sides, dists, -0.22, -0.08, 0.02, 1, YELLOW, clear);
        strip(B.paint, pts, sides, dists, 0.08, 0.22, 0.02, 1, YELLOW, clear);
      } else strip(B.paint, pts, sides, dists, -0.08, 0.08, 0.02, 1, YELLOW, (d) => d % 8 < 3 && clear(d));
    }
  });
  for (const [k, buf] of Object.entries(B)) {
    if (!buf.idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(buf.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(buf.uv, 2));
    if (buf.col.length) g.setAttribute("color", new THREE.Float32BufferAttribute(buf.col, 3));
    g.setIndex(buf.idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, k === "asphalt" ? asphaltM : k === "gravel" ? gravelM : k === "curb" ? curbM : paintM);
    m.receiveShadow = true;
    m.frustumCulled = false;
    grp.add(m);
  }
  void mats;
  void ri;
  // city junction plates: plain asphalt where streets meet (drawn over the ribbons' trimmed ends)
  {
    const pos: number[] = [], idx: number[] = [], uv: number[] = [];
    const cc = new THREE.Vector3(), q = new THREE.Vector3();
    for (const j of P.data.decals?.length || P.data.citymesh?.length ? [] : P.data.junctions ?? []) {
      cc.set(j.c[0], j.c[1], j.c[2]).normalize().multiplyScalar(P.R + j.y + 0.2);
      const base = pos.length / 3;
      pos.push(cc.x, cc.y, cc.z);
      uv.push(0.5, 0.01);
      for (const p of j.poly) {
        q.set(p[0], p[1], p[2]).normalize().multiplyScalar(P.R + j.y + 0.2);
        pos.push(q.x, q.y, q.z);
        uv.push(0.5, 0.01);
      }
      const n = j.poly.length;
      for (let k = 0; k < n; k++) idx.push(base, base + 1 + k, base + 1 + ((k + 1) % n));
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      // sample only the plain asphalt column of the road texture (no lane markings)
      const jt = tex.clone();
      jt.needsUpdate = true;
      jt.repeat.set(0.15, 0.05);
      jt.offset.set(0.12, 0.5);
      const jm = new THREE.Mesh(g, stylized({ map: jt, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -14 }));
      jm.receiveShadow = true;
      grp.add(jm);
    }
  }
  // bridge decks (top, sides, underside)
  const w = new Writer();
  const col = new THREE.Color("#8d8a84"), under = new THREE.Color("#6e6b66");
  for (const b of P.data.bridges) {
    const pts = b.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(P.R + p[3] - 0.05));
    const L: number[][] = [], Rr: number[][] = [], Ld: number[][] = [], Rd: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      up.copy(pts[i]).normalize();
      t.copy(pts[Math.min(pts.length - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]);
      side.copy(t).cross(up).normalize().multiplyScalar(b.w / 2);
      const l = pts[i].clone().add(side), rr = pts[i].clone().sub(side);
      L.push(l.toArray()); Rr.push(rr.toArray());
      Ld.push(l.addScaledVector(up, -1.1).toArray()); Rd.push(rr.addScaledVector(up, -1.1).toArray());
    }
    for (let i = 0; i < pts.length - 1; i++) {
      up.copy(pts[i]).normalize();
      const n = up.toArray();
      w.quad(L[i], Rr[i], Rr[i + 1], L[i + 1], n, col, 0, 1);
      w.quad(Ld[i], L[i], L[i + 1], Ld[i + 1], n, col, 0, 0.85);
      w.quad(Rd[i + 1], Rr[i + 1], Rr[i], Rd[i], n, col, 0, 0.85);
      w.quad(Ld[i], Ld[i + 1], Rd[i + 1], Rd[i], n.map((v) => -v), under, 0, 0.7);
    }
  }
  const g = w.geometry();
  if (g) {
    const m = new THREE.Mesh(g, stylized({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = m.receiveShadow = true;
    grp.add(m);
  }
  return grp;
}

// ------------------------------------------------------------------------------------------------
/** each city's painted road surface (streets, junctions, curbs, sidewalks) draped over its flat pad */
export function cityDecals(P: Planet) {
  const grp = new THREE.Group();
  const loader = new THREE.TextureLoader();
  const f = new Frame();
  const w = new THREE.Vector3();
  for (const dc of P.data.decals ?? []) {
    f.set(new THREE.Vector3(dc.d[0], dc.d[1], dc.d[2]), P.R);
    const T = dc.tiles ?? 1;
    const tm = dc.tilem ?? dc.half * 2;
    for (let ti = 0; ti < T; ti++)
      for (let tj = 0; tj < T; tj++) {
        const x0 = -dc.half + tj * tm, z0 = -dc.half + ti * tm;
        const n = 48;
        const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n; j++) {
            const x = x0 + (tm * j) / n, z = z0 + (tm * i) / n;
            f.toWorld(x, 0, z, w).normalize();
            nor.push(w.x, w.y, w.z);
            w.multiplyScalar(P.R + dc.y + 0.14);
            pos.push(w.x, w.y, w.z);
            uv.push(j / n, 1 - i / n);
          }
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const k = i * (n + 1) + j;
            idx.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        const tex = loader.load(asset("planet/" + (dc.files ? dc.files[ti * T + tj] : dc.file)));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        const m = new THREE.Mesh(g, stylized({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -10, roughness: 0.9 }));
        m.receiveShadow = true;
        m.renderOrder = 1;
        grp.add(m);
      }
  }
  return grp;
}

// ------------------------------------------------------------------------------------------------
/** architecture material driven by local (building-frame) coordinates so windows and floors line up */
function planetArchMaterial() {
  const m = architectureMaterial();
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    prev.call(m, s, r);
    s.vertexShader = s.vertexShader
      .replace("attribute float aStyle;", "attribute float aStyle;\nattribute vec3 aLocal;\nattribute vec3 aLNorm;")
      .replace("vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;", "vWPos = aLocal;")
      .replace("vWNorm = normalize(mat3(modelMatrix) * normal);", "vWNorm = aLNorm;\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
      .replace("#include <common>", "#include <common>\nvarying vec3 vCutW;");
    // the cut-away needs real world positions (vWPos holds building-local ones here)
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCutW;").replace(/rrCut\(vWPos,/g, "rrCut(vCutW,");
  };
  m.customProgramCacheKey = () => "planetArch";
  return m;
}

type Group = { center: THREE.Vector3; meshes: THREE.Mesh[] };

/** every building / bridge segment / wall, written in its own frame then placed on the sphere */
export class PlanetParts {
  readonly group = new THREE.Group();
  readonly doors = new Map<number, THREE.Mesh>();
  private groups: Group[] = [];
  /** modelled: parts whose Blender / CityBuilder model loaded (a kit without its model falls back to boxes) */
  constructor(P: Planet, private modelled: Set<number> = new Set()) {
    const pal = P.data.palette.map((p) => new THREE.Color(p.c));
    const mat = planetArchMaterial();
    const buckets = new Map<string, number[]>();
    P.data.parts.forEach((p, i) => {
      if ((p.kit || p.hidden) && this.modelled.has(i)) return; // drawn by CityMeshes
      // bucket by coarse direction so distant groups can be hidden
      const k = `${Math.round(p.d[0] * 12)},${Math.round(p.d[1] * 12)},${Math.round(p.d[2] * 12)}`;
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = []));
      b.push(i);
    });
    const f = new Frame();
    const tmp = new THREE.Vector3(), nrm = new THREE.Vector3();
    for (const ids of buckets.values()) {
      const w = new Writer();
      const local: number[] = [], lnorm: number[] = [];
      const center = new THREE.Vector3();
      for (const pi of ids) {
        const p = P.data.parts[pi];
        f.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), P.R, p.yaw ?? 0);
        center.add(f.o);
        const start = w.pos.length;
        p.boxes.forEach((b, bi) => {
          const [cx, cy, cz, sx, sy, sz, c] = b;
          const kind = P.data.palette[c]?.k ?? 0;
          if (p.door === bi) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), stylized({ color: pal[c], emissive: new THREE.Color("#3a2a00") }));
            f.toWorld(cx, cy, cz, m.position);
            m.quaternion.copy(f.q);
            this.doors.set(pi, m);
            this.group.add(m);
            return;
          }
          let style = kind === 1 ? 1 : kind === 2 ? 3 : kind === 3 ? 4 : 0;
          const thin = Math.min(sx, sz) <= 0.4 && sy > 1.6;
          if (style === 0 && thin && (kind === 9 || c === 0 || c === 12 || c === 9)) style = 2;
          w.box(cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, pal[c], style, cy - sy / 2 > -5);
        });
        for (const r of p.ramps) {
          const [ax, ay, az, bx, by, bz, wd2, c] = r;
          const wd = wd2 / 2;
          const kind = P.data.palette[c]?.k ?? 0;
          if (kind === 8) continue; // bridge decks drawn by roadsMesh
          const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
          if (len < 0.01) continue;
          const ux = dx / len, uz = dz / len, px = -uz * wd, pz = ux * wd, rise = by - ay;
          const stairs = len < 16 && Math.abs(rise) > 1 && kind !== 7;
          if (stairs) {
            const steps = Math.max(2, Math.round(Math.abs(rise) / 0.22));
            for (let s = 0; s < steps; s++) {
              const t0 = s / steps, t1 = (s + 1) / steps;
              const yTop = ay + rise * (rise > 0 ? t1 : t0);
              const x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1;
              w.quad([x0 + px, yTop, z0 + pz], [x1 + px, yTop, z1 + pz], [x1 - px, yTop, z1 - pz], [x0 - px, yTop, z0 - pz], [0, 1, 0], pal[c], 0, s % 2 ? 0.92 : 1);
              const yPrev = ay + rise * (rise > 0 ? t0 : t1);
              const fx = rise > 0 ? x0 : x1, fz = rise > 0 ? z0 : z1;
              w.quad([fx - px, yPrev - 0.02, fz - pz], [fx + px, yPrev - 0.02, fz + pz], [fx + px, yTop, fz + pz], [fx - px, yTop, fz - pz], [rise > 0 ? -ux : ux, 0, rise > 0 ? -uz : uz], pal[c], 0, 0.85);
            }
          } else {
            nrm.set(-rise * ux, len, -rise * uz).normalize();
            w.quad([ax + px, ay, az + pz], [bx + px, by, bz + pz], [bx - px, by, bz - pz], [ax - px, ay, az - pz], [nrm.x, nrm.y, nrm.z], pal[c], kind === 7 ? 0 : 0, 1);
            w.quad([ax - px, ay - 0.3, az - pz], [bx - px, by - 0.3, bz - pz], [bx + px, by - 0.3, bz + pz], [ax + px, ay - 0.3, az + pz], [0, -1, 0], pal[c], 0, 0.7);
          }
        }
        // bake this part's frame into the vertices (keep local copies for the window/floor shading)
        for (let k = start; k < w.pos.length; k += 3) {
          local.push(w.pos[k], w.pos[k + 1], w.pos[k + 2]);
          lnorm.push(w.nor[k], w.nor[k + 1], w.nor[k + 2]);
          f.toWorld(w.pos[k], w.pos[k + 1], w.pos[k + 2], tmp);
          w.pos[k] = tmp.x; w.pos[k + 1] = tmp.y; w.pos[k + 2] = tmp.z;
          f.dirToWorld(w.nor[k], w.nor[k + 1], w.nor[k + 2], tmp);
          w.nor[k] = tmp.x; w.nor[k + 1] = tmp.y; w.nor[k + 2] = tmp.z;
        }
      }
      const g = w.geometry();
      if (!g) continue;
      g.setAttribute("aLocal", new THREE.Float32BufferAttribute(local, 3));
      g.setAttribute("aLNorm", new THREE.Float32BufferAttribute(lnorm, 3));
      const m = new THREE.Mesh(g, mat);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      this.groups.push({ center: center.divideScalar(ids.length), meshes: [m] });
    }
    // the cut-away stays parked until a match moves it (planet/royale.ts updateCut)
    cut.uPlayer.value.set(1e7, 1e7, 1e7);
    cut.uCam.value.set(1e7, 1e7, 1e7);
    cut.uIndoor.value = 0;
  }
  update(player: THREE.Vector3, viewDist: number) {
    for (const g of this.groups) for (const m of g.meshes) m.visible = g.center.distanceTo(player) < viewDist;
  }
}

// ------------------------------------------------------------------------------------------------
export class PlanetTrees {
  readonly group = new THREE.Group();
  private cells: { center: THREE.Vector3; meshes: THREE.InstancedMesh[] }[] = [];
  constructor(P: Planet) {
    const kinds: Kind[] = [palm(), jungleTree(), leafyPlant(), boulder(), broadleafTree()];
    const barkMat = stylized({ map: barkTex(), vertexColors: true, roughness: 0.95 });
    barkMat.onBeforeCompile = (s) => swayShader(s, 0.02, 0);
    const rockMat = stylized({ map: rockTex(), vertexColors: true, roughness: 0.92 });
    const mats: [THREE.Material | null, THREE.Material | null][] = [
      [barkMat, foliageMaterial(frondTex(), 0.03, 0)], [barkMat, foliageMaterial(leafTex(), 0.03, 0)], [null, foliageMaterial(leafTex(), 0.03, 0)], [rockMat, null], [barkMat, foliageMaterial(leafTex(), 0.02, 0)],
    ];
    const buckets = new Map<string, number[][]>();
    P.data.trees.forEach((t, i) => {
      const k = `${Math.round(t[0] * 20)},${Math.round(t[1] * 20)},${Math.round(t[2] * 20)}`;
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = [[], [], [], [], []]));
      b[t[3]]?.push(i);
    });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), d = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    for (const b of buckets.values()) {
      const center = new THREE.Vector3();
      let cnt = 0;
      const meshes: THREE.InstancedMesh[] = [];
      b.forEach((ids, type) => {
        if (!ids.length) return;
        const kind = kinds[type];
        for (const [geo, mat] of [[kind.trunk, mats[type][0]], [kind.leaves, mats[type][1]]] as const) {
          if (!geo || !mat) continue;
          const im = new THREE.InstancedMesh(geo, mat, ids.length);
          ids.forEach((id, j) => {
            const t = P.data.trees[id];
            d.set(t[0], t[1], t[2]);
            P.surface(d, v, type === 3 ? -0.25 : -0.1);
            if (cnt < 1e9) { center.add(v); cnt++; }
            q.setFromUnitVectors(Y, d.normalize());
            qy.setFromAxisAngle(Y, (id * 2.399) % (Math.PI * 2));
            q.multiply(qy);
            const sc = t[4];
            m4.compose(v, q, s.set(sc, type === 3 ? sc * 0.85 : sc, sc));
            im.setMatrixAt(j, m4);
          });
          im.castShadow = true;
          im.computeBoundingSphere();
          meshes.push(im);
          this.group.add(im);
        }
      });
      this.cells.push({ center: center.divideScalar(Math.max(1, cnt)), meshes });
    }
  }
  update(player: THREE.Vector3, viewDist: number) {
    for (const c of this.cells) {
      const dd = c.center.distanceTo(player);
      for (const m of c.meshes) {
        m.visible = dd < viewDist;
        m.castShadow = dd < 150;
      }
    }
  }
}
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rd = new THREE.Vector3();
