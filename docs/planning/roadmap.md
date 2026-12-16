# Delivery sequence, risks and acceptance gates

**For current work, use the [RomyDTF 1.0 roadmap](v1.md).** It supersedes the earlier sequencing below. These platform phases retain the longer-term architecture, risks and test plan. The optional proof in the original MVP is a proposed release gate for 1.0.

[Plan](README.md) · [Current checkpoints](../acceptance/README.md) · [Architecture](architecture.md) · [Production](production.md)

**Two numbering systems serve different purposes.** Checkpoints describe the smaller MVP and when to pause. Phases retain the original platform roadmap. Checkpoint 5 does not mean platform phases 0–5 are complete. No later feature is authorized by listing it here.

## Implementation status

The [original prioritization](next.md) placed local automation early. The [MCP probe](../acceptance/mcp-01.md) and [editor and batch adapters](../../mcp/README.md) are now in the repository. See the [integration record](../acceptance/mcp-live.md) for coverage and outstanding tests. Automation can proceed independently of garment editing.

## Original platform dependencies

1. Checkpoint 6 was accepted. Preserve the offline editor baseline and rerun browser checks on the integrated revision.
2. Checkpoint 7 was accepted on combined evidence. Repeat the end-to-end checks on the integrated build with isolated Podman data. See the [test limits](../acceptance/README.md).
3. If approved, obtain external transfer proof at checkpoint 8 before claiming a verified production profile. The operator can use an explicitly unverified profile independently.
4. Choose the next single feature. Reusable presets can extend the existing workflow. Shared commands, stable IDs and migrations must precede multi-client edits. Introduce the minimum parameter dependencies before garment variants and the minimum job model before batches.

```text
0 decisions → 1 runtime → 2 physical document → 3 editor → 5 screening → 6 output
                 └───────────── command and revision prerequisites ─────→ 7 automation
2 + 3 + directed relationships → 4 garments → 8 richer parametrics
6 + stable document snapshots + jobs → 9 batches and sheets
6 + new process evidence → 10 additional profiles
Measured workloads throughout → 11 optimization → 12 optional desktop
```

## Post-MVP digital effects

The [Effects Studio plan](effects.md) extends phases 5 and 6 after checkpoint 7 and explicit review. Checkpoint 8 remains optional. No physical finishing capability is required or assumed.

| Increment | Depends on | Acceptance gate |
|---|---|---|
| P1 · Simulated Gold and Chrome | Versioned project and rendering contracts, existing comparison and export | One solid logo produces two distinct editable looks. Verify original alpha, undo, reopen, offline and hosted PNG output. Pause for review. |
| P1 · Wear and recipes | First operation and replayable parameters | Rebuild seeded wear after resizing, preserve protected areas and distinguish fading from cutouts. Verify preset snapshots survive library changes. |
| P2 · Advanced digital treatments | Masks and ordered operations from richer editing, measured performance | Approve each family independently. Test clipping, screen interference, small details, exact preview and exported pixels. |

These are proposals for the standard external DTF workflow. Phase 10 cannot enable a physical finish without a new scope decision.

## Platform phases

Complexity is a relative planning estimate. M is a contained change across a few boundaries, L involves several components, XL requires research or extensive cross-domain validation. Each exit requires a reproducible test or recorded manual result, documented limitations and review before new scope. Estimates are independent of calendar time.

