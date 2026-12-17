# R07 and R08 · Selection and Effects Studio

Local verification on Apple Silicon, 17 December 2026. Branch
`codex/r07-selection-effects` based on `06a5814`. The [hosted checks](#hosted-integration-on-mac) passed on the merged editor.
Visual review on real artwork remains open. Follow the [Circuit 08 walkthrough](../guide.md#select-a-region-and-try-an-effect).

## Scope

Rust builds up to four masks against the original straight RGBA raster before
print processing. Each has up to eight operations. The highest visible
treatment wins at overlaps. Color selection uses maximum RGB channel
difference with a low-alpha rounding allowance. A connected sample uses four
neighbors and a normalized seed. Inversion excludes transparent pixels.
Protect preserves original RGBA. Remove reduces final opacity. Gold and Chrome
use a directional bevel and reflection gradient over the bounds of the mask.
Vintage adds deterministic grain. Color finishes preserve processed alpha.
The draw-only mask uses a separate preview buffer.

Documents without effects keep the v2 render command. V4 carries a bounded
layer program after any custom pattern. SVG selections add a membership byte
per pixel, one bit per distinct object, up to eight. The editor isolates the
sanitized SVG shapes with ancestor transforms and clipping, renders them with
resvg and sends the membership map to the common engine. This selects projected
geometry, including regions under other objects. A brush or lasso uses up to
128 normalized points. Rust rasterizes strokes and polygons with scanlines.
Coordinates replay at each size. A draft can differ near thin gaps.

Portable projects retain the original and the layer instructions. Selection
data is limited to 8,500 JSON characters per history state. The metadata limit
is now 1 MiB to support 100 states. The project limit stays at 36 MiB. Recipes
omit artwork-specific selections.

## Initial evidence for Classic

- `npm run verify` passed. Rust reported 24 library and 18 binary tests passed
  with two host fixtures ignored by the normal runner. All 52 Node tests
  passed. The editor harness checks selection on isolated stripes, whole-image effects, brush, lasso, layer visibility, undo,
  portable reload, English and Spanish controls and exact PNG pixel equality
  while the overlay is visible. Project worker tests cover a color selection,
  Gold, invalid edits and saved undo/redo. Live and Review regression checks
  use the local test host.
- `npm run check:native` and `npm run test:batch` passed. Batch retains the
  previous manifest fields.
- `node --import tsx tests/studio-proof.ts --press` passed after building both
  engines. Native Rust and WASM agreed byte for byte on Circuit 08 and on a
  5,315 × 5,906 px render for Chrome and each of the seven new finishes at 450 × 500 mm, 300 ppi. One transparent
  column separated two white regions. Only the left region changed.
  The contact sheet in `test-results/studio-proof.png` shows the original
  and all eleven finishes, with a second view on dark fabric in
  `test-results/studio-ink.png`. Read left to right, then top to bottom.
  The rows are original/Gold/Chrome/Vintage, Liquid Chrome/Holographic/Glitter/Puff 3D
  and Neon Glow/Cracked Ink/Embroidery/Wear. The same test writes a 300 mm portable
  example in `test-results/Circuit-08-layers.mdtf`, checks it after reopening
  and compares the two SVG object selections plus red Wear in both engines.
  See `test-results/studio-layers.png` for the small before/after comparison.
- In Safari file mode, one click applied Gold to the entire Circuit 08 sample.
  Restricted Gold to object 2 and added Chrome on object 3. Exact preview
  showed the gold bolt, chrome number and unchanged red accents at
  3,543 × 2,480 px. The number selected 15.86% of the full canvas.

## Seven additional finishes in Classic

- The Rust engine reads five additional bytes after a layer header only for
  opcodes 7–13. Scale is 25–200 percent, followed by a tint flag and three
  RGB bytes. Hidden layers retain the original no-effect opcode. Legacy
  frames retain their layout. Older builds cannot open histories using new
  finishes.
- The chamfer field for relief uses a single two-byte buffer per pixel after
  releasing the alpha scratch buffer. It follows the winning mask, including
  holes and adjacent higher layers. Grain, stitches, flake spacing and cracks
  use print units. Reflection bands and glow use mask proportions.
  Cracked Ink reduces alpha before the final coverage count. The other six
  finishes keep processed alpha and stay inside the selection.
- The editor harness checks twelve distinct bundled sample cards, tint reset,
  per-layer scale and color, undo, PNG output and saved project replay.
  The Project worker exercised all seven names with a local Rust host.
- The standalone Brave editor showed Circuit 08 at 3,543 × 2,480 px with a
  holographic bolt, liquid chrome numeral and unchanged red accents.
  The selection controls and seven new finishes were visible together.
- Run `node --import tsx tests/studio-proof.ts --detail --press` after verification
  to reproduce the comparison and full-size checks. Use **Open project** on
  `test-results/Circuit-08-materials.mdtf` for the editable 300 mm study.
  It adds stitched red accents. Undo walks through all seven finishes.
  The smaller `Circuit-08-materials.png` and `material-detail.png` are visual
  references at a separate test size, unsuitable for production handoff.

## Studio renderer

A new finish stores an explicit `lighting` object per layer. Its absence keeps
the Classic renderer. A Studio layer sets bit 7 on the V4 opcode and appends
the five scale and tint bytes followed by a little-endian light direction
in degrees (u16), relief, roughness and gold style (one byte each). A hidden
layer always uses opcode 0 with no material payload. Earlier builds reject a
Studio history. No automatic migration runs when opening old work.

Rust calculates a shared Euclidean distance field from mask boundary centers.
The two passes take linear time. Distances are rounded to eighths of a pixel.
The field takes two bytes per pixel plus one column of working space. Small
gaps surrounded by the same layer on both axes can be bridged on a separate
lighting mask, with up to one more byte per pixel. This visual heuristic uses
1.25 mm plus one raster sample, capped at 24 pixels. The original holes and
selection stay intact. A mixed design with Classic relief can also allocate
its two-byte chamfer field. A stroke-width estimate limits the bevel when the
selection spans multiple letters.

Studio uses soft light strips reflected across a curved profile, different
metal palettes, an iridescent spectrum, directional glitter facets, a soft
puff surface, a luminous inner rim, staggered embroidery with a satin border,
and multiscale wear, cracks and pigment textures. The direction control
changes simulated light. Only cracks and wear among the eleven visual
finishes reduce processed opacity. Mask removal remains a separate operation.

Run `npm run verify` and then
`node --import tsx tests/studio-proof.ts --detail --press`. The latter
creates local review files under `test-results/` and prints native then WASM
milliseconds. Reopen the examples with **Open project** and use Undo to
review the steps.

- `Circuit-08-Studio.mdtf` contains all eleven finishes, seven gold variations
  and a final three-layer composition. `Circuit-08-Studio-300mm.png` is the
  transparent full-size output. The test compares the native and WASM frames,
  decodes the PNG and checks RGBA, 3,543 × 2,480 px and 11,811 px/m on both axes.
- `Dahlia-Studio.mdtf` changes the petals. `dahlia-studio.png` and
  `dahlia-gold.png` are small-scale visual studies on a dark background.
- `Summit-Studio.mdtf` combines gold lettering, holographic accents and puff
  type. `summit-comparison.png` shows the original and a reduced preview.
  Check fine text and the distressed texture at actual pixels.
- `studio-pro-ink.png` has the same order as the Classic sheet. The regression
  check compares the Classic sheet's raw RGBA hash to a pre-change reference.
  The Studio gold options also match the native render route using a custom
  halftone through the isolated stdio fixture.

Local verification on Apple Silicon with Rust 1.85 and Node 22.23.3 covered
27 library tests, 18 binary tests, two ignored host fixtures and 54 Node
tests. The native TypeScript check and headless batch tests passed. Each
Studio finish matched a native Rust render byte for byte on a 5,315 × 5,906
frame at 300 ppi with a fully transparent center column. The connected mask
selected the left half. Every pixel to the right remained white. One run
took 0.72–2.05 s per native command including process start and pipe I/O and
1.21–3.44 s in Node WASM including copies. These are local observations
on a synthetic half-selected frame during other checks. They exclude PNG
encoding and do not establish browser latency or container memory use.

In Brave, the standalone Spanish editor opened Circuit 08 from Workspace.
Selecting object 2 and choosing Dorado, Estudio and Oro rosa changed only
the lightning bolt. The exact preview reported 3,543 × 2,480 px and 35.2%
alpha coverage. The seven gold samples and controls for strength, scale,
light angle, relief and roughness appeared in the effects panel.

## Live effects

- The initial Live `npm run verify` passed with 29 library tests, 18 binary tests,
  two host fixtures excluded from the unit count and 55 Node tests. The native
  TypeScript check and the independent batch suite also passed.
- The editor Live harness runs the built UI, its worker and the Rust HTTP
  handler via a disposable stdio fixture. It applied rose gold to object 2,
  liquid chrome to object 3 and embroidery to objects 1 and 4 on Circuit 08
  in one edit. One undo restored the previous width and empty stack. One redo
  restored all three. The requested 300 × 210 PNG matched the manual download
  byte for byte. Invalid indices, stale targets and an incompatible second
  layer left the design intact. Review refused the extended patch.
- A separate 300 mm study used the same numeric layer instructions without a
  size change. The editable project reopened identically. The Rust and WASM
  frames matched, as did decoded RGBA at 3,543 × 2,480 px. Local review files
  are `test-results/Circuit-08-Live.mdtf` and `Circuit-08-Live-300mm.png`.
- The offline Project worker accepted valid one-based SVG indices and rejected
  duplicate, out-of-range and conflicting selections. The Live state excludes
  original SVG labels, raw color samples and mask paths.

## Podman MCP verification

On 17 December 2026 the operator reported all four stdio suites passing on
the Mac with `./mcp/verify-live.sh` after the cleanup check was scoped to
each test run. The batch image was `localhost/romy-dtf-batch:0.2.0`
(`d323ecb1335d`). The tests used synthetic artwork and a disposable host.

- Review passed pairing, measurements, proposals, refusal and revocation.
- Live passed immediate edits, a three-layer request, an embroidery and
  rose gold mix, object bounds, reconnection and revocation. The test
  inspected the queued commands and declined them. The editor harness
  separately verified applying edits, undo, redo and exported pixels.
- Batch passed the fixed manifest, 300 × 150 px output and repeat request.
- Project passed scoped import, native dimensions, conflict and revocation.

Codex called the sample and Claude Code discovered it. The four transport
tests used the repository's stdio client. The [hosted run](#hosted-integration-on-mac) subsequently exercised Codex
against a real browser tab.

## Same-selection mixes

A Studio layer can carry an ordered `mix` of up to three distinct additional
finishes. Bit 6 on the V4 Studio opcode appends a count and four bytes per
addition (finish, strength, scale, gold style) after the lighting fields.
The engine reuses the mask and surface field. Puff also affects the shape
of metallic reflections. The color passes read the preceding RGB result.
Wear and cracks act on opacity independently of the color order. The top
active layer still wins across overlapping masks.

The following local checks ran on 17 December 2026 after adding mixes.

- `npm run verify` passed 30 Rust library, 18 Rust binary and 57 Node tests.
  The two ignored Rust fixtures ran through the editor integration tests.
  The Classic and unmixed Studio contact sheets kept their reference hashes.
  `npm run check:native` and `npm run test:batch` also passed.
- The editor harness checked both languages, selection isolation, strength
  zero, order, the three-addition limit, removal, clear, undo, project
  round-trip and exact PNG pixels. The Project worker exercised retention,
  replacement, invalid patches and clearing. A Live edit applied rose gold
  with glitter and puff to the bolt while editing two other layers. Undo,
  redo and manual versus requested PNG equality passed. This used the Rust
  service fixture. The [Podman run](#podman-mcp-verification) covered transport.
- `node --import tsx tests/studio-proof.ts --detail --mix-press` reproduced
  six combinations in native Rust and WASM. Read
  `test-results/Circuit-08-mixes.png` across each row. The first row shows
  Gold with Glitter, Chrome with Holographic and Gold with Puff 3D. The
  second shows Chrome with Neon Glow, Gold with Embroidery and Gold with
  Cracked Ink. `Circuit-08-Mix.mdtf` in the same folder opens with the
  three-layer study. Undo steps through the six examples. The decoded
  `Circuit-08-Mix-300mm.png` matched the full render at 3,543 × 2,480 px,
  11,811 pixels per metre on both axes.
- A separate 450 × 500 mm synthetic test at 300 ppi combined Gold, Puff 3D,
  Glitter and Holographic. Native and WASM output matched byte for byte
  at 5,315 × 5,906 px. A one-pixel transparent barrier stayed clear and
  the unselected region was unchanged. This measures software output only.

## Merged baseline

On 17 December 2026, `ddf25a9` passed `npm run verify` (48 Rust tests,
two service fixtures excluded from the unit count, 57 Node tests and the
editor harness), `npm run check:native` and `npm run test:batch`. The detail
and full-press checks in `tests/studio-proof.ts --detail --mix-press`
confirmed native and WASM parity for the six mixes and the 450 × 500 mm
fixture.

## Hosted integration on Mac

On 17 December 2026 the operator ran [`npm run test:integrated`](../../CONTRIBUTING.md#hosted-integration-on-macos)
on Apple Silicon with rootless Podman and Chromium 148.0.7778.96. The
editor was at `ddf25a9` with the local test changes on
`codex/r08-integrated-checks`. The app image ID began with `b902af7675e7`.
The operator reported the following results from the disposable installation.

- All 1,715 native and WASM render commands matched byte for byte. All 15
  paired SVG and PNG exports produced identical files, including rotated
  PNG inputs. The offline browser suites reported no external requests
  or console errors.
- A 450 × 500 mm design with transparency and 35 LPI cleanup survived save
  and reopen. Browser export at 300 ppi passed dimensions, density and
  cancellation followed by retry. This full-size run used the editor.
- [Workspace recovery](r04-library.md#hosted-recovery-on-mac) passed after
  replacing the container. Ten forced stops during saves each preserved
  the complete previous revision.
- Codex Live selected object 2 in Circuit 08, set the width to 25.4 mm and
  applied Rose gold with Glitter and Puff 3D. Undo and redo restored the
  expected layer states. The Live PNG matched the manual download byte for
  byte at 300 × 210 px and 11,811 pixels per metre on both axes.
- [Codex Project](r045-project-automation.md#hosted-project-workflow) imported
  and edited a staged SVG with the tab closed. Reopening and revocation passed.
  Both Codex tests used temporary profiles and synthetic artwork.

The first run exposed a stale request size in `tests/backend.ts`. Studio
mixes increased the maximum program size. The test now sizes a full layer
with the encoder and sends a declared length one byte over the limit.
The corrected run returned HTTP 413. The server and render limits were unchanged.

## Open checks

- Review actual artwork on light and dark backgrounds, especially gradients,
  low-opacity edges and fine text. Verify on a supplier proof before making
  claims about printing. These are color simulations without metallic ink.
- Layers have fixed creation order. Reordering applies within each mix.
  General layer blend modes and automatic variants remain out of scope.

## Selection placement

- Safari, standalone build, Circuit 08. Opening Effects displayed all four
  thumbnails above the finishes without scrolling. Clicking the bolt activated
  Object 2 and its mask. Gold retained that target and hid the mask.
- The editor test uses five identical red shapes. It checks the initial
  whole-artwork scope, paging, an isolated gold finish on shape five, and
  choosing shape two from the list on a new layer. SVGs over 262,144 normalized
  string units use the list alone to bound thumbnail work.
