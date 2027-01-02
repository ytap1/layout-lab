# Context: layout-lab

> Single source of truth Claude reads at the start of every session.
> Keep under ~150 lines. Link out instead of inlining.

Last updated: 2027-01-02

## What This Is

`layout-lab` (Layout Studio) is a self-contained single-file web app for DTF (Direct-to-Film) gang sheet true-shape auto-nesting and 300 DPI transparent PNG print preparation.

- **Problem:** Manually dragging, shrinking, rotating, and tucking transparent graphics into dead space on 1m rolls or A3/A4 sheets without overlap, DPI loss, or wasted film is slow and tedious.
- **User:** DTF print shop operators and apparel creators preparing print-ready transparent RGBA PNG gang sheets on desktop or mobile.
- **Success:** Drop or paste transparent artwork, edit/composite designs in the Quick Art Editor, organize/group/merge multi-layer compositions into reusable designs (`Layers` tab), true-shape nest into transparent pockets (with filler tucking and roll-repeat), and export lossless 300 DPI transparent RGBA PNGs with clean `pHYs` metadata.

## Current State

- **Phase:** beta
- **Version:** 0.2.0
- **Deployed?** Ready for GitHub Pages (`index.html` at root)
- **Users?** Owner / DTF print prep workflow
- **Known broken:** None.

## Stack

- Vanilla HTML5, CSS3, ES2020+ JavaScript (single-file `index.html`, zero build step, zero external dependencies).
- Bitset occupancy-grid True-Shape Alpha-Mask Nester + MaxRects Box Packer.
- HTML5 Canvas 2D + streaming `CompressionStream('deflate')` fallback for low-memory tiled RGBA PNG export.
- `localStorage` for theme, packing mode, backdrop, sheet settings, and custom presets.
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
