// Instanced tropical foliage (palms, jungle trees, big leafy plants) and mossy boulders,
// in 500 m cells with distance culling, wind sway and top-down cutaway near the player.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TREEN, type World } from "./world";
import { addCut, NOISE_GLSL, shared, stylized } from "./materials";
import { barkTex, canopyTex, frondTex, leafTex, rockTex } from "./textures";

const CELL = 500;

export function tint(g: THREE.BufferGeometry, c: string, jitter = 0) {
  const col = new THREE.Color(c);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  const j = 1 + (Math.random() - 0.5) * jitter;
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r * j; a[i * 3 + 1] = col.g * j; a[i * 3 + 2] = col.b * j;
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}

/** a bent card (frond / leaf) from base (0,0,0) outward along +x, drooping by `droop` */
export function bentCard(len: number, width: number, droop: number, lift: number, segs = 6) {
  const g = new THREE.PlaneGeometry(len, width, segs, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const t = x / len;
    p.setY(i, lift * t - droop * t * t);
    // uv: texture runs along v
    uv.setXY(i, uv.getY(i), 1 - t);
  }
  g.computeVertexNormals();
  return g;
}

export type Kind = { trunk: THREE.BufferGeometry | null; leaves: THREE.BufferGeometry | null };

/** deterministic scatter for the tree models */
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** a smooth tapered tube through the given points: a trunk or a limb */
export function limb(pts: [number, number, number][], r0: number, r1: number, sides = 7, col = "#ffffff") {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const segs = Math.max(3, (pts.length - 1) * 3);
  const g = new THREE.TubeGeometry(curve, segs, 1, sides, false);
  const pos = g.attributes.position, uv = g.attributes.uv;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  const len = curve.getLength();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = r0 + (r1 - r0) * (i / segs);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
      uv.setXY(k, (j / sides) * 2, (i / segs) * len * 0.5);
    }
  }
  g.computeVertexNormals();
  return tint(g, col);
}

/**
 * A crown: sprays of leaves scattered through an ellipsoid, each lit as part of the whole crown
 * (normals point out from the middle), so the tree shades like a round mass and not a stack of cards.
 */
function crown(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, n: number, size: number, rnd: () => number, tones: string[]) {
  const out: THREE.BufferGeometry[] = [];
  const nrm = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // golden-spiral directions, pushed toward the outside of the crown
    const yv = 1 - (i / (n - 1)) * 1.85;
    const rr = Math.sqrt(Math.max(0, 1 - yv * yv));
    const a = i * 2.399 + rnd() * 0.5;
    const k = 0.5 + 0.5 * Math.sqrt(rnd());
    const x = Math.cos(a) * rr * rx * k, y = yv * ry * k, z = Math.sin(a) * rr * rz * k;
    const sz = size * (0.8 + rnd() * 0.5);
    const card = new THREE.PlaneGeometry(sz, sz);
    card.rotateZ(rnd() * 6.283);
    card.rotateX(-Math.PI / 2 + (rnd() - 0.5) * 2.0);
    card.rotateY(rnd() * 6.283);
    card.translate(cx + x, cy + y, cz + z);
    nrm.set(x / rx, y / ry + 0.35, z / rz).normalize();
    const na = card.attributes.normal;
    for (let q = 0; q < na.count; q++) na.setXYZ(q, nrm.x, nrm.y, nrm.z);
    // darker inside and underneath, sunlit on top
    const shade = 0.62 + 0.38 * Math.min(1, Math.max(0, 0.45 + yv * 0.5 + (k - 0.75)));
    const col = new THREE.Color(tones[i % tones.length]).multiplyScalar(shade);
    out.push(tint(card, "#" + col.getHexString()));
  }
  return out;
}

export function palm(): Kind {
  const trunk: THREE.BufferGeometry[] = [];
  const x = 1.75, y = 9.66;
  trunk.push(limb([[0, -0.3, 0], [0.12, 2.4, 0], [0.5, 5.2, 0], [1.1, 7.8, 0], [x, y, 0]], 0.33, 0.17, 8));
  const rnd = seeded(41);
  const leaves: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 18; f++) {
    // an upper tier that still rises and a lower one that hangs
    const low = f % 3 === 2;
    const fr = bentCard(4.6 + rnd() * 1.2, 1.5, low ? 3.4 + rnd() * 0.6 : 2.0 + rnd() * 0.8, low ? 0.5 : 1.3 + rnd() * 0.5, 7);
    fr.rotateX((rnd() - 0.5) * 0.5);
    fr.rotateY((f / 18) * Math.PI * 2 + rnd() * 0.25);
    fr.translate(x, y + 0.05, 0);
    leaves.push(tint(fr, ["#ffffff", "#d9f0c0", "#eaf6d6"][f % 3]));
  }
  for (let k = 0; k < 3; k++) {
    const nut = new THREE.IcosahedronGeometry(0.24, 1);
    nut.translate(x + Math.cos(k * 2.1) * 0.28, y - 0.3, Math.sin(k * 2.1) * 0.28);
    trunk.push(tint(nut, "#5d3f22"));
  }
  return { trunk: mergeGeometries(trunk)!, leaves: mergeGeometries(leaves)! };
}

