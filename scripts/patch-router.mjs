import { readFileSync, writeFileSync, existsSync } from "node:fs";

const files = [
  "node_modules/@tanstack/react-router/dist/esm/Match.js",
  "node_modules/@tanstack/react-router/dist/cjs/Match.cjs",
  "node_modules/@tanstack/react-router/dist/esm/renderRouteNotFound.js",
  "node_modules/@tanstack/react-router/dist/cjs/renderRouteNotFound.cjs",
  "node_modules/@tanstack/react-router/dist/esm/lazyRouteComponent.js",
  "node_modules/@tanstack/react-router/dist/cjs/lazyRouteComponent.cjs",
  "node_modules/@tanstack/router-core/dist/esm/load-client.js",
  "node_modules/@tanstack/router-core/dist/cjs/load-client.cjs",
  "node_modules/@tanstack/router-core/dist/esm/router.js",
  "node_modules/@tanstack/router-core/dist/cjs/router.cjs",
  "node_modules/@tanstack/start-server-core/dist/esm/createStartHandler.js",
];

const replacements = [
  ["notFoundRoute?.options.component", "notFoundRoute?.options?.component"],
  ["notFoundRoute?.options?.component", "notFoundRoute?.options?.component"],
  ["route.options.component", "route?.options?.component"],
  ["route.options.errorComponent", "route?.options?.errorComponent"],
  ["route.options.notFoundComponent", "route?.options?.notFoundComponent"],
  ["route.options.pendingComponent", "route?.options?.pendingComponent"],
  ["route.options.onCatch", "route?.options?.onCatch"],
  ["route.options.wrapInSuspense", "route?.options?.wrapInSuspense"],
  ["route.options.remountDeps", "route?.options?.remountDeps"],
  ["route.options.shellComponent", "route?.options?.shellComponent"],
  ["route?.options.pendingComponent", "route?.options?.pendingComponent"],
  ["route?.options.errorComponent", "route?.options?.errorComponent"],
  ["route?.options.notFoundComponent", "route?.options?.notFoundComponent"],
  ["route?.options.component", "route?.options?.component"],
  ["foundRoute.options.component", "foundRoute?.options?.component"],
  ["foundRoute?.options.server", "foundRoute?.options?.server"],
  ["!route.isRoot", "!route?.isRoot"],
  ["route.isRoot ?", "route?.isRoot ?"],
  ["return route.options[type]?.preload?.();", "return route?.options?.[type]?.preload?.();"],
  [
    'comp = res[exportName ?? "default"];',
    'comp = res == null ? void 0 : res[exportName ?? "default"];\n\t\t\t\tif (!comp) throw new Error("Route module has no component");',
  ],
  [
    'if (!comp) throw new Error("Failed to fetch dynamically imported module");',
    'if (!comp) throw new Error("Route module has no component");',
  ],
  [
    "return route.options.loader || route.options.beforeLoad || route.lazyFn || route.options.component?.preload || route.options.pendingComponent?.preload;",
    "return route?.options?.loader || route?.options?.beforeLoad || route?.lazyFn || route?.options?.component?.preload || route?.options?.pendingComponent?.preload;",
  ],
  [
    "return route.options.loader || route.options.beforeLoad || route.lazyFn || route?.options?.component?.preload || route?.options?.pendingComponent?.preload;",
    "return route?.options?.loader || route?.options?.beforeLoad || route?.lazyFn || route?.options?.component?.preload || route?.options?.pendingComponent?.preload;",
  ],
];

for (const file of files) {
  if (!existsSync(file)) continue;
  let text = readFileSync(file, "utf8");
  const before = text;
  for (const [from, to] of replacements) {
    if (from === to) continue;
    text = text.split(from).join(to);
  }
  if (text !== before) writeFileSync(file, text);
}
