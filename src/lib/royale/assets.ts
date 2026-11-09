import { TextureLoader } from "three";
// Where the game's data files live. The app serves them from /royale/; a standalone build
// (tools/royale/standalone) points this at a relative folder.
let base = "/royale/";
/** packed = web-only file types (heightmap as PNG, models as embedded glTF JSON) */
export let packed = false;
export function setAssetBase(b: string, opts: { packed?: boolean } = {}) {
  base = b.endsWith("/") ? b : b + "/";
  packed = !!opts.packed;
}
let version = "";
/** planet.json carries a build stamp: every other planet file is fetched with it, so a browser never mixes
 * a new layout with stale cached models */
export function setAssetVersion(v: string | number | undefined) {
  version = v ? String(v) : "";
}
export function asset(path: string) {
  if (version && path.startsWith("planet/") && /\.[a-z0-9]+$/i.test(path) && path !== "planet/planet.json") return base + path + "?v=" + version;
  return base + path;
}

/**
 * Load a model. In packed builds models are glTF JSON with the binary embedded as a base64 data: URI;
 * some hosts (published artifacts) forbid fetching data: URIs, so the binary is decoded here and the
 * model handed to the loader as an in-memory GLB.
 */
export async function loadModel<T>(loader: { loadAsync(url: string): Promise<T>; parseAsync(data: ArrayBuffer, path: string): Promise<T>; register?: (cb: (parser: any) => any) => unknown }, url: string): Promise<T> {
  if (!packed) return loader.loadAsync(url);
  const l = loader as unknown as { __rrTex?: boolean; register(cb: (parser: { textureLoader: unknown; options: { manager: unknown } }) => { name: string }): unknown };
  if (!l.__rrTex) {
    // embedded images: decode through <img> (blob: images are allowed where fetching blob: is not)
    l.__rrTex = true;
    l.register((parser) => {
      parser.textureLoader = new TextureLoader(parser.options.manager as never);
      return { name: "rr_img_textures" };
    });
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const json = await res.json();
  let bin: Uint8Array | null = null;
  const buf = json.buffers?.[0];
  if (buf?.uri?.startsWith("data:")) {
    const b64 = buf.uri.slice(buf.uri.indexOf(",") + 1);
    const raw = atob(b64);
    bin = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
    delete buf.uri;
    buf.byteLength = bin.length;
  }
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jlen = (enc.length + 3) & ~3;
  const blen = bin ? (bin.length + 3) & ~3 : 0;
  const total = 12 + 8 + jlen + (bin ? 8 + blen : 0);
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jlen, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  u8.set(enc, 20);
  for (let i = 20 + enc.length; i < 20 + jlen; i++) u8[i] = 0x20;
  if (bin) {
    const o = 20 + jlen;
    dv.setUint32(o, blen, true);
    dv.setUint32(o + 4, 0x004e4942, true); // BIN
    u8.set(bin, o + 8);
  }
  return loader.parseAsync(out, url.slice(0, url.lastIndexOf("/") + 1));
}
