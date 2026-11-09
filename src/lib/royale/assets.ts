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
