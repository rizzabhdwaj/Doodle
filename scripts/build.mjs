import { cp, mkdir } from "node:fs/promises";
import { build } from "vite";

const target = process.argv[2] ?? "chrome";
if (!['chrome', 'firefox'].includes(target)) {
  throw new Error(`Unknown build target: ${target}`);
}

const manifestPath = `manifests/manifest.${target}.json`;

// Manifest scripts are classic scripts. Bundle each independently from the popup.
for (const entry of ["content", "background"]) {
  await build({
    configFile: false,
    build: {
      outDir: "dist",
      emptyOutDir: false,
      lib: {
        entry: `src/${entry}/index.ts`,
        name: `doodle_${entry}`,
        formats: ["iife"],
        fileName: () => `${entry}.js`
      }
    }
  });
}

await mkdir("dist", { recursive: true });
await cp(manifestPath, "dist/manifest.json");
await cp("icon.png", "dist/icon.png");
await cp("config/highlight-colors.json", "dist/highlight-colors.json");
await cp("node_modules/@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2", "dist/patrick-hand.woff2");

// Keep upstream notices alongside the bundled JavaScript and fonts.
await cp("LICENSE", "dist/LICENSE");
await mkdir("dist/licenses", { recursive: true });
for (const name of ["roughjs", "hachure-fill", "path-data-parser", "points-on-curve", "points-on-path"]) {
  await cp(`node_modules/${name}/LICENSE`, `dist/licenses/${name}.txt`);
}
await cp("node_modules/@fontsource/patrick-hand/LICENSE", "dist/licenses/patrick-hand.txt");
await cp("node_modules/vite/LICENSE.md", "dist/licenses/vite.md");

// Use Vite's asset URLs for the packaged logo, fonts, styles and script.
await cp("dist/src/popup/index.html", "dist/popup.html");
