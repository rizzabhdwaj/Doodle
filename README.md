# Doodle

Doodle is a Manifest V3 browser extension for persistent webpage annotations.

The architecture intentionally separates:

- **content rendering** — DOM manipulation
- **annotation model** — persistent page data
- **storage** — page-scoped state
- **background** — extension lifecycle
- **popup** — extension/page controls

## MVP

Current implementation supports:

- text highlighting
- persistent highlights per URL
- turning Doodle on/off for the current page
- local-only storage via `chrome.storage.local`
- TypeScript
- Manifest V3
- a structure that can grow into underline, freehand drawing, notes, colors, erasing, etc.

## Run

```bash
npm install
npm run build
```

Then open Chrome/Chromium:

1. Go to `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `dist` directory

## Usage

- Double-click a word to create a highlight.
- Select text and use the extension UI in future versions to create other annotation types.
- Open the Doodle popup and toggle it off/on.

## Important MVP limitation

The current persistence locator uses:

- exact selected text
- text occurrence
- prefix/suffix context

This is deliberately simple. Dynamic websites can change their DOM/text after an annotation is created, so a production version should move to a more robust annotation anchoring system, preferably a TextQuote/TextPosition hybrid with mutation-aware re-anchoring.

## Suggested next architecture

Add annotation types without changing storage:

```ts
type AnnotationKind =
  | "highlight"
  | "underline"
  | "freehand"
  | "note";
```

Then use a renderer registry:

```ts
const renderers = {
  highlight: highlightRenderer,
  underline: underlineRenderer,
  freehand: freehandRenderer,
  note: noteRenderer
};
```

The important design rule is:

**stored annotations are the source of truth; the webpage DOM is only a rendering of that state.**

That makes undo/redo, disabling Doodle, changing styles, syncing, and adding new tools much easier later.
