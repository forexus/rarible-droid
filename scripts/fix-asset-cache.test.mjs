import assert from "node:assert/strict";
import test from "node:test";
import { fixAssetRoutes } from "./fix-asset-cache.mjs";

test("hashed assets stay cached and a missing asset is a short 404", () => {
  const fixed = fixAssetRoutes(
    {
      version: 3,
      routes: [
        {
          src: "/assets/(.*)",
          headers: { "cache-control": "public, max-age=31536000, immutable" },
        },
        { handle: "filesystem" },
        { src: "/(.*)", dest: "/__server" },
      ],
    },
    ["routes-B6TcB-RN.js", "styles-DOsBd3yt.css"],
  );
  const routes = fixed.routes;
  assert.equal(routes[0].src, "/assets/routes-B6TcB-RN\\.js");
  assert.match(routes[0].headers["cache-control"], /immutable/);
  assert.equal(routes[0].continue, true);
  assert.equal(routes[1].src, "/assets/styles-DOsBd3yt\\.css");
  assert.equal(routes[2].handle, "filesystem");
  const miss = routes[3];
  assert.equal(miss.src, "/assets/(.*)");
  assert.equal(miss.status, 404);
  assert.equal(miss.headers["cache-control"], "no-store");
  assert.equal(routes.at(-1).dest, "/__server");
  assert.equal(routes.filter((route) => String(route.headers?.["cache-control"] ?? "").includes("immutable") && route.src === "/assets/(.*)").length, 0);
});
