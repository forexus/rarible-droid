// Test-only module hooks for scripts/security-review.test.mjs.
// Lets plain `node --test` load src/lib/*.ts files whose imports omit the ".ts" extension
// (Vite resolves those in the app; Node does not). No behaviour of the app changes.
import { register } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (!globalThis.__securityReviewHooks) {
  globalThis.__securityReviewHooks = true;
  register(import.meta.url, import.meta.url);
}

export async function resolve(specifier, context, next) {
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.includes("/src/")) {
    for (const ext of [".ts", ".tsx"]) {
      const url = new URL(specifier + ext, context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
  }
  return next(specifier, context);
}
