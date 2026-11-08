// Where the game's data files live. The app serves them from /royale/; a standalone build
// (tools/royale/standalone) points this at a relative folder.
let base = "/royale/";
/** packed = web-only file types (heightmap as PNG, models as embedded glTF JSON) */
export let packed = false;
export function setAssetBase(b: string, opts: { packed?: boolean } = {}) {
  base = b.endsWith("/") ? b : b + "/";
  packed = !!opts.packed;
}
export function asset(path: string) {
  return base + path;
}