| Phase and status | Objective and deliverable | Depends on | Risk and complexity | Test and completion condition |
|---|---|---|---|---|
| 0 · Research and decisions, baseline recorded | Document references, license uncertainties, architecture, supplier assumptions and reduced release scope | Product brief and scope choices | Unverified assumptions, M | Trace decisions to evidence. Keep unresolved design and production choices open. |
| 1 · Podman and Rust, P0 accepted | Rebuildable single-container host, Rust core, command ABI, local secrets and named storage | 0 | VM networking, file ownership, startup and identity, L | Build on Apple Silicon, reject unauthorized access, restart and replace without loss, rerun offline. Record the tested revision separately for each run. |
| 2 · Document and measurement, single artwork implemented | Secure import, physical sizing and source-preserving project. Later add stable object IDs and scene geometry | 0–1 | Units, unsupported SVG, missing metadata, L | Validate dimensions, viewBox, adverse inputs and round trip. Close the scene extension only after nested transforms and painted bounds pass. |
| 3 · Web editor, P0 accepted | Bilingual canvas, inspection, selection of source, controls and history. Later add object tools | 2 | Browser API and layout variance, L | Preserve checkpoint 6 coverage of keyboard navigation, export, reimport and visual review on a laptop. |
| 4 · Garments, deferred | One measured customizable template, named surfaces, placement and size policies | 2–3 plus basic parameter references | Supplier variability and calibration, L | Compare coordinates with measured fixtures for two sizes. Catch seam intersections and preserve fixed-size artwork. |
| 5 · Image processing, baseline implemented | Rust knockout, area screen, coverage and protection. Later add approved presets and richer controls | 2–3, independent of 4 for individual art | Aliasing, fragile detail, halo artifacts, XL | Test synthetic ramps, exact target removal, alpha endpoints, small features, rotation and full output. Record physical limitations separately. |
| 6 · Validation and export, baseline implemented | Revision-bound review, essential diagnostics, transparent PNG, density metadata and profile provenance | 2, 3, 5 | Incorrect size or supplier conversion, L | Independently decode and verify metadata. Compare exact preview and export. Verify hosted path in checkpoint 7 and any supplier claim in 8. |
| 7 · Commands, CLI and MCP, early P1 candidate | Shared document commands, atomic journal, event feed, scoped stdio tools, headless output | 1, 2, 6, stable IDs and backend authority | Divergent renderers, data exposure and races, XL | Execute one fixture from CLI, web and MCP. Verify committed revision, permissions, offline rendering, stale-write refusal, event recovery and client compatibility. |
| 8 · Parametric editing, deferred | Expressions, feature history, suppression, constraints, variant rules and caching | Stable commands from 7 and geometry from 2 | Cycles, invalid references, nondeterminism, XL | Pass the 250→300 mm rebuild fixture, compare cold and cached results, undo, redo, branch and migrate v1 projects. |
| 9 · Batch and gang sheets, deferred | CSV preview, persistent queue, deterministic packing, film accounting, cost model and manifests | 6, snapshot and job contracts. Personalized runs use 4 and 8. | Packing time, memory, silent missing copies, XL | Interrupt, resume and cancel a run. Verify quantities, separation, no overlap, margins, rotation, output hashes, billed length and totals. |
| 10 · Other processes, deferred | Add one approved process at a time with its own validators, presets and outputs | Profile abstraction and 6 | Cross-process setting leakage, XL per process | Pass positive and negative fixtures per profile. Require physical evidence for verified status. Regress DTF. |
| 11 · Performance and professional tools, deferred | Profiling-driven tiles, optional acceleration, advanced color and accessibility, platform certification | Representative workloads and regression fixtures | Precision drift and device fragmentation, L–XL | Publish environment and measured changes. Keep CPU fallback. Reject visual seams, alpha regression and unexpected memory growth. |
| 12 · Optional desktop, exploratory | Reuse the domain model, project migrations and commands in a native shell | Stable API, cross-platform tests and explicit product decision | Packaging, update trust and duplicated state, XL | Round-trip the same project across web and desktop, compare revisions and output, verify offline recovery and clean uninstall without data loss. |

## QA and benchmark plan

The passing results at the first commit are listed in [the acceptance record](../acceptance/README.md). The following are acceptance targets and additional fixtures. Do not infer completion from a proposed target.