export function jungleTree(): Kind {
  const rnd = seeded(77);
  const trunk: THREE.BufferGeometry[] = [];
  trunk.push(limb([[0, -0.3, 0], [0.1, 2.2, 0.05], [-0.08, 4.6, -0.05], [0.05, 7.0, 0]], 0.6, 0.26, 8, "#c9b8a0"));
  // buttress roots
  for (let k = 0; k < 4; k++) {
    const a = k * 1.571 + 0.4;
    trunk.push(limb([[Math.cos(a) * 1.0, -0.2, Math.sin(a) * 1.0], [Math.cos(a) * 0.5, 0.35, Math.sin(a) * 0.5], [Math.cos(a) * 0.25, 1.3, Math.sin(a) * 0.25]], 0.2, 0.12, 5, "#c9b8a0"));
  }
  const tips: [number, number, number][] = [];
  for (let k = 0; k < 6; k++) {
    const a = k * 1.047 + rnd() * 0.5, h = 4.6 + rnd() * 1.6, out = 2.0 + rnd() * 1.2;
    const tip: [number, number, number] = [Math.cos(a) * out, h + 1.6 + rnd() * 0.8, Math.sin(a) * out];
    trunk.push(limb([[0, h, 0], [Math.cos(a) * out * 0.5, h + 0.5, Math.sin(a) * out * 0.5], tip], 0.2, 0.06, 5, "#c9b8a0"));
    tips.push(tip);
  }
  const tones = ["#ffffff", "#e6f5d0", "#cfe6b8", "#f2fbe4", "#d9eec6"];
  const leaves = crown(0, 8.4, 0, 4.2, 2.3, 4.2, 96, 2.5, rnd, tones);
  for (const t of tips) leaves.push(...crown(t[0], t[1] + 0.3, t[2], 1.9, 1.2, 1.9, 12, 2.1, rnd, tones));
  return { trunk: mergeGeometries(trunk)!, leaves: mergeGeometries(leaves)! };
}

/** a city street tree (plane / elm): a trunk that forks into limbs under a full round crown */
export function broadleafTree(): Kind {
  const rnd = seeded(5);
  const trunk: THREE.BufferGeometry[] = [];
  trunk.push(limb([[0, -0.3, 0], [0.06, 1.6, 0.03], [-0.05, 3.2, -0.02], [0.04, 5.0, 0]], 0.34, 0.15, 8, "#a89a88"));
  const tips: [number, number, number][] = [];
  for (let k = 0; k < 6; k++) {
    const a = k * 1.047 + rnd() * 0.6, h = 2.9 + rnd() * 1.5, out = 1.5 + rnd() * 1.0;
    const tip: [number, number, number] = [Math.cos(a) * out, h + 1.7 + rnd() * 0.7, Math.sin(a) * out];
    trunk.push(limb([[0, h, 0], [Math.cos(a) * out * 0.45, h + 0.6, Math.sin(a) * out * 0.45], tip], 0.13, 0.04, 5, "#a89a88"));
    tips.push(tip);
  }
  const tones = ["#ffffff", "#e8f2d8", "#d6e8c0", "#f2f8e6", "#dcecc8"];
  const leaves = crown(0, 6.4, 0, 3.2, 2.5, 3.2, 84, 2.1, rnd, tones);
  for (const t of tips) leaves.push(...crown(t[0], t[1] + 0.2, t[2], 1.5, 1.0, 1.5, 9, 1.8, rnd, tones));
  return { trunk: mergeGeometries(trunk)!, leaves: mergeGeometries(leaves)! };
}

export function leafyPlant(): Kind {
  const leaves: THREE.BufferGeometry[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
    const card = bentCard(1.9 + Math.random() * 0.7, 1.1, 1.1, 1.6, 4);
    card.rotateY(a);
    card.translate(0, 0.05, 0);
    leaves.push(tint(card, i % 2 ? "#ffffff" : "#d8edc4"));
  }
  return { trunk: null, leaves: mergeGeometries(leaves)! };
}

