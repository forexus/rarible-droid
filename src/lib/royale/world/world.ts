import { asset, packed } from "../assets";
// World data: loads the files written by tools/royale/worldgen.py (single source of truth for the map).

export type Poi = { id: string; name: string; x: number; z: number; r: number; tier: number; desc: string };
export type Road = { w: number; pts: [number, number, number][] };
export type Building = {
  id: number; kind: string; poi: string; x: number; z: number; w: number; d: number; rot: number;
  floors: number; fh: number; base: number; top: number; b0: number; b1: number; r0: number; r1: number;
};
export type VehicleSpawn = { type: VehicleType; x: number; y: number; z: number; rot: number; locked: boolean };
export type VehicleType = "car" | "sports" | "maserati" | "primaltador" | "jeep" | "truck" | "moto" | "boat" | "heli" | "apache" | "tank";
export type BossSpawn = { id: string; name: string; x: number; y: number; z: number; hp: number; poi: string; style: "magma" | "pirate" | "mech" };
export type Feature =
  | { type: "fire"; x: number; y: number; z: number; s: number }
  | { type: "waterfall"; x: number; z: number; top: number; bottom: number; w: number }
  | { type: "lava"; x: number; y: number; z: number; r: number }
  | { type: "cave"; x: number; y: number; z: number; size: number }
  | { type: "ship"; name: string; x: number; z: number }
  | { type: "bridge"; w: number; big: boolean; pts: [number, number, number][] };

export type World = {
  size: number;
  res: number;
  hmin: number;
  hmax: number;
  lava: number;
  heights: Float32Array;
  palette: { c: string; k: number }[];
  pois: Poi[];
  roads: Road[];
  /** 7 floats per box: cx, cy, cz, sx, sy, sz, colour */
  boxes: Float32Array;
  /** 8 floats per ramp: ax, ay, az, bx, by, bz, width, colour */
  ramps: Float32Array;
  buildings: Building[];
  doors: { id: string; box: number; keycard: boolean; name: string }[];
  bunker: { x: number; y: number; z: number; door: number };
  bosses: BossSpawn[];
  vehicles: VehicleSpawn[];
  /** 5 floats per spawn: x, y, z, tier(0-4), kind(0 floor, 1 chest, 2 ammo) */
  loot: Float32Array;
  /** 5 floats per tree: x, y, z, type(0 palm, 1 broadleaf, 2 bush), scale */
  trees: Float32Array;
  features: Feature[];
  planet?: number;
};

export const BOX = 7;
export const RAMP = 8;
export const LOOTN = 5;
export const TREEN = 5;

export async function loadWorld(base = asset(""), onProgress?: (p: number) => void): Promise<World> {
  onProgress?.(0.05);
  const [jsonRes, raw] = await Promise.all([fetch(base + "world.json"), packed ? loadPackedHeights(base + "heightmap.png") : fetch(base + "heightmap.bin").then((r) => (r.ok ? r.arrayBuffer().then((a) => new Uint16Array(a)) : null))]);
  if (!jsonRes.ok || !raw) throw new Error("Map files are missing. Run tools/royale/worldgen.py.");
  const json = await jsonRes.json();
  onProgress?.(0.5);
  const heights = new Float32Array(raw.length);
  const span = json.hmax - json.hmin;
  for (let i = 0; i < raw.length; i++) heights[i] = json.hmin + (raw[i] / 65535) * span;
  onProgress?.(0.8);
  return {
    size: json.size, res: json.res, hmin: json.hmin, hmax: json.hmax, lava: json.lava, heights,
    palette: json.palette, pois: json.pois, roads: json.roads,
    boxes: Float32Array.from(json.boxes), ramps: Float32Array.from(json.ramps),
    buildings: json.buildings, doors: json.doors, bunker: json.bunker, bosses: json.bosses,
    vehicles: json.vehicles, loot: Float32Array.from(json.loot), trees: Float32Array.from(json.trees),
    features: json.features,
  };
}

/** bilinear terrain height (matches the rendered terrain mesh) */
export function terrainHeight(w: World, x: number, z: number): number {
  const cell = w.size / (w.res - 1);
  const fx = (x + w.size / 2) / cell;
  const fz = (z + w.size / 2) / cell;
  const ix = Math.max(0, Math.min(w.res - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(w.res - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix));
  const tz = Math.max(0, Math.min(1, fz - iz));
  const r = w.res;
  const h = w.heights;
  // triangulated like the mesh (diagonal from (0,0) to (1,1))
  const a = h[iz * r + ix], b = h[iz * r + ix + 1], c = h[(iz + 1) * r + ix], d = h[(iz + 1) * r + ix + 1];
  if (tx > tz) return a + (b - a) * tx + (d - b) * tz;
  return a + (d - c) * tx + (c - a) * tz;
}

export function inBounds(w: World, x: number, z: number, margin = 0) {
  const s = w.size / 2 - margin;
  return x > -s && x < s && z > -s && z < s;
}

/** heights packed into an 8-bit PNG: red = high byte, green = low byte */
async function loadPackedHeights(url: string): Promise<Uint16Array | null> {
  const r = await fetch(url);
  if (!r.ok) return null;
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const cv = document.createElement("canvas");
  cv.width = bmp.width;
  cv.height = bmp.height;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
  const out = new Uint16Array(bmp.width * bmp.height);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] << 8) | d[i * 4 + 1];
  return out;
}
