import { NIGHT } from "../world/environment";
// The Blender-built cities (tools/royale/blender_city.py): unique building meshes placed in their own frames,
// street surfaces bent from each city's tangent plane onto the sphere, and instanced lamps / traffic lights.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { asset, loadModel, packed } from "../assets";
import { cutMaterial, NOISE_GLSL } from "../world/materials";
import { Paved } from "./paved";
import { Frame, type Planet } from "./data";

const TEX = (n: string) => asset(`planet/tex/${n}.webp`);

/** vertex colour tints only where the albedo's alpha says so (plaster yes, window glass no) */
function maskedTint(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <color_fragment>",
      `#if defined( USE_COLOR ) && defined( USE_MAP )
        diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, sampledDiffuseColor.a );
        diffuseColor.a = opacity;
      #elif defined( USE_COLOR )
        diffuseColor.rgb *= vColor.rgb;
      #endif`,
    );
  };
  m.customProgramCacheKey = () => "maskedTint";
  return m;
}

/**
 * Years of traffic on top of the painted asphalt: sun-bleached and fresh sections, cut-out repair patches with
 * tarred edges, long cracks and crazed areas, sealed cracks, oil spots, and puddles that mirror the sky.
 * All of it is drawn from the surface position in metres, so no two stretches of road look the same.
 */
/** street materials you can stand on (bridge decks and parapets have their own colliders) */
const WALKABLE = new Set(["asphalt", "paver", "curb", "grass", "path"]);

function wornAsphalt(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE_GLSL}\nfloat aWet; float aFlat;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 rp = vMapUv * 12.0;
        float aNear = 1.0 - smoothstep(70.0, 190.0, length(vViewPosition));
        float aw = rrFbm(rp * 0.021 + 3.7);
        float aAge = smoothstep(0.38, 0.66, aw);
        vec3 ac = diffuseColor.rgb * mix(1.9, 3.3, aAge) * (0.93 + 0.14 * rrNoise(rp * 0.6));
        ac = mix(ac, ac * vec3(1.05, 1.0, 0.93), aAge * 0.6);
        // repair patches: newer, darker, with a tar line around the cut
        vec2 pq = rp / vec2(6.3, 2.9) + vec2(rrNoise(rp * 0.013) * 3.0, 0.0);
        vec2 pc = floor(pq), pf = fract(pq);
        float ph = rrHash(pc + 17.0);
        vec2 pin = vec2(0.08 + 0.22 * rrHash(pc + 3.0), 0.10 + 0.2 * rrHash(pc + 9.0));
        vec2 pe = min(pf - pin, 1.0 - pin - pf);
        float pd = min(pe.x * 6.3, pe.y * 2.9);
        float patchK = step(0.84, ph) * smoothstep(0.0, 0.03, pd);
        float tarK = step(0.84, ph) * (1.0 - smoothstep(0.03, 0.09, abs(pd)));
        ac = mix(ac, diffuseColor.rgb * 1.35, patchK * 0.85);
        // cracks: long wandering ones everywhere, crazing where the surface is old
        float c1 = abs(rrFbm(rp * 0.16 + 5.1) - 0.5);
        float c2 = abs(rrFbm(rp * 0.9 + 1.3) - 0.5);
        float crack = (1.0 - smoothstep(0.0, 0.006, c1)) * 0.9 + (1.0 - smoothstep(0.0, 0.016, c2)) * smoothstep(0.55, 0.8, aw) * 0.75;
        crack *= (1.0 - patchK) * aNear;
        // older cracks were poured with bitumen: wider, black, a little glossy
        float seal = (1.0 - smoothstep(0.004, 0.011, abs(rrFbm(rp * 0.07 + 11.0) - 0.47))) * step(0.5, rrNoise(rp * 0.012 + 2.0));
        float oil = smoothstep(0.74, 0.86, rrFbm(rp * 0.33 + 8.0)) * 0.5;
        ac *= 1.0 - 0.62 * min(1.0, crack);
        ac = mix(ac, vec3(0.012), max(max(seal, tarK) * 0.88, oil * 0.5) * mix(0.5, 1.0, aNear));
        // puddles lie in the low spots of the old sections
        float pud = smoothstep(0.60, 0.66, rrFbm(rp * 0.075 + 4.7)) * smoothstep(0.52, 0.62, rrNoise(rp * 0.017 + 9.0));
        aWet = pud;
        aFlat = max(pud, max(seal, tarK) * 0.6);
        ac = mix(ac, ac * 0.42, pud * 0.9);
        diffuseColor.rgb = ac;`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.34, aFlat * 0.8);
        roughnessFactor = mix(roughnessFactor, 0.03, aWet);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, aWet));`);
  };
  m.customProgramCacheKey = () => "wornAsphalt1";
}

