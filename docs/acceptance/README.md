# RomyDTF · checkpoints

**P0 software complete through checkpoint 7 on Apple Silicon.** This record covers the original MVP and subsequent checks on specific builds. For current instructions, see the [user guide](../guide.md). Physical print quality remains unverified.

[R06 comparison checks](r06-variants.md) track named copies, export and Project MCP permissions.

[R09 Garment Studio](r09-garment.md) passed the hosted browser and Codex checks for multi-zone placement and isolated PNG output. Physical measurements remain open.

| Step | Scope | Status and evidence |
| --- | --- | --- |
| 1 | Rust engine and physical sizing | Built native and WebAssembly versions. Tests cover dimensions, alpha, dot coverage and invalid settings. |
| 2 | Import and editor | Implemented PNG and static SVG import, linked dimensions, original/split/processed views, zoom controls and English/Spanish. Reviewed in the DOM harness, Chromium and a visible Brave window. |
| 3 | Prepare artwork | Implemented black, white and picked-color knockout, tolerance, coverage reduction, round halftone screen, fine detail and glow controls. Synthetic tests passed. Actual transfer behavior remains unknown. |
| 4 | Editable project | Implemented portable save and reopen, checksums, undo/redo and one hosted autosave slot. Tests cover a corrupted file, history, sequential saves and a stale revision. |
| 5 | Preflight and PNG | Implemented size, source resolution and opacity warnings. A 254 mm test produced 3,000 × 3,429 px with alpha at 300 ppi. The offline full-resolution preview and decoded export matched pixel for pixel on that fixture. |
| 6 | Real browser check | Accepted. See #1 below for the offline UI and languages, #2 for artwork and #3 for export and recovery. |
| 7 | Local Podman acceptance | Accepted on the combined evidence below. [Launcher](issue-4.md), [native service and export](issue-5.md), [persistence and recovery](issue-6.md). |
| 8 | External supplier proof | Optional after review. Confirm the builder's accepted color workflow, inspect uploaded dimensions with explicit consent and assess a small physical print before marking any settings verified. No upload or purchase authorized. |

