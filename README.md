<p align="center">
  <img src="dod.png" width="1600">
</p>

<p align="center">
  <strong>Doodle — the internet is your notebook.</strong><br>
  Read. Think. Scribble. Remember.
</p>
[Install Doodle for Firefox (free beta)](https://addons.mozilla.org/en-US/firefox/addon/doodle-highlighter-annotation/)

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)

Doodle is a Manifest V3 extension that stores webpage annotations locally.
Open the floating toolbar from the extension popup, from **Doodle → Toggle
annotation toolbar** in the right-click menu, or with **Alt+Shift+D**. The
shortcut can be changed in your browser’s extension shortcut settings.

Choose Highlight, Underline, or Mark and select text, or choose Pen to draw.
Use the toolbar to change color, erase individual annotations, or undo and redo.
**Select**, **Esc**, and closing the toolbar restore normal browsing. If a Mark
editor is open, **Esc** closes it first. Drag the dedicated handle to reposition
the toolbar. The right-click annotation actions are still available.

Underlines use Rough.js and add 0.2 to the configured opacity, capped at 0.5.
The toolbar’s show/hide control changes Doodle View without deleting annotations.

## Doodles on a webpage

- Your first highlight creates an **Untitled** Doodle. Use **+** in the popup to
  start a separate, empty Doodle, or click an existing one to switch layers.
- Use **Rename** and **Delete** to manage each Doodle. Deleting a Doodle that
  contains annotations requires confirmation. If you delete the active Doodle,
  the next one in the list becomes active, or the previous one when there is no next one.
- To attach a note, select text and choose **Doodle → Mark**. The matching
  bookmark opens a plain-text note editor. Type to save automatically, then click
  outside or press **Esc** to close it. Click the bookmark to reopen it.
- Marks reuse existing highlight color on covered text. In **Select** mode,
  select the full highlighted or underlined passage and click **Unhighlight**
  on the toolbar (or choose **Doodle → Unhighlight** in the right-click menu).
  Any attached Mark notes are kept.
- Marks retain their original color and appearance. If the original text and
  its surroundings can no longer be found, the Mark remains stored in its Doodle.
- Doodles and the active layer are stored locally by URL, shared by tabs showing
  that URL, and restored on reload. Updates from multiple tabs are applied in
  the order the background receives them. Existing highlights upgrade into an
  **Untitled** Doodle automatically.

## Freehand pen

Right-click the page and choose **Doodle → Pen**. Use the floating toolbar to pick
a color and thickness or switch to the eraser. An eraser drag is one
undoable action, even if it touches several annotations. Press **Esc**, click **×**,
or choose **Pen** again to exit. Mouse and stylus draw; touch gestures and the
scroll wheel still scroll the page.

A completed stroke creates an **Untitled** Doodle if needed. Strokes and up to 20
undoable annotation actions are saved locally per Doodle. **Doodle View** hides drawings
when you're not editing them. The `pen` section of `config/highlight-colors.json`
sets defaults for new strokes independently of the highlight appearance.

New drawings follow a nearby content element, including when drawn in a margin.
Nearby strokes drawn in quick succession share an anchor so handwritten words
and diagrams move together. When a sidebar or window resize moves the anchor,
Doodle moves the ink without stretching it. Ink does not follow individual words
that reflow within the same element. If an anchor no longer matches, the drawing
is kept but hidden until the content can be found again. Older drawings and
strokes drawn without a suitable anchor still use document coordinates.
The pen is available on pages where Doodle can inject its content script.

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

- `src/background/index.ts`: owns workspace writes and the right-click menu.
- `src/content/index.ts`: reads selections in webpages, sends highlight requests,
  and renders the active workspace in response to storage changes.
- `src/content/highlighter.ts`: finds saved text and selects the plain or rough renderer.
- `src/content/rough-highlights.ts`: draws Rough.js SVG strokes over the saved text.
- `src/content/toolbar.ts`: mounts the floating controls and handles dragging.
- `src/content/pen.ts`: handles the pen overlay and pointer gestures.
- `src/shared/types.ts`: the TypeScript shape of annotations and page state.
- `src/shared/storage.ts`: URL normalization, workspace requests, and serialized
  per-page operations, including migration from the original annotation lists.
- `src/shared/settings.ts`: defines the shared highlight color and Doodle View settings.
- `src/popup/main.ts`: manages page workspaces and popup settings.
- `src/popup/index.html`: the popup markup and small inline stylesheet.
- `manifests/manifest.chrome.json`: Chrome MV3 manifest using a service worker.
- `manifests/manifest.firefox.json`: Firefox manifest using background scripts.
- `scripts/build.mjs`: bundles the content and background scripts, copies the selected manifest,
  and prepares `popup.html`.
- `vite.config.ts`: bundles the popup.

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

## Workspace checks

Run `npm test` (Node.js 22.18+) for workspace storage and migration checks.
For a browser check, highlight a word on a fresh page, add a second Doodle with
**+**, and highlight different text there. Switch layers and confirm that only
the active Doodle’s highlights appear. Open the same URL in another tab to check
synchronization, then refresh a tab and confirm that the active Doodle is restored.

## How The Right-Click Feature Works

`src/background/index.ts` creates a parent menu named `Doodle`. Its `Pen` entry
is available without a selection, while `Highlight`, `Underline`, and `Mark` require
selected text. The background script forwards the chosen command to the page's
content script.

`src/content/index.ts` exits for an empty selection. For valid selected text, it sends the
selector to the background, which saves it to the active Doodle. Storage changes
trigger rendering of the active layer in every open tab for that page.

## Persistence Limitation

Highlights are located using the selected text, its offset, and its occurrence in the page.
Dynamic websites can change their text or DOM structure, so an annotation may
not be found after a major page update. A production version should use a more
robust TextQuote/TextPosition locator with mutation-aware re-anchoring.

## License

Doodle's source code is licensed under the [GNU Affero General Public License
v3.0 only](LICENSE) (`AGPL-3.0-only`). Third-party components retain their own
licenses; see [Third-party notices](THIRD_PARTY_NOTICES.md). See the
[branding guidelines](TRADEMARK.md) for use of Doodle's name and logo, and
[Contributing](CONTRIBUTING.md) for how to submit changes.
