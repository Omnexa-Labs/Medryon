import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
const modules = fileURLToPath(
  new URL("../../../../frontend/facilityos_web/node_modules/", import.meta.url),
);
const { build } = await import(modules + "vite/dist/node/index.js");
await build({
  configFile: false,
  root,
  base: "./",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: {
    alias: [
      { find: /^react$/, replacement: modules + "react/index.js" },
      {
        find: /^react-dom\/client$/,
        replacement: modules + "react-dom/client.js",
      },
      {
        find: /^react\/jsx-runtime$/,
        replacement: modules + "react/jsx-runtime.js",
      },
    ],
  },
  build: {
    outDir: "bundle",
    emptyOutDir: true,
    lib: {
      entry: root + "src/main.jsx",
      name: "MedryonDesign",
      formats: ["iife"],
      fileName: () => "prototype.js",
      cssFileName: "prototype",
    },
    assetsInlineLimit: 1000000,
    sourcemap: false,
  },
});
const css = readFileSync(root + "bundle/prototype.css", "utf8");
const js = readFileSync(root + "bundle/prototype.js", "utf8").replace(
  /<\/script/gi,
  "<\\/script",
);
writeFileSync(
  root + "index.html",
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Medryon · Whole-hospital design prototype</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`,
);
rmSync(root + "bundle", { recursive: true, force: true });
console.log(
  "Built self-contained design prototype. No production application files changed.",
);
