// Instanced tropical foliage (palms, jungle trees, big leafy plants) and mossy boulders,
// in 500 m cells with distance culling, wind sway and top-down cutaway near the player.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TREEN, type World } from "./world";
import { addCut, NOISE_GLSL, shared, stylized } from "./materials";
import { barkTex, frondTex, leafTex, rockTex } from "./textures";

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

export function palm(): Kind {
  const trunk: THREE.BufferGeometry[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.CylinderGeometry(0.2 - i * 0.012, 0.27 - i * 0.012, 1.45, 7, 1);
    seg.rotateZ(-0.05 - i * 0.02);
    seg.translate(x, y + 0.7, 0);
    trunk.push(tint(seg, "#ffffff"));
    y += 1.38;
    x += 0.1 + i * 0.05;
  }
  const leaves: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 10; f++) {
    const fr = bentCard(5.2 + (f % 3) * 0.4, 1.5, 2.6, 1.2);
    fr.rotateY((f / 10) * Math.PI * 2 + (f % 2) * 0.2);
    fr.translate(x, y + 0.1, 0);
    leaves.push(tint(fr, f % 2 ? "#ffffff" : "#d9f0c0"));
  }
  const nut = new THREE.IcosahedronGeometry(0.3, 0);
  nut.translate(x + 0.25, y - 0.25, 0.2);
  trunk.push(tint(nut, "#5d3f22"));
  return { trunk: mergeGeometries(trunk)!, leaves: mergeGeometries(leaves)! };
}

export function jungleTree(): Kind {
  const trunk: THREE.BufferGeometry[] = [];
  const t = new THREE.CylinderGeometry(0.35, 0.55, 6.5, 8);
  t.translate(0, 3.25, 0);
  trunk.push(tint(t, "#c9b8a0"));
  for (const [ang, h] of [[0.6, 4.6], [2.6, 5.3], [4.4, 4.9]]) {
    const br = new THREE.CylinderGeometry(0.12, 0.2, 2.6, 6);
    br.translate(0, 1.3, 0);
    br.rotateZ(0.9);
    br.rotateY(ang);
    br.translate(0, h, 0);
    trunk.push(tint(br, "#c9b8a0"));
  }
  const leaves: THREE.BufferGeometry[] = [];
  // dense crown of broad leaf cards
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 * 3.1;
    const ring = i % 3;
    const card = bentCard(2.6 + Math.random(), 1.5, 0.8, 0.3, 3);
    card.rotateZ(0.15 + ring * 0.12);
    card.rotateY(a);
    card.translate(Math.cos(a) * ring * 0.9, 6.2 + ring * 0.7 + Math.random() * 0.6, -Math.sin(a) * ring * 0.9);
    leaves.push(tint(card, ["#ffffff", "#e6f5d0", "#cfe6b8"][i % 3]));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const card = bentCard(2.2, 1.6, 0.2, 0.9, 3);
    card.rotateY(a);
    card.translate(0, 7.9, 0);
    leaves.push(tint(card, "#f4ffe8"));
  }
  return { trunk: mergeGeometries(trunk)!, leaves: mergeGeometries(leaves)! };
}

/** a city street tree (plane / elm): straight trunk, a few limbs, a round crown of leaf cards */
export function broadleafTree(): Kind {
  const trunk: THREE.BufferGeometry[] = [];
  const t = new THREE.CylinderGeometry(0.18, 0.3, 4.2, 7);
  t.translate(0, 2.1, 0);
  trunk.push(tint(t, "#a89a88"));
  for (const [ang, h, tilt] of [[0.3, 3.4, 0.7], [2.3, 3.8, 0.6], [4.2, 3.6, 0.75], [5.4, 4.1, 0.5]]) {
    const br = new THREE.CylinderGeometry(0.07, 0.13, 2.4, 5);
    br.translate(0, 1.2, 0);
    br.rotateZ(tilt);
    br.rotateY(ang);
    br.translate(0, h, 0);
    trunk.push(tint(br, "#a89a88"));
  }
  const leaves: THREE.BufferGeometry[] = [];
  const n = 90;
  for (let i = 0; i < n; i++) {
    // points spread over an ellipsoid crown (golden spiral), cards facing outward
    const yv = 1 - (i / (n - 1)) * 1.7;
    const r = Math.sqrt(Math.max(0, 1 - yv * yv));
    const a = i * 2.399;
    const nx = Math.cos(a) * r, nz = Math.sin(a) * r;
    const card = new THREE.PlaneGeometry(1.7, 1.5);
    card.rotateX(-Math.PI / 2 + (Math.random() - 0.5) * 0.9);
    card.rotateY(-a + Math.random() * 0.6);
    card.translate(nx * 3.0, 6.2 + yv * 2.3, nz * 3.0);
    leaves.push(tint(card, ["#ffffff", "#e8f2d8", "#d6e8c0", "#f2f8e6"][i % 4]));
  }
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
  m.onBeforeCompile = (s) => swayShader(s, sway, cutR);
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
      [barkMat, foliageMaterial(leafTex())],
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
