# layout-lab (DTF Gang Sheet Studio)

> Zero-dependency web app for DTF (Direct-to-Film) gang sheet auto-layout, Quick Art Editing, Layers/Merge, and 300 DPI print prep.

## Status

- **Phase:** beta
- **Version:** 0.3.0 (see [CHANGELOG.md](./CHANGELOG.md))
- **Last updated:** 2027-01-02
- **Deployed?** Ready for GitHub Pages (`index.html`, `styles.css`, `js/*.js` at repo root).

## How Work Happens Here

- Zero build step, zero external dependencies — native ES modules (`index.html`, `styles.css`, `js/*.js`).
- Push to `main` auto-deploys via GitHub Pages (or run `python3 -m http.server 8765` locally; raw `file://` blocks ES modules).

See [docs/workflow.md](./docs/workflow.md) for the full working model.

## What Works

- **True-Shape Alpha-Mask Nesting** (plus Straight-Cut Box mode): packs concave/irregular transparent PNGs tightly into transparent pockets using 0°/90°/180°/270° (and optional 45° diagonal) bitset nesting with exact cut-gap clearance.
- **Lossless Transparency & Extraction**: auto-trims empty transparent borders on upload, extracts separated graphics from multi-sticker transparent PNGs (`Split`), removes solid backgrounds on opaque images (`Remove BG`), downloads individual transparent PNGs, and guarantees 300 DPI RGBA transparent PNG sheet export with clean `pHYs` metadata and low-memory streaming tiled fallback.
- **Maximize Space Automation**: one-click `Auto-Pack`, `Smart Tuck Fillers`, `Fill with Selected`, `Repeat Whole Set to Fill Roll`, `Trim Sheet Height to Content`, `+ Small Size` variant cloning, quick DTF size chips, clipboard paste (`Ctrl/Cmd+V`), and drop-anywhere upload.
- **Layers, Groups & Merge to 1 Design**: dedicated `Layers` tab (and `Shift+Click` / `Shift+Drag` multi-select) to reorder Z-stack (`▲`/`▼`), horizontally center-align, `Group` / `Ungroup` (moves, duplicates, pins, and scales together with zero false overlap warnings inside groups), and losslessly **`Merge to 1 Design`** (`Combined-N.png`) so combined logos + text can use `Copy Qty`, `Auto-Pack`, and `Fill with Selected`.
- **Built-in Quick Art Editor (`✏ Edit`)**: crop, rectangle select, cut/copy/paste across designs (with floating layer move/resize/rotate, `↓ Place Below`, `↑ Place Above`, `↔ Center H`, and automatic canvas expansion), eraser brush (size + softness), magic color eraser (contiguous/global + tolerance), flip/rotate 90°, auto-trim, +15% padding, extract selection or crop as a new design, Undo/Redo, and main-sheet `Ctrl/Cmd+C`/`V` copy/paste.
- **Interactive Canvas Editor**: alpha-aware click selection (picks graphics tucked inside transparent corners), on-canvas corner resize & rotation handles, magnetic edge/cut-gap snapping with live alignment lines, real-time alpha overlap detection, item pinning (`Pin`), 40-step Undo/Redo, pinch-to-zoom, and preview backdrop switcher (`Mid Checker` shows both white and black ink clearly).
- Exact 300 DPI DTF presets (`A4`, `A3`, `1m Standard 22"×39"`, `1m Wide 60×100cm`, `1m Narrow 30×100cm`, `Custom`), optional trimmed-roll export, dark/light theme, mobile bottom navigation (`>=44px` tap targets), and `localStorage` persistence.

## Automated Tests (CI + Local)

The app itself remains **zero-dependency and zero-build** (`index.html`, `styles.css`, `js/*.js`). `@playwright/test` is a dev-only test dependency.

```bash
npm run test:lint   # JS syntax + static ES module link check
npm run test:unit   # Zero-dependency Node unit tests (~40 ms)
npm run test:e2e    # Reusable Playwright regression suite (desktop + mobile)
npm test            # Runs all three suites (~5 s)
```

- **GitHub Actions CI** (`.github/workflows/ci.yml`) runs `lint` + `unit` + `e2e` automatically on every push to `main` and every pull request.
- Every bug fix gets a permanent assertion in `tests/unit/` or `tests/e2e/` so regressions cannot slip back in.

## What's Next

- [ ] Enable GitHub Pages on `main` branch if not already enabled.
- [ ] Optional: add SVG/PDF vector import, batch ZIP export for multi-sheet jobs, or project save/load.

## Documentation

- [CLAUDE.md](./CLAUDE.md) — read first; how Claude should work in this repo
- [.ai/context.md](./.ai/context.md) — what this is, current state, constraints
- [.ai/conventions.md](./.ai/conventions.md) — coding rules
- [.ai/decisions.md](./.ai/decisions.md) — ADRs
- [.ai/prompts.md](./.ai/prompts.md) — prompt templates
- [.ai/metrics.md](./.ai/metrics.md) — AI-assist log
- [docs/workflow.md](./docs/workflow.md) — working model + deploy
- [docs/architecture.md](./docs/architecture.md) — structure + data flow
- [CHANGELOG.md](./CHANGELOG.md) — release history
