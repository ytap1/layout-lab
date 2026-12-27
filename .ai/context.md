# Context: layout-lab

> Single source of truth Claude reads at the start of every session.
> Keep under ~150 lines. Link out instead of inlining.

Last updated: 2026-12-27

## What This Is

`layout-lab` (DTF Gang Sheet Studio) is a self-contained single-file web app for DTF (Direct-to-Film) gang sheet auto-layout and 300 DPI print preparation.

- **Problem:** Manually arranging multiple DTF designs onto 1m rolls or A3/A4 sheets without overlap, DPI loss, or wasted film is slow and error-prone.
- **User:** DTF print shop operators and apparel creators preparing print-ready transparent PNG gang sheets on desktop or mobile.
- **Success:** Upload artwork, auto-pack onto exact 300 DPI presets with cut-gaps, and export print-ready transparent PNGs with `pHYs` 300 DPI metadata.

## Current State

- **Phase:** alpha
- **Version:** 0.1.0
- **Deployed?** Ready for GitHub Pages (`index.html` at root)
- **Users?** Owner / DTF print prep workflow
- **Known broken:** None.

## Stack

- Vanilla HTML5, CSS3, ES2020+ JavaScript (single-file `index.html`, zero build step, zero external dependencies).
- HTML5 Canvas 2D + `CompressionStream('deflate')` fallback for memory-safe tiled PNG export.
- `localStorage` for theme, sheet settings, and custom presets.
- Deploy target: GitHub Pages.

## Key Constraints

- Single HTML file (`index.html`) — no separate CSS, JS, build step, or `.env` files.
- Exact 300 DPI pixel dimensions (`DPI = 300`) and `pHYs` chunk (`11811 px/m`).
- Mobile-friendly portrait controls with `>=44px` tap targets.

## Entry Points

- **Main file(s):** `index.html`
- **Docs:** `README.md`, `CHANGELOG.md`, `.ai/conventions.md`

## See Also

- `.ai/conventions.md` — coding rules
- `.ai/decisions.md` — ADRs
- `docs/workflow.md` — full working model
- `docs/architecture.md` — structure + data flow
