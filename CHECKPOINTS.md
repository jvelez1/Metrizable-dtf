# Metrizable-dtf · checkpoints

**Paused after step 5.** No new feature has started. The next suggested step is to verify the existing build in a real browser. Each row is a stopping point. Proceed one agreed step at a time and report the evidence and any limitations before opening another feature.

| Step | Scope | Status and evidence |
| --- | --- | --- |
| 1 | Rust engine and physical sizing | Built native and WebAssembly versions. Tests cover dimensions, alpha, dot coverage and invalid settings. |
| 2 | Import and editor | Implemented PNG and static SVG import, linked dimensions, original/split/processed views, zoom controls and English/Spanish. Tested in a DOM harness. Visual review remains open. |
| 3 | Prepare artwork | Implemented black, white and picked-color knockout, tolerance, coverage reduction, round halftone screen, fine detail and glow controls. Synthetic tests passed. Actual transfer behavior remains unknown. |
| 4 | Editable project | Implemented portable save and reopen, checksums, undo/redo and one hosted autosave slot. Tests cover a corrupted file, history, sequential saves and a stale revision. |
| 5 | Preflight and PNG | Implemented size, source resolution and opacity warnings. A 254 mm test produced 3,000 × 3,429 px with alpha at 300 ppi. The offline full-resolution preview and decoded export matched pixel for pixel on that fixture. |
| 6 | Real browser check | In progress. Import, sizing and processing passed in Chromium, see issue #2 below. Open the offline build in a Mac browser. Check both languages, choose a real SVG and PNG, resize, compare, save, reopen and inspect a downloaded file. Check controls at laptop width. Stop for review. |
| 7 | Local Podman acceptance | Pending. Launcher and Containerfile exist. Only script syntax and simulated first start, restart and rebuild paths have been checked. Build on Apple Silicon, open the authenticated editor, verify native export, restart, replace the container, check restored edits, test a stale tab and reopen offline. Stop for review. |
| 8 | External supplier proof | Optional after review. Confirm the builder's accepted color workflow, inspect uploaded dimensions with explicit consent and assess a small physical print before marking any settings verified. No upload or purchase authorized. |

## Evidence from the implementation session

Seven Rust tests, seven TypeScript tests and one bundled editor workflow passed. Svelte reported zero errors and zero warnings. macOS independently read the PNG dimensions, resolution and alpha. The session could not access the Podman machine socket or start a Chromium process. No application service was started. No supplier data was sent.

## Issue #2 · import, sizing and processing in a real browser

Tested on 15 December 2026 on an Apple M5 Pro with macOS 26.6.2, using the offline bundle in headless Chromium 153 and synthetic fixtures only. Eleven Rust tests, fifteen TypeScript tests, the DOM harness and both browser scripts passed. `npm run test:browser` repeats the browser part. Awaiting review.

| Check | Result |
| --- | --- |
| Import and replacement | Picker and drop work. Transparent margins and an offset viewBox are kept. An edited design asks before it is replaced. |
| Measurements | 254 mm at 300 ppi gives 3,000 px. Dimensions stay linked. Inferred scale is flagged. |
| Rejection | Active, linked, oversized and wrong-type files leave the design intact and cause no request. 5,000 × 5,000 px is accepted, 5,001 × 5,000 px is refused. |
| Knockout | Black, white and picked RGB at 0% and 10% remove matches and keep saturated colors and transparency. |
| Screening | 35 LPI at 0°, 22° and 45° holds 60% tone within one point. Hairline and glow protection work. Swatches and views never change pixels. Sixty rapid edits end on the last value. |

**Defects found and fixed**

| Before | Now |
| --- | --- |
| Smooth edges, on by default, missed tone near both ends. At 100 LPI a 99.6% request gave 94.1%. | Mean tone matches the request. Faint glows no longer gain specks. |
| Whole-pixel cells at 0° or 90° missed tone by up to 29 points, for example 100 LPI at 300 ppi. | Up to about 11 points with hard dots and 3 with smooth edges. Use another angle for accurate tone. |
| Zero tolerance left about 1,000 outline pixels around one picked-color circle. | No outline remains against transparency. |
| A PNG with rotation metadata was stretched. | Width and height follow the rotated image. |
| Sizes over 2,000 mm were reduced without notice. Unequal PNG densities were trusted. | Both ask for size confirmation. |
| `.5in` and `1e2mm` fell back to 280 mm. | Both are read. A physical height alone no longer triggers a scale warning. |
| An SVG with a prefixed root passed import and then failed to render. CSS `image-set()` and `src()` links passed inspection. | The first renders. The links are refused. No request was ever made. |

Dot positions and some edge pixels differ slightly from e982020, so a saved project exports a slightly different PNG.

**Open findings, not changed here**

- Known limitation, left unchanged by decision. A large PNG tagged 72 ppi exceeds the output limit as soon as it opens at 300 ppi. 2,000 × 2,000 px is about 705 mm. The original file and its physical size are kept, and the operator enters a smaller width. Until then the previous design stays dimmed behind the message. Automatic size suggestions will have a dedicated issue.
- A PNG that passes inspection but cannot be decoded shows the general render message. An SVG is only rendered after it replaces the current design. Both need a change in `App.svelte`.
- Common Inkscape and Illustrator exports can be refused because of editor namespaces or `<style>` blocks. This is the documented static subset.
- Pixels where the removed color blends into another color keep a trace of it at zero tolerance. Raise the tolerance.
- The Podman image build passed its Rust, type and TypeScript stages. The virtual machine, with 2 GB shared by other containers, then ran out of memory in the DOM harness. Issue #4 needs more memory available.
- Headless Chromium only. Safari, Firefox, native file dialogs and physical prints were not tested.

## Later decisions

The [full product plan](PLAN.md) preserves the wider scope. Its [platform phases](docs/planning/roadmap.md) use separate numbering from the checkpoints above.

Choose only after reviewing the core workflow. Candidate features include saved processing presets, garment placement, gang sheets, batch exports and local MCP. Their order is undecided. No development is scheduled automatically.
