import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  root: __dirname,
  base: "./",
  publicDir: false,
  build: {
    outDir: process.env.OUT_DIR,
    emptyOutDir: false,
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      input: resolve(__dirname, "main.ts"),
      output: { entryFileNames: "assets/main.js", chunkFileNames: "assets/[name]-[hash].js", assetFileNames: "assets/[name][extname]" },
    },
  },
});
