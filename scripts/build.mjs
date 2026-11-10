import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

const target = process.argv[2] ?? "chrome";
if (!['chrome', 'firefox'].includes(target)) {
  throw new Error(`Unknown build target: ${target}`);
}

const manifestPath = `manifests/manifest.${target}.json`;

await mkdir("dist", { recursive: true });
await cp(manifestPath, "dist/manifest.json");

let html = await readFile("src/popup/index.html", "utf8");
html = html.replace(
  'src="./main.ts"',
  'src="./assets/popup.js"'
);
await writeFile("dist/popup.html", html);
