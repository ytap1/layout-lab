# Changelog

All notable changes to {{PROJECT_NAME}} will be documented here.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning: [SemVer](https://semver.org/spec/v2.0.0.html).

Categories: **Added**, **Changed**, **Deprecated**, **Removed**, **Fixed**, **Security**.

## [Unreleased]

### Added
- **True-Shape Alpha-Mask Nesting**: bitset occupancy-grid nesting (`0°/90°/180°/270°` + optional `45°` diagonal) that tucks small graphics inside concave transparent pockets while preserving exact cut-gap clearance, alongside Straight-Cut Box mode.
- **Transparency & Extraction Tools**: automatic transparent margin trimming (toggleable per design), multi-graphic transparent PNG splitting (`Split`), solid background removal for opaque uploads (`Remove BG`), single-design transparent PNG download, and guaranteed lossless 300 DPI RGBA PNG export.
- **Maximize Space Workflows**: `Smart Tuck Fillers`, `Fill with Selected`, `Repeat Whole Set to Fill Roll`, `Trim Sheet Height to Content`, `+ Small Size` variant cloning, quick DTF size chips, `+ Add to Sheet`, drop-anywhere upload, and clipboard paste (`Ctrl/Cmd+V`).
- **Upgraded Canvas Editor**: alpha-aware click selection, on-canvas corner resize & rotation handles, magnetic edge/cut-gap snapping with live alignment guides, real-time alpha overlap warnings, item pinning (`Pin`), 40-step Undo/Redo, pinch-to-zoom, and preview backdrop switcher (`Mid Checker` default so white and black artwork are both legible).

### Changed
- Upgraded tiled PNG export fallback to stream strips directly into `CompressionStream('deflate')` instead of allocating a full-sheet uncompressed buffer in memory.
- Updated `inject300DpiMetadata` to strip any pre-existing `pHYs` chunk before inserting 300 DPI (`11811 px/m`) metadata.

### Fixed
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