function makeMaterials(aniso: number) {
  const loader = new THREE.TextureLoader();
  const tex = (name: string, srgb: boolean, repeat = true) => {
    const t = loader.load(TEX(name));
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.flipY = false;
    return t;
  };
  const set = (name: string, extra: THREE.MeshStandardMaterialParameters = {}, tint = false, repeat = true) => {
    const orm = tex(`${name}_orm`, false, repeat);
    const m = new THREE.MeshStandardMaterial({
      map: tex(`${name}_albedo`, true, repeat), normalMap: tex(`${name}_normal`, false, repeat), roughnessMap: orm, metalnessMap: orm, aoMap: orm,
      roughness: 1, metalness: 1, vertexColors: true, ...extra,
    });
    m.normalScale.set(1, -1);
    return tint ? maskedTint(m) : m;
  };
  const facade = set("facade", { envMapIntensity: 1.1 }, true, false);
  // the atlas has 64 cells: keep mip blur from bleeding neighbours in, but stay sharp up close
  const mats: Record<string, THREE.Material> = {
    facade,
    trim: set("concrete", {}, true),
    gravel: set("gravel"),
    tile: set("tile", {}, true),
    roofmetal: set("metal", {}, true),
    awning: set("awning", { side: THREE.DoubleSide }, true),
    asphalt: set("asphalt", { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    paver: set("paver"),
    curb: set("curb"),
    grass: set("grass"),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.8 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    // indoors: painted walls and ceilings, board floors
    plaster: set("plaster", {}, true),
    plank: set("plank", {}, true),
    // parks: gravel paths (never cut open like a roof), fountain water
    path: set("gravel"),
    water: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.82 }),
  };
  // rooms get no sun: walls, ceilings and floors carry a little light of their own so interiors read as lit
  for (const k of ["plaster", "plank"]) {
    const m = mats[k] as THREE.MeshStandardMaterial;
    m.emissive = new THREE.Color("#ffffff");
    m.emissiveMap = m.map;
    m.emissiveIntensity = k === "plaster" ? 0.34 : 0.2;
    m.customProgramCacheKey = () => "maskedTintLit";
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;");
    };
  }
  wornAsphalt(mats.asphalt as THREE.MeshStandardMaterial);
  // the grey blocks the buildings are made of: no texture, lit a little from inside so rooms without windows read
  const block = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, emissive: "#ffffff", emissiveIntensity: NIGHT.on ? 0.07 : 0.4, side: THREE.DoubleSide });
  block.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= vColor.rgb;");
  };
  mats.block = block;
  cutMaterial(block);
  const glow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: "#ffffff", emissiveIntensity: 1.6 });
  glow.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= vColor.rgb;");
  };
  mats.glow = glow;
  const sign = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: "#ffffff", emissiveIntensity: 0.9 });
  sign.onBeforeCompile = glow.onBeforeCompile;
  mats.sign = sign;
  // buildings open up around the player (look-through circle, roofs off indoors); streets never cut
  for (const k of ["facade", "trim", "gravel", "tile", "roofmetal", "awning", "metal", "glass", "wood", "glow", "sign", "plaster", "plank"]) cutMaterial(mats[k] as THREE.MeshStandardMaterial);
  // seen from inside (first person) a floor slab is the ceiling of the room below and the roof closes the top storey
  for (const k of ["facade", "trim", "gravel", "tile", "roofmetal", "wood", "metal", "water"]) mats[k].side = THREE.DoubleSide;
  // streets sit a few cm above the flat city pad: a depth bias keeps them on top at any distance
  for (const k of ["asphalt", "paver", "curb", "grass"]) Object.assign(mats[k], { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 });
  Object.assign(mats.paint, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -60 });
  for (const k of Object.keys(mats)) if (!mats[k].name) mats[k].name = k;
  return mats;
}

