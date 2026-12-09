// Models built in Blender (models.glb) -> one merged geometry per model, drawn with a single
// shared "kit" material. Per-vertex attributes carry what used to be separate materials:
//   color  base colour        aMix (suit tint, glow tint, emissive strength)        aPbr (metalness, roughness)
// so a whole character part is one draw call and can still be tinted per player.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import glbBytes from '../models.glb';

const EMIS = { Glow: 1.5, Cyan: 1.5, Eye: 2.2, Magma: 2.4, Ice: 0.22, Gold: 0.12, Hazard: 0.1 };
const SUIT = { Suit: 1 };
const GLOW = { Glow: 1, Cyan: 1 };
const geos = {};

function floats(attr, n) {
  const out = new Float32Array(attr.count * n);
  for (let i = 0; i < attr.count; i++) { out[i * n] = attr.getX(i); if (n > 1) out[i * n + 1] = attr.getY(i); if (n > 2) out[i * n + 2] = attr.getZ(i); }
  return out;
}

export async function loadAssets() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const buf = glbBytes.buffer.slice(glbBytes.byteOffset, glbBytes.byteOffset + glbBytes.byteLength);
  const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
  gltf.scene.updateMatrixWorld(true);
  for (const node of gltf.scene.children) {
    const parts = [];
    node.traverse((m) => {
      if (!m.isMesh) return;
      const src = m.geometry, mat = m.material, name = mat.name || '';
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(floats(src.attributes.position, 3), 3));
      const cnt = src.attributes.position.count;
      if (src.attributes.normal) g.setAttribute('normal', new THREE.BufferAttribute(floats(src.attributes.normal, 3), 3));
      if (node.name === 'Body') g.setAttribute('uv', new THREE.BufferAttribute(src.attributes.uv ? floats(src.attributes.uv, 2) : new Float32Array(cnt * 2), 2));
      if (src.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
      g.applyMatrix4(m.matrixWorld);
      if (g.attributes.normal) g.normalizeNormals(); else g.computeVertexNormals();
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3), mix = new Float32Array(n * 3), pbr = new Float32Array(n * 2);
      const c = mat.color || new THREE.Color(1, 1, 1);
      for (let i = 0; i < n; i++) {
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
        mix[i * 3] = SUIT[name] || 0; mix[i * 3 + 1] = GLOW[name] || 0; mix[i * 3 + 2] = EMIS[name] || 0;
        pbr[i * 2] = mat.metalness ?? 0; pbr[i * 2 + 1] = mat.roughness ?? 0.5;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aMix', new THREE.BufferAttribute(mix, 3));
      g.setAttribute('aPbr', new THREE.BufferAttribute(pbr, 2));
      parts.push(g);
    });
    if (!parts.length) continue;
    const merged = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
    merged.computeBoundingSphere(); merged.computeBoundingBox();
    merged.userData.shared = true;
    geos[node.name] = merged;
  }
  return Object.keys(geos);
}

export function geo(name) { return geos[name]; }
export function hasModel(name) { return !!geos[name]; }

const matCache = {};
/** One material for every Blender model. suit/glow tint the marked parts; rim adds a glossy edge light. */
export function kitMat(o = {}) {
  const key = o.key === false ? null : `${o.suit || ''}|${o.glow || ''}|${o.rim || 0}|${o.map ? o.map.uuid : ''}|${o.transparent ? 1 : 0}`;
  if (key && matCache[key]) return matCache[key];
  const u = {
    uSuit: { value: new THREE.Color(o.suit || '#ffffff') },
    uGlow: { value: new THREE.Color(o.glow || '#38e8ff') },
    uRim: { value: o.rim ?? 0.25 },
    uFlash: { value: 0 },
    uGlowK: { value: o.glowK ?? 1 },
  };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: o.map || null, transparent: !!o.transparent, opacity: o.opacity ?? 1, envMapIntensity: 1 });
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute vec3 aMix;\nattribute vec2 aPbr;\nvarying vec3 vMix;\nvarying vec2 vPbr;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMix = aMix; vPbr = aPbr;');
    sh.fragmentShader = 'uniform vec3 uSuit;\nuniform vec3 uGlow;\nuniform float uRim;\nuniform float uFlash;\nuniform float uGlowK;\nvarying vec3 vMix;\nvarying vec2 vPbr;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(mix(vColor.rgb, uSuit, vMix.x), uGlow, vMix.y);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPbr.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.x;')
      .replace('#include <emissivemap_fragment>', `float kRim = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * (vMix.z * uGlowK + kRim * uRim) + vec3(uFlash);`);
  };
  m.customProgramCacheKey = () => 'dgkit' + (o.map ? 'm' : '');
  if (key) matCache[key] = m;
  return m;
}

export function model(name, o = {}) {
  const g = geos[name];
  if (!g) return new THREE.Group();
  const m = new THREE.Mesh(g, o.material || kitMat(o));
  m.castShadow = o.cast !== false; m.receiveShadow = !!o.receive;
  if (o.scale) { if (Array.isArray(o.scale)) m.scale.set(o.scale[0], o.scale[1], o.scale[2]); else m.scale.setScalar(o.scale); }
  return m;
}
