import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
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
await cp("config/highlight-colors.json", "dist/highlight-colors.json");

let html = await readFile("src/popup/index.html", "utf8");
html = html.replace(
  'src="./main.ts"',
  'src="./assets/popup.js"'
);
await writeFile("dist/popup.html", html);
