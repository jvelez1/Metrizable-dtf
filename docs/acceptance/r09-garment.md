# R09 · Garment Studio

**17 December 2026.** Software checks passed on the operator’s Mac. Garment measurements remain open.
See the [operator guide](../guide.md#garment-studio).

## Scope

The three garments use six AI-generated neutral cotton references bundled
as local 1254 × 1254 WebP images. Each of the T-shirt, sweatshirt and hoodie
has a front and back. Sizes XS through XXL are illustrative, with separate
flat chest, front and back measurements. The templates do not represent a
manufacturer or a validated size chart.

The Rust preview maps millimeters to each reference panel and rotates the
wearer's sleeve frames in physical space. Hem offsets are measured upwards.
The output compensates for unequal template scales so a circle remains round.
Local light and displacement approximate fabric relief. The nominal press
check uses the full canvas. Configurable margins remain in R05.

Each zone can repeat the editor design or hold an independent copy of a
Workspace design or a local file. Rust dyes the plate once and composites
each visible zone in fixed order using the original lightness map. Changing
selection preserves the mockup. Zone PNGs use the regular export worker.

### Project storage

Files with extra artwork set the high bit of the MDTF1 metadata length.
The low 31 bits retain the 1 MiB JSON limit. After the primary source come
flat, individually checksummed single-snapshot documents, their lengths in
the metadata, a four-byte big-endian primary source length and the normal
SHA-256 footer. Area references use the embedded document digest. The
catalog keeps the primary source immutable and the attachment section with
the design-specific footer. The complete file stays within 36 MiB. Older
readers reject the flagged length. A single-source file keeps the old
framing. A nested garment or missing reference fails validation.

## Evidence

- Rust tests cover collar and hem anchors, left and right sleeve transforms,
  pocket and folded hood warnings, independent fit and orientation warnings,
  transparent-edge sampling and rejection of truncated input.
- Portable project tests cover the first front-only format and all 18 model
  and size combinations, restoring the six positions, rejecting invalid
  settings and keeping garment data out of print commands and shared recipes.
- The editor harness exercises the inline worker with a synthetic grey surface,
  changes size and color, tests offset warnings, recovery and undo, and compares
  production PNG bytes before and after placement.
- The editor harness checks all three models, six sizes, two independent
  sleeve widths, both hems and the pocket. Visual review of engine renders
  covered all 18 garment and zone combinations with the Summit artwork.
- A manual check of the first front-only version in Brave on the Spanish standalone editor used Summit at
  280 × 320 mm and 80 mm below the collar. Changing black to burgundy, showing
  guides and moving the center 170 mm right triggered panel and seam warnings
  while retaining the press fit. Reset and size L restored centered placement.
  The side panel was checked again after correcting a shared style collision.

- The mixed-design harness selected Dalia for the 53 mm sleeve, exported
  a 626 × 728 transparent PNG and kept Summit at 280 mm byte-identical.
  It also checked selection, removal, reopening and undo. The same harness
  with `--garment --share` read the saved independent copy back from a
  disposable native SQLite catalog. File tests cover reuse across areas,
  integrity checks and discarding an undone branch.
- Visual review of the composed T-shirt used Low Tide on the chest,
  Circuit 08 on the sleeve and rear hem, Dalia on the front hem and
  Summit on the back. This checks appearance only.

### Local MCP checks

- The isolated editor harness with `--garment --live` drives the native Rust
  bridge with the built editor, a synthetic fabric surface and a fixed PNG
  for the browser thumbnail encoder. A black XL hoodie opens automatically.
  Adding a 53 mm sleeve gives the same 626 px wide PNG through both export
  paths. The harness covers stale requests, preview consent and withdrawal,
  oversized output refusal, removal, undo and an uncommitted manual change.
- A separate Project write assigns a different design to the sleeve. The
  draft stays in place until cancelled. Live then exports the copied 41 mm
  print, identical to the manual PNG. The Project harness also exercises
  denied source IDs, reusing a copy, read-only access and service restart.
- These tests use the in-process command handlers and a disposable native
  host. They bypass the rmcp adapter and container launchers.

### Integrated run on the operator’s Mac

On 17 December 2026 the operator reported these results from
`npm run test:integrated` with Chromium 148.0.7778.96 and disposable
Podman image `localhost/romy-check-es6a9i6e:app` (ID prefix `f90068c06a9e`).

- Playwright checked placement, mixed designs, sleeve orientation, hood and
  pocket warnings, mockup isolation, recovery, undo and a 390 px viewport.
  The production PNG stayed byte-identical after applying the placement.
- Codex Live opened an XL hoodie, reused the front artwork on the left sleeve
  at 50.8 mm and exported a 600 px wide PNG identical to the manual download.
  Codex Project passed import and editing with the tab closed, variant
  comparison, reopening and revocation.
- All 1,715 native and WebAssembly render comparisons matched. All 15 export
  pairs matched, including alpha and density. The 450 × 500 mm export, cancel
  and retry, offline use and persistence across container replacement passed.

## Outstanding

For R09, compare one actual garment model in two sizes with the templates.
Record the flat measurements, collar gap, side clearance and press margins
with a 280 mm print placed 80 mm below the collar. Check light and dark
garments. Treat other model and size combinations as illustrative.
R10 covers the physical transfer and pressed result.
