import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ASSET_SRC = "/assets/(.*)";
const HIT_CACHE = "public, max-age=31536000, immutable";
const MISS_CACHE = "no-store";

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Hashed files under /assets keep a year-long cache. A path that is not one of
 * those files must not: Vercel was stamping the same immutable header on the
 * HTML 404, so a publish race cached the error page as the script.
 */
export function fixAssetRoutes(config, assetNames) {
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const kept = routes.filter((route) => {
    if (route?.src !== ASSET_SRC) return true;
    const cache = route.headers?.["cache-control"] ?? "";
    return !String(cache).includes("immutable");
  });
  const filesystemAt = kept.findIndex((route) => route?.handle === "filesystem");
  const insertAt = filesystemAt === -1 ? kept.length : filesystemAt;
  const hits = [...assetNames].sort().map((name) => ({
    src: `/assets/${escapeRegExp(name)}`,
    headers: { "cache-control": HIT_CACHE },
    continue: true,
  }));
  const miss = {
    src: ASSET_SRC,
    status: 404,
    headers: {
      "cache-control": MISS_CACHE,
      "content-type": "text/plain; charset=utf-8",
    },
  };
  const next = [...kept];
  next.splice(insertAt, 0, ...hits);
  const filesystemNow = next.findIndex((route) => route?.handle === "filesystem");
  next.splice(filesystemNow === -1 ? next.length : filesystemNow + 1, 0, miss);
  return { ...config, routes: next };
}

function main() {
  const root = process.cwd();
  const configPath = join(root, ".vercel/output/config.json");
  const assetsDir = join(root, ".vercel/output/static/assets");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const names = readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
  const fixed = fixAssetRoutes(config, names);
  writeFileSync(configPath, JSON.stringify(fixed, null, 2) + "\n");
  console.log(`[asset-cache] long-cache ${names.length} files, misses are no-store`);
}

if (process.argv[1] && process.argv[1].endsWith("fix-asset-cache.mjs")) main();
