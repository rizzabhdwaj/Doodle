import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await cp("manifest.json", "dist/manifest.json");

let html = await readFile("src/popup/index.html", "utf8");
html = html.replace(
  'src="./main.ts"',
  'src="./assets/popup.js"'
);
await writeFile("dist/popup.html", html);
