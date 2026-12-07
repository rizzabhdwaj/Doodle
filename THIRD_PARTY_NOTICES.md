# Third-party notices

## Bundled components

| Component | License | Attribution |
| --- | --- | --- |
| [Rough.js](https://github.com/rough-stuff/rough) | MIT | Copyright (c) 2019 Preet Shihn |
| `hachure-fill` | MIT | Copyright (c) 2023 Preet Shihn |
| `path-data-parser`, `points-on-curve` | MIT | Copyright (c) 2020 Preet Shihn |
| `points-on-path` | MIT | Copyright (c) 2020 Preet |
| [Patrick Hand](https://fontsource.org/fonts/patrick-hand), from `@fontsource/patrick-hand` | SIL Open Font License 1.1 | Copyright (c) 2010–2012 Patrick Wagesreiter |
| [Vite](https://github.com/vitejs/vite) (generated module-preload helper) | MIT | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors |

Both browser builds copy the full upstream notices into `dist/licenses/`. Keep
that directory and `dist/LICENSE` when packaging the extension. Patrick Hand is
bundled under its own font license; it is not relicensed under AGPL v3.

## Build and development dependencies

The lockfile records the npm dependency versions and license identifiers. The
build and development tools declare MIT, Apache-2.0 (TypeScript), ISC
(`picocolors`), or BSD-3-Clause (`source-map-js`) in the lockfile. These packages
retain their upstream notices in their distributions. Vite's packaged notice
also records the licenses of dependencies it vendors.

## Artwork and icons

- `dod.png` (README and popup logo) and `icon.png` (extension icon) are checked
  into this repository, but their creator, source, and redistribution terms are
  not documented. Confirm permission and add any required attribution or
  replace the images before publishing.
- Other UI icons are SVG paths defined in the source and rendered with Rough.js.
  No separate icon library or artwork license was identified for those paths.
- The popup displays the current tab's favicon at runtime. Site favicons are not
  distributed with Doodle.
