# Changelog

All notable changes to {{PROJECT_NAME}} will be documented here.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning: [SemVer](https://semver.org/spec/v2.0.0.html).

Categories: **Added**, **Changed**, **Deprecated**, **Removed**, **Fixed**, **Security**.

## [Unreleased]

### Added
- **Automated Test Suite & CI**: added `tests/helpers/lint-check.mjs` (syntax + ES module link check), `tests/unit/*.test.js` (zero-dependency `node --test` suite for state/selection/undo, MaxRects & True-Shape pocket nesting, and 300 DPI `pHYs` PNG export), `tests/e2e/*.spec.js` (reusable Playwright regression specs covering core workflows, sidebar live-resize seams, Retina sharpness, 300 DPI RGBA export, Quick Art Editor, Layers/Groups/Merge, and mobile layout invariants), and `.github/workflows/ci.yml`. App itself stays 100% zero-dependency.
- **Inline SVG Favicon**: eliminated browser `/favicon.ico` 404 console errors.
- **Layers, Multi-Select, Groups & Merge to 1 Design**: added a `Layers` sidebar tab (plus 4-button mobile bottom nav), top-to-bottom Z-order controls (`▲`/`▼`), `Shift+Click` / `Shift+Drag` marquee multi-select, `↔ Center H` alignment, `Group` / `Ungroup` (`Ctrl/Cmd+G` / `Shift+G`) with rigid multi-drag, proportional corner scaling, independent group duplication/copy-paste, and suppressed internal overlap warnings. Added lossless **`✨ Merge to 1 Design`** (`Combined-N.png`) that flattens selected layers into one transparent reusable design and drops component quantities so `Copy Qty` and `Auto-Pack` multiply the combined artwork cleanly.
- **Built-in Quick Art Editor**: lossless RGBA modal accessible from each design card (`✏ Edit`), thumbnail double-click, or the main inspector bar (`✏ Edit Art`). Includes rectangle Select (`Clear`, `Crop to Selection`, `Extract as New Design`, `All`, `Deselect`), Crop (8-handle box with rule-of-thirds overlay and `Save Crop as New`), Eraser Brush (adjustable size & softness), Magic Color Eraser (tolerance + contiguous toggle), cross-design Copy/Cut/Paste into a movable/resizable/rotatable floating layer with `↔ Center H`, `↓ Place Below`, `↑ Place Above`, and automatic canvas expansion, Rotate 90° CW/CCW, Flip H/V, Auto-Trim, +15% Padding, Reset Original, 25-step Undo/Redo, pinch/wheel zoom, keyboard shortcuts, and `Save Changes` / `+ Save as New`.
- **Main-Sheet Copy/Paste**: `Ctrl/Cmd+C` copies the selected placed item (and its image to the shared app clipboard); `Ctrl/Cmd+V` pastes internal clipboard items when no OS image file is present.
- **True-Shape Alpha-Mask Nesting**: bitset occupancy-grid nesting (`0°/90°/180°/270°` + optional `45°` diagonal) that tucks small graphics inside concave transparent pockets while preserving exact cut-gap clearance, alongside Straight-Cut Box mode.
- **Transparency & Extraction Tools**: automatic transparent margin trimming (toggleable per design), multi-graphic transparent PNG splitting (`Split`), solid background removal for opaque uploads (`Remove BG`), single-design transparent PNG download, and guaranteed lossless 300 DPI RGBA PNG export.
- **Maximize Space Workflows**: `Smart Tuck Fillers`, `Fill with Selected`, `Repeat Whole Set to Fill Roll`, `Trim Sheet Height to Content`, `+ Small Size` variant cloning, quick DTF size chips, `+ Add to Sheet`, drop-anywhere upload, and clipboard paste (`Ctrl/Cmd+V`).
- **Upgraded Canvas Editor**: alpha-aware click selection, on-canvas corner resize & rotation handles, magnetic edge/cut-gap snapping with live alignment guides, real-time alpha overlap warnings, item pinning (`Pin`), 40-step Undo/Redo, pinch-to-zoom, and preview backdrop switcher (`Mid Checker` default so white and black artwork are both legible).

### Changed
- **Modular ES Architecture**: split single-file `index.html` (~7,776 lines) into `index.html` (~487 lines), `styles.css`, and 8 zero-build native ES modules under `js/` (`state.js`, `image-ops.js`, `export-png.js`, `packer.js`, `canvas-stage.js`, `art-editor.js`, `layers.js`, `app.js`) with an acyclic `uiHooks` architecture and `file://` notice banner. Still zero dependencies and zero build step for GitHub Pages.
- Upgraded tiled PNG export fallback to stream strips directly into `CompressionStream('deflate')` instead of allocating a full-sheet uncompressed buffer in memory.
- Updated `inject300DpiMetadata` to strip any pre-existing `pHYs` chunk before inserting 300 DPI (`11811 px/m`) metadata.

### Fixed
- Capped canvas corner resize hitboxes relative to item size in `js/canvas-stage.js` so clicking near the center of small items on zoomed-out rolls drags them cleanly instead of accidentally triggering resize.
- Enforced `>=44px` tap-target height on `.ed-toolbar .seg-btn` tool buttons on mobile viewports (`styles.css`).
- Fit Quick Art Editor viewport synchronously on open (`js/art-editor.js`) to eliminate the 1-frame zoom jump.
- Changing a design's `Width`, `Height`, quick size chips, or `Native` button in the sidebar now immediately resizes all placed copies of that design on the workspace (with Undo support and live collision/stats updates) without needing to click `Auto-Pack` first.
- Upgraded the main gang sheet preview (`#previewCanvas`) to viewport-native high-DPI (Retina) rendering with a cached screen-space checkerboard pattern and off-screen item culling, eliminating blurriness when zooming in on cropped/detailed artwork on large rolls.
- Fixed multi-file upload callback hanging when one file failed to load.
- Fixed `Placed / Requested` counter not updating on quantity +/- clicks and staying stuck at historical maxima.
- Fixed `Clear` sheet action having no undo recovery.

## [0.1.0] — {{CURRENT_DATE}}

Initial scaffold. No runtime code — establishes the docs and structure
Claude Code needs to work effectively in this repo.

### Added
- `CLAUDE.md` — entry point for Claude Code.
- `.ai/context.md`, `.ai/conventions.md`, `.ai/decisions.md`,
  `.ai/prompts.md`, `.ai/metrics.md`.
- `README.md`, `docs/workflow.md`, `docs/architecture.md`.
- `.gitignore`, `CHANGELOG.md`.

[Unreleased]: https://github.com/<org>/{{PROJECT_NAME}}/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/<org>/{{PROJECT_NAME}}/releases/tag/v0.1.0
