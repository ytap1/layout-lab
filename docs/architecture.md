# Architecture: Layout Studio (`layout-lab`)

How the pieces fit together. Zero build step, zero external dependencies — native browser ES modules served directly from GitHub Pages (or `python3 -m http.server 8765`).

## Directory Structure

```text
layout-lab/
├── index.html          # HTML shell + file:// ES module warning (~487 lines)
├── styles.css          # Theme variables, layout, editor & layers styles
├── js/
│   ├── state.js        # Constants, state, undo/redo, selection, clipboards, uiHooks, DOM refs
│   ├── image-ops.js    # Alpha trim, BG remove, cluster split, hit-mask, canvas clone/draw
│   ├── export-png.js   # 300 DPI pHYs chunk + streaming tiled RGBA PNG export
│   ├── packer.js       # True-Shape bitset nester, MaxRects box packer, collision & snap
│   ├── canvas-stage.js # High-DPI Retina sheet preview, drag/group-resize/rotate/marquee/pinch
│   ├── art-editor.js   # Quick Art Editor modal (crop, select, paste floating layer, erase)
│   ├── layers.js       # Layers tab, Z-ordering, Group/Ungroup, Center H, Merge to 1 Design
│   └── app.js          # Entry point: registers uiHooks, renders sidebar, wires events & init
├── .ai/                # Context, conventions, ADRs, prompts, metrics
├── docs/               # Workflow + architecture docs
├── CHANGELOG.md
└── README.md
```

## Module Dependency Graph (Acyclic)

```text
state.js  (no imports)
   ↑
image-ops.js
   ↑
export-png.js  |  packer.js
                    ↑
canvas-stage.js | art-editor.js | layers.js
                    ↑
                  app.js  (registers uiHooks for upward UI refreshes)
```

Cross-module UI updates (`updateAllUI`, `updateStatsAndHeader`, `renderPreview`, `fitSheetToViewport`, `syncSheetInputs`, `recomputeCollisions`, `renderDesignsList`, `renderLayersList`) go through `uiHooks` in `js/state.js` so lower modules never import `js/app.js`.

## Key Design Principles

1. **Zero dependencies, zero build step.** Push to `main` deploys directly on GitHub Pages.
2. **Lossless RGBA pipeline.** Auto-trim, crop, edit, merge, and export operate directly on full-resolution canvases with clean 300 DPI `pHYs` (`11811 px/m`) metadata.
3. **Viewport-native Retina rendering.** Both `#previewCanvas` and `#editorCanvas` render at screen pixel density (`devicePixelRatio`, capped at 2) so zoomed artwork, guides, and checkerboards stay sharp on large rolls.
4. **Irreversible decisions get an ADR.** See `.ai/decisions.md`.
