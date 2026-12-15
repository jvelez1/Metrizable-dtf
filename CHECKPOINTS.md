# Metrizable-dtf · checkpoints

**Paused after step 5.** No new feature has started. The next suggested step is to verify the existing build in a real browser. Each row is a stopping point. Proceed one agreed step at a time and report the evidence and any limitations before opening another feature.

| Step | Scope | Status and evidence |
| --- | --- | --- |
| 1 | Rust engine and physical sizing | Built native and WebAssembly versions. Tests cover dimensions, alpha, dot coverage and invalid settings. |
| 2 | Import and editor | Implemented PNG and static SVG import, linked dimensions, original/split/processed views, zoom controls and English/Spanish. Tested in a DOM harness. Visual review remains open. |
| 3 | Prepare artwork | Implemented black, white and picked-color knockout, tolerance, coverage reduction, round halftone screen, fine detail and glow controls. Synthetic tests passed. Actual transfer behavior remains unknown. |
| 4 | Editable project | Implemented portable save and reopen, checksums, undo/redo and one hosted autosave slot. Tests cover a corrupted file, history, sequential saves and a stale revision. |
| 5 | Preflight and PNG | Implemented size, source resolution and opacity warnings. A 254 mm test produced 3,000 × 3,429 px with alpha at 300 ppi. The offline full-resolution preview and decoded export matched pixel for pixel on that fixture. |
| 6 | Real browser check | Pending. Open the offline build in a Mac browser. Check both languages, choose a real SVG and PNG, resize, compare, save, reopen and inspect a downloaded file. Check controls at laptop width. Stop for review. |
| 7 | Local Podman acceptance | Pending. Launcher and Containerfile exist. Only script syntax and simulated first start, restart and rebuild paths have been checked. Build on Apple Silicon, open the authenticated editor, verify native export, restart, replace the container, check restored edits, test a stale tab and reopen offline. Stop for review. |
| 8 | External supplier proof | Optional after review. Confirm the builder's accepted color workflow, inspect uploaded dimensions with explicit consent and assess a small physical print before marking any settings verified. No upload or purchase authorized. |

## Evidence from the implementation session

Seven Rust tests, seven TypeScript tests and one bundled editor workflow passed. Svelte reported zero errors and zero warnings. macOS independently read the PNG dimensions, resolution and alpha. The session could not access the Podman machine socket or start a Chromium process. No application service was started. No supplier data was sent.

## Later decisions

The [full product plan](PLAN.md) preserves the wider scope. Its [platform phases](docs/planning/roadmap.md) use separate numbering from the checkpoints above.

Choose only after reviewing the core workflow. Candidate features include saved processing presets, garment placement, gang sheets, batch exports and local MCP. Their order is undecided. No development is scheduled automatically.
