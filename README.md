# layout-lab (DTF Gang Sheet Studio)

> Self-contained single-file web app for DTF (Direct-to-Film) gang sheet auto-layout and 300 DPI print prep.

## Status

- **Phase:** alpha
- **Version:** 0.1.0 (see [CHANGELOG.md](./CHANGELOG.md))
- **Last updated:** 2026-12-27
- **Deployed?** Ready for GitHub Pages (`index.html` at repo root).

## How Work Happens Here

- Edits via Claude Code (GitHub integration) or the GitHub web editor on Safari.
- No local dev, no terminal, no package managers — never assume them.
- Push directly to `main` by default. Branch only for destructive or high-risk changes.
- Deploy is auto-triggered on push to `main` (GitHub Pages).
- Verification happens on the deployed preview, not on a localhost.

See [docs/workflow.md](./docs/workflow.md) for the full working model.

## What Works

- Single-file `index.html` (HTML + CSS + JS, zero external dependencies).
- Exact 300 DPI DTF presets (`A4`, `A3`, `1m Standard 22"×39"`, `1m Wide 60×100cm`, `1m Narrow 30×100cm`, `Custom`) with safe edge margin & cut-gap spacing.
- Multi-image PNG/JPG/WEBP upload preserving alpha transparency, with effective DPI warnings when scaled above 300 DPI.
- MaxRects 2D bin-packing (`Auto-Fill / Pack`), leftover gap filling (`+ Fill Space`), and automatic multi-sheet overflow.
- Interactive zoom/pan canvas editor (select, drag nudge, 90° rotate, duplicate, delete, horizontal mirror check, toggleable guides).
- Memory-safe 300 DPI transparent PNG export with `pHYs` metadata and tiled fallback for large canvases.
- Dark/light theme, mobile bottom navigation (`>=44px` tap targets), and `localStorage` preset persistence.

## What's Next

- [ ] Enable GitHub Pages on `main` branch if not already enabled.
- [ ] Optional: add SVG/PDF vector import or batch ZIP export for multi-sheet jobs.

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