| Area | Evidence to collect |
|---|---|
| Core and geometry | Unit and generated tests for conversions, finite ranges, transform inversion, reflection, analytic rectangles, curves, holes, near-degeneracy and zero-size input. Pixel rounding ≤ 0.5 pixel per axis against committed dimensions. |
| Import and color | SVG corpus with offset viewBoxes, physical units, nested transforms, forbidden resources, malformed XML and missing glyphs. PNG corpus with transparent, partial, profiled, oversized, damaged and animated inputs. Verify zero unsolicited fetches. |
| Screening | At 300 ppi and 35 LPI expect pitch 60/7 samples. Preserve transparent source alpha. Check exact matches and saturated colors. Existing hard-screen ramp fixture permits less than one percentage point absolute coverage error on its tested solid fields. Keep independent antialias, edge, glow and rotation fixtures. |
| Output | Golden images with pinned engine version. Compare decoded pixels, density, dimensions, orientation, channel type and profile declaration independently of compression. Record platform differences. Require an approved error budget before allowing cross-renderer differences. |
| State | Round-trip source bytes and cursor, reject altered checksum, test interrupted write and read-only disk, migrate a copy and restore a backup. Compare full and incremental rebuilds, original hashes, stable ordering and history recovery. |
| Browser | Run the real workflow with network disabled, keyboard and pointer controls, both languages, narrow and wide layouts, pan, zoom, split, cancellation and repeated saves. Confirm file permissions and that no stale preview can be exported. |
| Transport | Reject foreign Host and Origin, missing credentials, duplicate framing, oversized bodies and stale revisions. Test event gaps, repeated request IDs, permission revocation and unapproved paths. Verify agent edits appear once in the UI. |
| Podman | Check first build, health, local-only binding, rootless identity, launch-key rotation, VM restart, volume survival, replacement, low disk, backup restore and no runtime external dependencies. |
| Physical samples | Use a ruler target, labeled line and gap ladders, small reverse text, solids, alpha ramps, neon edges and frequency/angle variants. Record file hash, supplier, RIP if disclosed, material, underbase, transfer conditions, measurements and photos with permission. Record minimum repeatable features per profile. |

**Provisional performance goals.** On a documented reference Mac, aim for a 16.7 ms frame budget while panning cached content, first useful draft within 500 ms after an edit settles, and no UI main-thread stall above 100 ms during routine navigation. These are exploratory targets. Establish export and memory budgets from measurements before imposing a service-level target. Four bytes per pixel alone require 100 MB decimal for a 25 MP plane. Account separately for copies, decoded sources, masks, compression, WebAssembly growth and the Podman VM.

Use reproducible 1, 10 and 25 MP PNGs, a path-heavy SVG and a rejected over-limit fixture. Measure cold and warm runs, idle and rapid edits, thread time, cancellation latency, end-to-end export, peak browser and container memory, cache hit rate and failures. Collect at least 30 repeated interactive samples for a preliminary median and p95. Record chip, RAM, OS, browser, VM limits, power settings, version hashes and exact controls. Compare scalar, tiled and accelerated implementations on the same fixtures.

## Risks and approvals

| Risk or decision | Containment | Decision needed before |
|---|---|---|
| Real browser or VM differs from simulations | Complete checkpoints 6 and 7 with repeatable evidence | Claiming a working local deployment |
| Supplier accepts PNG while also requesting CMYK | Keep sRGB explicit. Confirm conversion, physical size, minimum gaps, underbase and mirror responsibility. | Supplier-specific verification or changing defaults |
| One autosave slot overwritten or volume lost | Export private project copies, verify restore and migrate on a copy | Multi-project library or destructive update |
| Color, SVG or font mismatch | Preserve originals, show limitations, verify licensing, compare reference fixtures | Editable text, broader SVG support or redistribution |
| Large raster memory and cancellation | Bound inputs and concurrent jobs, test low memory, tile before raising limits | Full film exports or batch concurrency |
| Divergent documents across clients | Approve backend authority, typed schema, replay rules, journal and event semantics | External writers, CLI and MCP |
| Sensitive files exposed to AI or network | Read-only initial access, limited handles, no egress by default, explicit consent | Any external model or external file transfer |
| Unclear licensing or unreviewed dependencies | Separate project license decision, inventory notices and audit locked versions | Offering reuse terms or distributing binaries |
| Scope expansion | Choose one small deliverable, define completion, stop after reporting | Every new feature |

Open product decisions include which feature follows acceptance, the first measured garment and size chart, required font and SVG compatibility, preset ownership, catalog and backup location, allowed variance across renderers, required export formats, additional hosts and supported MCP clients. Defer these decisions until their dependencies are real. No unapproved delivery dates, paid services or new processes are assumed.
