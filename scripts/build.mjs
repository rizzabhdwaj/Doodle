import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "vite";

const target = process.argv[2] ?? "chrome";
if (!['chrome', 'firefox'].includes(target)) {
  throw new Error(`Unknown build target: ${target}`);
}

const manifestPath = `manifests/manifest.${target}.json`;

// Manifest content scripts are classic scripts. Bundle this entry separately
// so sharing code with the popup never gives it an ES module import.
await build({
  configFile: false,
  build: {
    outDir: "dist",
    emptyOutDir: false,
    lib: {
      entry: "src/content/index.ts",
      name: "DoodleContent",
      formats: ["iife"],
      fileName: () => "content.js"
    }
  }
});

await mkdir("dist", { recursive: true });
await cp(manifestPath, "dist/manifest.json");
await cp("config/highlight-colors.json", "dist/highlight-colors.json");

let html = await readFile("src/popup/index.html", "utf8");
html = html.replace(
  'src="./main.ts"',
  'src="./assets/popup.js"'
);
await writeFile("dist/popup.html", html);