export function boulder(): Kind {
  const g = new THREE.IcosahedronGeometry(1.2, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    const n = 1 + 0.18 * Math.sin(v.x * 3.1) * Math.cos(v.z * 2.7) + 0.1 * Math.sin(v.y * 5.3);
    v.multiplyScalar(n);
    v.y = v.y * 0.75 + 0.5;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return { trunk: tint(g, "#ffffff"), leaves: null };
}

export function swayShader(s: THREE.WebGLProgramParametersWithUniforms, amount: number, cutR: number) {
  s.uniforms.uTime = shared.time;
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec3 vWPos;")
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
        float sw = max(0.0, transformed.y - 0.3) * ${amount.toFixed(3)};
        transformed.x += sin(uTime * 1.3 + ph) * sw;
        transformed.z += cos(uTime * 1.1 + ph) * sw * 0.6;
        vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`,
    );
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWPos;");
  addCut(s, cutR);
}

export function foliageMaterial(map: THREE.Texture, sway = 0.03, cutR = 3.2) {
  const m = stylized({ map, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 });
  m.onBeforeCompile = (s) => {
    swayShader(s, sway, cutR);
    // a leaf is lit the same from both sides (light comes through it): keep the crown's own normal on back faces
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n  normal *= faceDirection;\n#endif");
  };
  m.customProgramCacheKey = () => `foliage|${sway}|${cutR}`;
  return m;
}

type Cell = { x: number; z: number; meshes: THREE.InstancedMesh[] };

export class Vegetation {
  readonly group = new THREE.Group();
  private cells: Cell[] = [];

  constructor(world: World) {
    const kinds = [palm(), jungleTree(), leafyPlant(), boulder()];
    const barkMat = stylized({ map: barkTex(), vertexColors: true, roughness: 0.95 });
    barkMat.onBeforeCompile = (s) => swayShader(s, 0.02, 3.2);
    const rockMat = stylized({ map: rockTex(), vertexColors: true, roughness: 0.92 });
    rockMat.onBeforeCompile = (s) => {
      swayShader(s, 0, 0.0);
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\n" + NOISE_GLSL)
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          vec3 cr = cross(dFdx(vWPos), dFdy(vWPos)); float cl = length(cr); vec3 wn = cl > 1e-10 ? cr / cl : vec3(0.0, 1.0, 0.0);
          float moss = smoothstep(0.45, 0.8, wn.y) * smoothstep(0.35, 0.6, rrFbm(vWPos.xz * 0.9));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.5, 0.2), moss);`,
        );
    };
    const mats: [THREE.Material | null, THREE.Material | null][] = [
      [barkMat, foliageMaterial(frondTex())],
      [barkMat, foliageMaterial(canopyTex())],
      [null, foliageMaterial(leafTex())],
      [rockMat, null],
    ];
    const n = Math.ceil(world.size / CELL);
    const buckets = new Map<number, number[][]>();
    const T = world.trees;
    for (let i = 0; i < T.length / TREEN; i++) {
      const o = i * TREEN;
      const cx = Math.floor((T[o] + world.size / 2) / CELL), cz = Math.floor((T[o + 2] + world.size / 2) / CELL);
      const k = cz * n + cx;
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = [[], [], [], []]));
      b[T[o + 3]]?.push(i);
    }
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (const [k, b] of buckets) {
      const cell: Cell = { x: ((k % n) + 0.5) * CELL - world.size / 2, z: (Math.floor(k / n) + 0.5) * CELL - world.size / 2, meshes: [] };
      b.forEach((ids, type) => {
        if (!ids.length) return;
        const kind = kinds[type];
        const parts: [THREE.BufferGeometry | null, THREE.Material | null][] = [[kind.trunk, mats[type][0]], [kind.leaves, mats[type][1]]];
        for (const [geo, mat] of parts) {
          if (!geo || !mat) continue;
          const im = new THREE.InstancedMesh(geo, mat, ids.length);
          ids.forEach((id, j) => {
            const o = id * TREEN;
            const rnd = (T[o] * 13.37 + T[o + 2] * 7.1) % (Math.PI * 2);
            e.set(type === 3 ? rnd * 0.3 : 0, rnd, type === 3 ? rnd * 0.2 : 0);
            q.setFromEuler(e);
            const sc = T[o + 4];
            const sy = type === 3 ? sc * 0.85 : sc * (0.9 + ((id * 7) % 5) * 0.05);
            m4.compose(v.set(T[o], T[o + 1], T[o + 2]), q, s.set(sc, sy, sc * (type === 3 ? 1.2 : 1)));
            im.setMatrixAt(j, m4);
          });
          im.castShadow = true;
          im.receiveShadow = type === 3;
          im.computeBoundingSphere();
          cell.meshes.push(im);
          this.group.add(im);
        }
      });
      this.cells.push(cell);
    }
  }

  update(cam: THREE.Vector3, viewDist: number) {
    for (const c of this.cells) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z) - CELL * 0.71;
      const vis = d < viewDist;
      const shadow = d < 140;
      for (const m of c.meshes) {
        m.visible = vis;
        m.castShadow = shadow;
      }
    }
  }
}
