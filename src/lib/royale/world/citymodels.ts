// Optional hand-made city models (e.g. the KitBash3D Cyberpunk kit converted by
// tools/royale/blender_kitbash_city.py). They dress the exteriors of Rarible City's towers;
// the generated floors, stairs and walls stay underneath for collision, so every tower is still enterable.
import * as THREE from "three";
import { asset, loadModel, packed } from "../assets";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import type { Building, World } from "./world";
import { cutMaterial } from "./materials";

export type CityModelInfo = { id: string; file: string; w: number; d: number; h: number; tris: number; kind: "building" | "prop" };
type Placed = { obj: THREE.Object3D; x: number; z: number };

const BASE = () => asset("city/");

export async function loadCityManifest(): Promise<CityModelInfo[] | null> {
  try {
    const r = await fetch(BASE() + "manifest.json", { cache: "no-cache" });
    if (!r.ok) return null;
    const j = await r.json();
    const list = (j.models as CityModelInfo[]).filter((m) => m.kind === "building" && m.h > 8);
    return list.length ? list : null;
  } catch {
    return null;
  }
}

/** which city buildings get a model, decided before the procedural shells are built */
export function assignModels(world: World, models: CityModelInfo[]) {
  const out = new Map<number, CityModelInfo>();
  for (const b of world.buildings) {
    if (b.poi !== "city" || (b.kind !== "tower" && b.kind !== "office")) continue;
    const H = b.top - b.base + 1.1;
    // prefer models whose height and footprint ratio suit this building, deterministic per building
    const ranked = models
      .map((m, i) => {
        const aspect = Math.abs(Math.log((m.w / m.d) / (b.w / b.d)));
        const s = Math.min(b.w / m.w, b.d / m.d);
        const stretch = Math.abs(Math.log(H / (m.h * s)));
        return { m, score: aspect + stretch * 0.6 + (((b.id * 7919 + i * 104729) % 97) / 97) * 0.6 };
      })
      .sort((a, b2) => a.score - b2.score);
    out.set(b.id, ranked[0].m);
  }
  return out;
}

export class CityModels {
  readonly group = new THREE.Group();
  private placed: Placed[] = [];

  static async create(world: World, assigned: Map<number, CityModelInfo>, onProgress?: (p: number) => void) {
    const cm = new CityModels();
    const draco = new DRACOLoader().setDecoderPath(asset("draco/"));
    if (packed) draco.setDecoderConfig({ type: "js" });
    const loader = new GLTFLoader().setDRACOLoader(draco);
    const needed = [...new Set([...assigned.values()].map((m) => m.file))];
    const scenes = new Map<string, THREE.Object3D>();
    let done = 0;
    await Promise.all(
      needed.map(async (file) => {
        try {
          const g = await loadModel(loader, BASE() + (packed ? file + ".json" : file));
          g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.castShadow = m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mat) => {
              const sm = mat as THREE.MeshStandardMaterial;
              // the kit's neon signs, holograms and window strips: let them glow (bloom picks them up)
              if (sm.emissiveMap) {
                sm.emissive.set("#ffffff");
                sm.emissiveIntensity = 2.4;
              }
              sm.envMapIntensity = 0.9;
              cutMaterial(sm);
            });
          });
          scenes.set(file, g.scene);
        } catch {
          /* a missing model just keeps the procedural tower */
        }
        onProgress?.(++done / needed.length);
      }),
    );
    draco.dispose();
    const byId = new Map(world.buildings.map((b) => [b.id, b]));
    for (const [id, info] of assigned) {
      const src = scenes.get(info.file);
      const b = byId.get(id);
      if (!src || !b) {
        assigned.delete(id);
        continue;
      }
      cm.place(src, info, b);
    }
    return cm;
  }

  private place(src: THREE.Object3D, m: CityModelInfo, b: Building) {
    const H = b.top - b.base + 1.1;
    const s = Math.min(b.w / m.w, b.d / m.d) * 1.02;
    const sy = Math.max(s * 0.6, Math.min(s * 1.8, H / m.h));
    const obj = src.clone();
    const holder = new THREE.Group();
    holder.add(obj);
    holder.position.set(b.x, b.base - 0.05, b.z);
    holder.rotation.y = (b.rot * Math.PI) / 2;
    // the model's x/z footprint follows the building's local w/d axes
    holder.scale.set(s, sy, s);
    this.group.add(holder);
    this.placed.push({ obj: holder, x: b.x, z: b.z });
  }

  update(cam: THREE.Vector3, viewDist: number) {
    for (const p of this.placed) p.obj.visible = Math.hypot(p.x - cam.x, p.z - cam.z) < viewDist;
  }
}
