# Doodle

Doodle is a small Manifest V3 extension that stores webpage text highlights
locally. The main workflow is:

1. Select text on a webpage.
2. Right-click the selection.
3. Choose **Doodle > Highlight**.

The menu is only shown for a text selection. You can also double-click a word
to highlight it. Click the Doodle toolbar icon to choose the color for new
highlights or toggle **Doodle View**. Turning the view off hides saved highlights
on all pages without deleting them. Both settings are remembered.
Use **Clear highlights on this page** in the popup to remove all saved highlights
for the current page.

## Customize the highlight colors

Edit the `colors` list in [`config/highlight-colors.json`](config/highlight-colors.json)
to add, rename, reorder, or remove dropdown options. Each entry has a `label` and a six-digit hex
`value`, for example `{ "label": "Butter", "value": "#F4D35E" }`. Keep at least
one entry: the first color is the default when no saved choice is available.
Set `opacity` from `0` (invisible) to `1` (solid). This applies to both saved and
new highlights. Set `rough.enabled` to `false` to switch back to plain highlights.
When enabled, [Rough.js](https://roughjs.com/) draws the marker strokes. Adjust
`roughness` for more or less wobble, `bowing` for curved edges, `strokeWidth` for
the outline, and `paddingX`/`paddingY` for how far the stroke extends past the
text. Use `fillStyle: "solid"` for a marker look or `"hachure"` for sketch lines;
`hachureGap` and `hachureAngle` control their spacing and direction.
Set `rough.outlineTone` from `-1` to `1` to tint the outline relative to the fill:
negative values darken it, `0` matches the fill, and positive values lighten it.
Rebuild the extension, reload it in the browser, and refresh any open test pages.

## Project Map

- `src/background/index.ts`: runs in the extension background and creates the
  right-click menu. It sends a highlight command to the active tab.
- `src/content/index.ts`: runs inside webpages. It reads the selection, creates
  annotations, saves them, and renders saved annotations.
- `src/content/highlighter.ts`: finds saved text and selects the plain or rough renderer.
- `src/content/rough-highlights.ts`: draws Rough.js SVG strokes over the saved text.
- `src/shared/types.ts`: the TypeScript shape of annotations and page state.
- `src/shared/storage.ts`: converts a URL into a storage key and reads/writes
  page state with `chrome.storage.local`.
- `src/shared/settings.ts`: defines the shared highlight color and Doodle View settings.
- `src/popup/main.ts`: reads and saves the popup settings.
- `src/popup/index.html`: the popup markup and small inline stylesheet.
- `manifests/manifest.chrome.json`: Chrome MV3 manifest using a service worker.
- `manifests/manifest.firefox.json`: Firefox manifest using background scripts.
- `scripts/build.mjs`: bundles the content script, copies the selected manifest,
  and prepares `popup.html`.
- `vite.config.ts`: bundles the popup and background entry points.

## Build

Install dependencies and build for Chrome:

```bash
npm install
npm run build
```

Build for Firefox instead:

```bash
npm run build:firefox
```

Both commands write the extension to `dist/`. If npm itself is broken but
`node_modules` already exists, the equivalent direct commands are:

```bash
node node_modules/.bin/tsc --noEmit
node node_modules/.bin/vite build
node scripts/build.mjs chrome
```

Use `firefox` instead of `chrome` in the last command for a Firefox build.

## Load In A Browser

Chrome/Chromium:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project's `dist` directory.

Firefox (140 or later):

1. Run `npm run build:firefox`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on**.
4. Select `dist/manifest.json`.

After changing extension code, rebuild and use the browser's **Reload** button.

## How The Right-Click Feature Works

`src/background/index.ts` creates a parent menu named `Doodle` and a child
menu named `Highlight`. Both use the `selection` context, so they do not appear
when no text is selected. When `Highlight` is clicked, the background script
sends `DOODLE_HIGHLIGHT_SELECTION` to the page's content script.

`src/content/index.ts` receives that message and calls `createHighlight()`. That
function exits for an empty selection, builds an annotation for valid selected
text, saves it, and rerenders the page from saved state.

## Persistence Limitation

Highlights are located using the selected text, its offset, and its occurrence in the page.
Dynamic websites can change their text or DOM structure, so an annotation may
not be found after a major page update. A production version should use a more
robust TextQuote/TextPosition locator with mutation-aware re-anchoring.