const _kc = new THREE.Vector3();
type Chunk = { center: THREE.Vector3; radius: number; meshes: THREE.Mesh[] };

export class CityMeshes {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];
  private mats: Record<string, THREE.Material>;
  /** parts that have a Blender model */
  readonly modelled = new Set<number>();
  /** files that failed to load (their content falls back to the simple renderers) */
  readonly failed: string[] = [];
  /** every city street mesh loaded */
  get streetsOk() {
    return !this.failed.some((f) => f.endsWith("_streets.glb"));
  }

  /** every country road chart loaded */
  get roadsOk() {
    return !!this.P.data.roadmesh?.length && !this.failed.some((f) => f.startsWith("roads_"));
  }

  /** the paved surfaces of every street mesh, for collision */
  readonly paved: Paved;

  constructor(private P: Planet, aniso = 8) {
    this.mats = makeMaterials(aniso);
    this.paved = new Paved(P.R);
    P.paved = this.paved;
  }

  static has(P: Planet) {
    return !!P.data.citymesh?.length;
  }

  async load(onProgress?: (p: number) => void) {
    const P = this.P;
    const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
    if (packed) draco.setDecoderConfig({ type: "js" });
    const loader = new GLTFLoader().setDRACOLoader(draco);
    const url = (f: string) => asset("planet/" + (packed ? f + ".json" : f));
    const files = new Map<string, number[]>();
    P.data.parts.forEach((p, i) => {
      if (!p.model) return;
      let l = files.get(p.model);
      if (!l) files.set(p.model, (l = []));
      l.push(i);
    });
    const jobs: [string, () => Promise<void>][] = [];
    for (const [file, ids] of files) {
      if (file.startsWith("ub_")) {
        // hand-made buildings: one chunk per building, so each hides and culls on its own
        jobs.push([file, () => loadModel(loader, url(file)).then((g) => ids.forEach((i) => this.addKits(g.scene, [i])))]);
        continue;
      }
      jobs.push([file, () => loadModel(loader, url(file)).then((g) => (file.startsWith("cb_") || file.startsWith("kit_") ? this.addKits(g.scene, ids) : this.addBuildings(g.scene, ids)))]);
    }
    for (const cm of P.data.citymesh ?? []) jobs.push([cm.streets, () => loadModel(loader, url(cm.streets)).then((g) => this.addStreets(g.scene, cm))]);
    const roadFiles = new Map<string, NonNullable<Planet["data"]["roadmesh"]>>();
    for (const rm of P.data.roadmesh ?? []) {
      let l = roadFiles.get(rm.file);
      if (!l) roadFiles.set(rm.file, (l = []));
      l.push(rm);
    }
    for (const [file, rms] of roadFiles) jobs.push([file, () => loadModel(loader, url(file)).then((g) => this.addRoadCharts(g.scene, rms))]);
    jobs.push(["props.glb", () => loadModel(loader, url("props.glb")).then((g) => this.addProps(g.scene))]);
    let done = 0;
    // a few at a time: decoding everything at once can run a browser tab out of memory
    const queue = [...jobs];
    const worker = async () => {
      for (let j = queue.shift(); j; j = queue.shift()) {
        const [file, run] = j;
        try {
          await run();
        } catch (e) {
          console.error("[city] could not load", file, e);
          this.failed.push(file);
        }
        onProgress?.(++done / jobs.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    draco.dispose();
    // bridges are part of the road meshes: their collision-only parts need no boxes drawn
    if (this.roadsOk) P.data.parts.forEach((p, i) => p.hidden && this.modelled.add(i));
  }

  private matFor(m: THREE.Material | THREE.Material[]) {
    const name = (Array.isArray(m) ? m[0] : m).name;
    return this.mats[name] ?? this.mats.trim;
  }

  private collect(root: THREE.Object3D, name: string) {
    const node = name === "*" ? root : root.getObjectByName(name);
    const out: THREE.Mesh[] = [];
    node?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
    });
    return out;
  }

  private emit(byMat: Map<THREE.Material, THREE.BufferGeometry[]>, center: THREE.Vector3, radius: number, shadows = true) {
    const meshes: THREE.Mesh[] = [];
    for (const [mat, geos] of byMat) {
      const g = mergeGeometries(geos, false);
      geos.forEach((x) => x.dispose());
      if (!g) continue;
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = shadows && mat !== this.mats.paint && mat !== this.mats.asphalt;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      meshes.push(m);
    }
    this.chunks.push({ center, radius, meshes });
  }

  private addBuildings(root: THREE.Object3D, ids: number[]) {
    const P = this.P;
    const f = new Frame();
    const m4 = new THREE.Matrix4();
    // ~280 m cells, so far-away buildings can be hidden and culled
    const cells = new Map<string, { byMat: Map<THREE.Material, THREE.BufferGeometry[]>; center: THREE.Vector3; n: number; ids: number[] }>();
    for (const i of ids) {
      const p = P.data.parts[i];
      const meshes = this.collect(root, `b${i}`);
      if (!meshes.length) continue;
      f.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), P.R, p.yaw ?? 0);
      f.matrix(m4);
      const key = `${Math.round(p.d[0] * 6)},${Math.round(p.d[1] * 6)},${Math.round(p.d[2] * 6)}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { byMat: new Map(), center: new THREE.Vector3(), n: 0, ids: [] }));
      c.center.add(f.o);
      c.n++;
      c.ids.push(i);
      for (const me of meshes) {
        const g = me.geometry.clone();
        g.applyMatrix4(m4);
        const mat = this.matFor(me.material);
        let l = c.byMat.get(mat);
        if (!l) c.byMat.set(mat, (l = []));
        l.push(g);
      }
      this.modelled.add(i);
    }
    for (const c of cells.values()) {
      c.center.divideScalar(c.n);
      let radius = 0;
      for (const i of c.ids) {
        const d = P.data.parts[i].d;
        radius = Math.max(radius, c.center.distanceTo(new THREE.Vector3(d[0], d[1], d[2]).multiplyScalar(P.R)) + 80);
      }
      this.emit(c.byMat, c.center, radius);
    }
  }

  /** CityBuilder kit buildings: one InstancedMesh per model primitive, placed and scaled per part */
  private addKits(root: THREE.Object3D, ids: number[]) {
    const P = this.P;
    const f = new Frame();
    const byModel = new Map<string, THREE.Matrix4[]>();
    const center = new THREE.Vector3();
    const t = new THREE.Matrix4(), r = new THREE.Matrix4(), sc = new THREE.Matrix4();
    for (const i of ids) {
      const p = P.data.parts[i];
      if (!p.kit) continue;
      const [name, rot, k] = p.kit;
      f.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), P.R, p.yaw ?? 0);
      const m = f.matrix(new THREE.Matrix4()).multiply(t.makeTranslation(0, p.base ?? 0, 0)).multiply(r.makeRotationY(rot ? Math.PI / 2 : 0)).multiply(sc.makeScale(k, k, k));
      let l = byModel.get(name);
      if (!l) byModel.set(name, (l = []));
      l.push(m);
      center.add(f.o);
      this.modelled.add(i);
    }
    if (!byModel.size) return;
    center.divideScalar(ids.length);
    const meshes: THREE.Mesh[] = [];
    // gas stations stand on a paved forecourt with parking bays
    const apron: THREE.BufferGeometry[] = [], paint: THREE.BufferGeometry[] = [];
    for (const i of ids) {
      const p = P.data.parts[i];
      if (!p.gas) continue;
      f.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), P.R, p.yaw ?? 0);
      const m = f.matrix(new THREE.Matrix4());
      const pl = new THREE.PlaneGeometry(p.w ?? 34, p.dd ?? 24, 6, 4).rotateX(-Math.PI / 2);
      const uv = pl.getAttribute("uv") as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) * (p.w ?? 34)) / 12, (uv.getY(k) * (p.dd ?? 24)) / 12);
      pl.translate(0, (p.base ?? 0) + 0.04, 0).applyMatrix4(m);
      pl.setAttribute("color", new THREE.Float32BufferAttribute(new Array(pl.getAttribute("position").count * 3).fill(1), 3));
      if (!P.data.roadmesh?.length) apron.push(pl);
      else pl.dispose();
      for (const sz of [-1, 1])
        for (let k = -4; k <= 4; k++) {
          const ln = new THREE.PlaneGeometry(0.14, 4.6).rotateX(-Math.PI / 2).translate(k * 3.2, (p.base ?? 0) + 0.07, sz * 8.6).applyMatrix4(m);
          ln.setAttribute("color", new THREE.Float32BufferAttribute(new Array(ln.getAttribute("position").count * 3).fill(0.92), 3));
          paint.push(ln);
        }
    }
    for (const [geos, mat] of [[apron, this.mats.asphalt], [paint, this.mats.paint]] as const) {
      if (!geos.length) continue;
      const g = mergeGeometries(geos.map((x) => x.index ? x.toNonIndexed() : x), false);
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      meshes.push(mesh);
    }
    for (const [name, mats] of byModel) {
      for (const me of this.collect(root, name)) {
        const mat = me.material as THREE.MeshStandardMaterial;
        mat.envMapIntensity = 1.0;
        cutMaterial(mat);
        const im = new THREE.InstancedMesh(me.geometry, mat, mats.length);
        mats.forEach((m, k) => im.setMatrixAt(k, m));
        im.castShadow = im.receiveShadow = true;
        im.computeBoundingSphere();
        this.group.add(im);
        meshes.push(im);
      }
    }
    // the instances can be spread over the whole planet (gas stations): the group must stay visible near any of them
    let radius = 900;
    for (const i of ids) {
      const d = P.data.parts[i].d;
      radius = Math.max(radius, center.distanceTo(_kc.set(d[0], d[1], d[2]).multiplyScalar(P.R)) + 400);
    }
    this.chunks.push({ center, radius, meshes });
  }

  /** city tangent plane -> sphere (exponential map), normals rotated with the surface */
  private bender(cm: { d: number[] }) {
    const R = this.P.R;
    const up = new THREE.Vector3(cm.d[0], cm.d[1], cm.d[2]).normalize();
    const f = new Frame(up, R);
    const t = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3();
    return {
      up, f,
      dir(x: number, z: number, out: THREE.Vector3) {
        t.copy(f.e).multiplyScalar(x).addScaledVector(f.s, z);
        const L = t.length();
        if (L < 1e-6) return out.copy(up);
        const a = L / R;
        return out.copy(up).multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a) / L);
      },
      bend(g: THREE.BufferGeometry) {
        const pos = g.getAttribute("position") as THREE.BufferAttribute;
        const nor = g.getAttribute("normal") as THREE.BufferAttribute | undefined;
        const P2 = new Float32Array(pos.count * 3), N2 = new Float32Array(pos.count * 3);
        for (let k = 0; k < pos.count; k++) {
          const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
          this.dir(x, z, d);
          P2[k * 3] = d.x * (R + y); P2[k * 3 + 1] = d.y * (R + y); P2[k * 3 + 2] = d.z * (R + y);
          q.setFromUnitVectors(up, d);
          if (nor) v.set(0, 0, 0).addScaledVector(f.e, nor.getX(k)).addScaledVector(f.u, nor.getY(k)).addScaledVector(f.s, nor.getZ(k)).applyQuaternion(q);
          else v.copy(d);
          N2[k * 3] = v.x; N2[k * 3 + 1] = v.y; N2[k * 3 + 2] = v.z;
        }
        g.setAttribute("position", new THREE.BufferAttribute(P2, 3));
        g.setAttribute("normal", new THREE.BufferAttribute(N2, 3));
      },
    };
  }

  /**
   * Curb skirts: where the outer edge of a paved or lawn surface stands above the terrain (the city pad
   * ends, a sidewalk runs along a slope) a wall drops from the edge into the ground, so you never see
   * under the street. Edges are found across every walkable surface of the chart together, so seams
   * between road, kerb and sidewalk inside the city are not skirted. Geometry in chart coordinates.
   */
  private skirts(geos: THREE.BufferGeometry[], B: ReturnType<CityMeshes["bender"]>) {
    const P = this.P;
    const kq = (x: number, y: number, z: number) => `${Math.round(x * 50)},${Math.round(y * 50)},${Math.round(z * 50)}`;
    const edges = new Map<string, { a: number[]; b: number[]; c: number[]; n: number }>();
    for (const g of geos) {
      const pos = g.getAttribute("position");
      const ix = g.getIndex();
      const n = ix ? ix.count : pos.count;
      for (let t = 0; t + 2 < n; t += 3) {
        const vi = [0, 1, 2].map((k) => (ix ? ix.getX(t + k) : t + k));
        const v = vi.map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
        const ux = v[1][0] - v[0][0], uy = v[1][1] - v[0][1], uz = v[1][2] - v[0][2];
        const wx = v[2][0] - v[0][0], wy = v[2][1] - v[0][1], wz = v[2][2] - v[0][2];
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        const nl = Math.hypot(nx, ny, nz);
        if (nl < 1e-9 || Math.abs(ny) / nl < 0.6) continue;
        for (let e = 0; e < 3; e++) {
          const a = v[e], b = v[(e + 1) % 3], c = v[(e + 2) % 3];
          const ka = kq(a[0], a[1], a[2]), kb = kq(b[0], b[1], b[2]);
          const key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
          const ex = edges.get(key);
          if (ex) ex.n++;
          else edges.set(key, { a, b, c, n: 1 });
        }
      }
    }
    const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    const d = new THREE.Vector3();
    const groundAt = (x: number, z: number) => P.terrainHeight(B.dir(x, z, d));
    for (const { a, b, c, n } of edges.values()) {
      if (n !== 1) continue;
      const ex = b[0] - a[0], ez = b[2] - a[2];
      const L = Math.hypot(ex, ez);
      if (L < 0.02) continue;
      // outward: away from the triangle's third corner
      let ox = -ez / L, oz = ex / L;
      const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, my = (a[1] + b[1]) / 2;
      if ((c[0] - mx) * ox + (c[2] - mz) * oz > 0) { ox = -ox; oz = -oz; }
      // another surface carries on past this edge: an inner seam, nothing to hide
      const ph = this.paved.height(B.dir(mx + ox * 0.35, mz + oz * 0.35, d));
      if (ph > my - 0.6) continue;
      const ga = groundAt(a[0], a[2]), gb = groundAt(b[0], b[2]), gm = groundAt(mx + ox * 0.3, mz + oz * 0.3);
      const gap = my - Math.min(ga, gb, gm);
      // flush with the ground, or a bridge / overpass high above it: no skirt
      if (gap < 0.04 || gap > 4) continue;
      const ya = Math.min(ga, gm) - 0.35, yb = Math.min(gb, gm) - 0.35;
      const quad = [a[0], a[1], a[2], b[0], b[1], b[2], b[0], yb, b[2], a[0], ya, a[2]];
      // wind it to face outward
      const flip = ex * oz - ez * ox > 0;
      const order = flip ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const k of order) {
        pos.push(quad[k * 3], quad[k * 3 + 1], quad[k * 3 + 2]);
        nor.push(ox, 0, oz);
        uv.push(k === 1 || k === 2 ? L / 1.5 : 0, k >= 2 ? (a[1] - (k === 2 ? yb : ya)) / 1.5 : 0);
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }

  private _skirt: THREE.Material | null = null;
  /** the kerb stone, kept as its own material so skirts merge separately from the street meshes */
  private skirtMat() {
    if (!this._skirt) {
      const m = (this.mats.curb as THREE.MeshStandardMaterial).clone();
      Object.assign(m, { polygonOffset: false });
      this._skirt = m;
    }
    return this._skirt;
  }

  private addStreets(root: THREE.Object3D, cm: { d: number[]; R: number }) {
    const B = this.bender(cm);
    const chart = this.paved.chart(B.up, B.f.e, B.f.s, cm.R);
    const flat: THREE.BufferGeometry[] = [];
    // group the 120 m tiles into ~4 chunks by quadrant so distant ones can be hidden
    const quads = new Map<string, Map<THREE.Material, THREE.BufferGeometry[]>>();
    root.traverse((o) => {
      const me = o as THREE.Mesh;
      if (!me.isMesh) return;
      const g = me.geometry.clone();
      me.updateWorldMatrix(true, false);
      g.applyMatrix4(me.matrixWorld);
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new THREE.Vector3());
      if (WALKABLE.has((me.material as THREE.Material).name)) {
        this.paved.add(chart, g, (me.material as THREE.Material).name === "grass");
        flat.push(g.clone());
      }
      B.bend(g);
      const key = `${c.x > 0 ? 1 : 0}${c.z > 0 ? 1 : 0}`;
      let byMat = quads.get(key);
      if (!byMat) quads.set(key, (byMat = new Map()));
      const mat = this.matFor(me.material);
      let l = byMat.get(mat);
      if (!l) byMat.set(mat, (l = []));
      l.push(g);
    });
    const sk = this.skirts(flat, B);
    flat.forEach((g) => g.dispose());
    if (sk) {
      B.bend(sk);
      this.emit(new Map([[this.skirtMat(), [sk]]]), B.up.clone().multiplyScalar(this.P.R), cm.R + 100, false);
    }
    for (const [key, byMat] of quads) {
      const qx = key[0] === "1" ? 1 : -1, qz = key[1] === "1" ? 1 : -1;
      const c = B.dir(qx * cm.R * 0.5, qz * cm.R * 0.5, new THREE.Vector3()).multiplyScalar(this.P.R);
      this.emit(byMat, c, cm.R * 0.8 + 60, false);
    }
  }

  /** country roads: each chart is a tangent plane (like a small city) bent onto the sphere; y is the height above the planet radius */
  private addRoadCharts(root: THREE.Object3D, rms: NonNullable<Planet["data"]["roadmesh"]>) {
    const byChart = new Map<number, THREE.Mesh[]>();
    root.traverse((o) => {
      const me = o as THREE.Mesh;
      if (!me.isMesh) return;
      let n: THREE.Object3D | null = me;
      while (n && !/^c\d+_/.test(n.name)) n = n.parent;
      if (!n) return;
      const ci = parseInt(n.name.slice(1));
      let l = byChart.get(ci);
      if (!l) byChart.set(ci, (l = []));
      l.push(me);
    });
    for (const rm of rms) {
      const meshes = byChart.get(rm.chart);
      if (!meshes) continue;
      const B = this.bender(rm);
      const chart = this.paved.chart(B.up, B.f.e, B.f.s, rm.R);
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      const flat: THREE.BufferGeometry[] = [];
      for (const me of meshes) {
        const g = me.geometry.clone();
        me.updateWorldMatrix(true, false);
        g.applyMatrix4(me.matrixWorld);
        if (WALKABLE.has((me.material as THREE.Material).name)) {
          this.paved.add(chart, g, (me.material as THREE.Material).name === "grass");
          flat.push(g.clone());
        }
        B.bend(g);
        const mat = this.matFor(me.material);
        let l = byMat.get(mat);
        if (!l) byMat.set(mat, (l = []));
        l.push(g);
      }
      const sk = this.skirts(flat, B);
      flat.forEach((g) => g.dispose());
      if (sk) {
        B.bend(sk);
        byMat.set(this.skirtMat(), [sk]);
      }
      this.emit(byMat, B.up.clone().multiplyScalar(this.P.R), rm.R + 60, false);
    }
  }

  private addProps(root: THREE.Object3D) {
    const P = this.P;
    const proto = (name: string) => this.collect(root, name).map((m) => ({ geo: m.geometry, mat: this.matFor(m.material) }));
    const lamp = proto("lamp"), pole = proto("tl_pole"), arm = proto("tl_arm"), head = proto("tl_head");
    const m4 = new THREE.Matrix4(), s = new THREE.Matrix4(), e = new THREE.Vector3(), up = new THREE.Vector3(), so = new THREE.Vector3(), d = new THREE.Vector3(), pos = new THREE.Vector3();
    const sets: { d: number[]; R: number; pad?: number; lamps: number[][]; lights: number[][]; props?: Record<string, number[][]> }[] = [...(P.data.citymesh ?? []), ...(P.data.roadmesh ?? [])];
    for (const cm of sets) {
      const B = this.bender(cm);
      const city = cm.pad !== undefined;
      const place = (x: number, z: number, yaw: number, yy = 0, lift = 0.17) => {
        const y = (city ? cm.pad! : yy) + lift;
        B.dir(x, z, d);
        up.copy(d);
        // yaw is measured in the city's tangent plane; carry that direction over to this point
        e.copy(B.f.e).multiplyScalar(Math.cos(yaw)).addScaledVector(B.f.s, Math.sin(yaw));
        e.addScaledVector(up, -e.dot(up)).normalize();
        so.copy(e).cross(up);
        pos.copy(d).multiplyScalar(P.R + y);
        return m4.makeBasis(e, up, so).setPosition(pos);
      };
      const inst = (parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[], mats: THREE.Matrix4[]) => {
        if (!mats.length) return;
        const meshes: THREE.Mesh[] = [];
        for (const { geo, mat } of parts) {
          const im = new THREE.InstancedMesh(geo, mat, mats.length);
          mats.forEach((mm, k) => im.setMatrixAt(k, mm));
          im.castShadow = true;
          im.computeBoundingSphere();
          this.group.add(im);
          meshes.push(im);
        }
        this.chunks.push({ center: B.up.clone().multiplyScalar(P.R), radius: cm.R + 80, meshes });
      };
      // park furniture stands on the lawn
      for (const [name, list] of Object.entries(cm.props ?? {})) if (list.length) inst(proto(name), list.map(([x, z, yaw]) => place(x, z, yaw, 0, 0.02).clone()));
      inst(lamp, cm.lamps.map(([x, z, yaw, y]) => place(x, z, yaw, y).clone()));
      inst(pole, cm.lights.map(([x, z, yaw, , y]) => place(x, z, yaw, y).clone()));
      inst(arm, cm.lights.map(([x, z, yaw, l, y]) => place(x, z, yaw, y).clone().multiply(s.makeScale(l, 1, 1))));
      inst(head, cm.lights.map(([x, z, yaw, l, y]) => place(x, z, yaw, y).clone().multiply(s.makeTranslation(l, 0, 0))));
    }
  }

  update(cam: THREE.Vector3, viewDist: number) {
    for (const c of this.chunks) {
      const dd = c.center.distanceTo(cam) - c.radius;
      for (const m of c.meshes) m.visible = dd < viewDist;
    }
  }
}