The [17 December hosted run](r07-r08-studio.md#hosted-integration-on-mac)
passed browser export, [R04 recovery](r04-library.md#hosted-recovery-on-mac),
R07 selection and R08 mixed effects through Codex Live. Studio still needs
visual review on real designs. [R04.5 Project automation](r045-project-automation.md#hosted-project-workflow)
passed closed-tab import, editing and revocation. Launcher, cross-project and
narrow-layout checks remain open.

[R02.5 Live editing](r025-live.md) passed the personal Mac editing and repeat-export workflow. Broader integration checks remain open.

## Checkpoints 6 and 7 · integration review, 15 December 2026

**Issue #1, automated.** The offline [Chromium test](../../tests/browser.ts) from 013a51e passed in the browser runs recorded for the project and export review below. At 1280 × 800 it checks the local font and worker, keyboard focus, rulers, pan, fit, zoom, split view, EN → ES → EN, translated LPI errors, PNG download and reimport. It fails on HTTP requests or reported page errors.

**Issue #1, manual.** Opened a local integration build of #27, #28 and #30 in Brave on Apple Silicon. Checked the sample, dark editor, icons, focus indicator, actual pixels, fit, language switch, preflight and Spanish export review. No clipping was apparent in these views. The Mac stayed connected. Offline isolation was part of the automated runs.

**Issues #4–6.** The linked reports record real rootless Podman runs and the revisions they covered. They include disposable volumes, offline launch, native PNG comparisons, concurrent saves, restarts, replacement and backup recovery. The review also compared 1,342 synthetic requests through the Rust route and WASM with identical output bytes.

**Integration limits.** On 7831517, with main through 7f9f489, `npm run verify` passed 12 Rust tests, 33 TypeScript tests, the bundled editor checks and Svelte validation. One Rust socket helper is run separately. A temporary pipe test exercised the real Rust request handler and file writes with the revised autosave client. The review environment denied loopback sockets, Podman access and Playwright startup. The full container and browser suites were run earlier on the branches. A fresh run on the integrated revision and a Finder launch with Wi-Fi off remain useful release checks. No printer, RIP or supplier output is verified.

## Original implementation session

Seven Rust tests, seven TypeScript tests and one bundled editor workflow passed. Svelte reported zero errors and zero warnings. macOS independently read the PNG dimensions, resolution and alpha. The session could not access the Podman machine socket or start a Chromium process. No application service was started. No supplier data was sent.

## Issue #2 · import, sizing and processing in a real browser

Tested on 15 December 2026 on an Apple M5 Pro with macOS 26.6.2, using the offline bundle in headless Chromium 153 and synthetic fixtures only. Eleven Rust tests, fifteen TypeScript tests, the DOM harness and both browser scripts passed. `npm run test:browser` repeats the browser part.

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
- Fixed later in #18. A PNG that passed inspection but could not be decoded showed the general render message, and an SVG was only rendered after it replaced the current design.
- Partly addressed in #17. Inkscape, Illustrator and Affinity exports were refused because of editor data, a `DOCTYPE`, linked gradients or `<style>` blocks. Clones, masks, patterns, blur and live text are still refused.
- Pixels where the removed color blends into another color keep a trace of it at zero tolerance. Raise the tolerance.
- The Podman image build passed its Rust, type and TypeScript stages. The virtual machine, with 2 GB shared by other containers, then ran out of memory in the DOM harness. Issue #4 needs more memory available.
- Headless Chromium only. Safari, Firefox, native file dialogs and physical prints were not tested.

## Issue #3 · project recovery and the downloaded PNG

Tested on 15 December 2026 on an Apple M5 Pro with macOS 26.6.2, from main at e3c4bd4 plus the fixes below. The offline bundle ran in headless Chromium 148 with public-safe fixtures. `npm run verify` and all three browser scripts passed, which also covers the browser confirmation left pending in #18. `npm run test:browser` repeats the browser part. The new script is [tests/project.ts](../../tests/project.ts).

| Check | Result |
| --- | --- |
| Project round trip | After edits, undo, redo and a branch, a saved `.mdtf` reopened in a new tab with the same source bytes, dimensions, settings, pixels, undo position and redo step. Saving it again gave an identical file. Checked with an SVG and a PNG. |
| Damaged projects | Thirteen altered, cut or invalid files were refused. The design, settings, pixels and history stayed. |
| File mode | It stores no artwork in the browser, never reports a local save and warns before closing with unsaved edits. |
| Warnings | Source resolution, inferred size, partial opacity, opaque background and empty artwork appear when due, in preflight and in the export review. Empty artwork is never downloaded. |
| Screening limit | 150 LPI at 300 ppi blocks export, also after saving and reopening. 100 LPI is accepted. |
| Cancel and retry | Cancel and Escape stop an export without a download. The next export succeeds. |
| Summit at 254 mm, 300 ppi | 3,000 × 3,429 px, RGBA8, sRGB, 11,811 px/m on both axes. pngjs, macOS `sips` and ImageMagick agree. |
| Exact preview | Every channel matches. Four colored corners confirm the orientation. Each swatch and view exports the same bytes, so no background or guide reaches the file. |
| Browser downloads | Checked with a one-off script that left downloads to Chromium itself. It is not part of the repeatable tests. Files reached the disk, repeated saves were numbered and an export still downloaded seven seconds after the click. |

**Defects found and fixed**

| Before | Now |
| --- | --- |
| ⌘S, ⌘O and ⌘E did nothing while a number field had focus, so ⌘S let the browser save the web page and left the typed value out. | The value is applied first, then the project is saved. ⌘Z also works after using a checkbox. |
| A project opened without edits said "Unsaved changes" and asked for confirmation on closing. | It stays clean until it is edited. |
| Some damaged projects were reported as an SVG, size, numeric or render problem. | They are reported as an invalid project. |
| Reset went back to the oldest undo step, so after more than 100 edits it applied a wrong width (#19). | It restores the imported width, also after reopening, and can be undone. |
| The inferred-size warning could not be cleared (#20). | Entering a different width or selecting **Confirm size** clears it. |

A confirmed size is saved in the project. Since #25 confirming is an undo step, so undoing it brings the warning back. Older projects still open, and a project without a confirmation keeps the same file format.

**Open findings, not changed here**

- Headless Chromium only. Safari, Firefox, the visible macOS file dialogs and physical prints were not tested.

## TypeScript and the native compiler

The remaining hand-written JavaScript moved to strict TypeScript and the tests, scripts and MCP tools are type checked for the first time. The bundle is byte-identical and the deterministic test artifacts are unchanged. TypeScript 7, the native Go compiler, passed a diagnostic-parity comparison and runs as an optional parallel check; the required build stays on TypeScript 6. [The record](typescript-migration.md) lists the benchmarks, what was blocked and what was left off.

## Local automation

The [synthetic MCP probe](mcp-01.md) passed the Apple Silicon Podman checks with rmcp, including the locked rebuild, missing image and container cleanup. The [editor and batch report](mcp-live.md) records separate test results and outstanding checks. See the [current MCP instructions](../../mcp/README.md) to try these modes.

The [product plan](../planning/README.md) and [original priorities](../planning/next.md) preserve the broader scope. The [platform phases](../planning/roadmap.md) use separate numbering from the checkpoints above.
