# R04.5 · Project automation

17 December 2026 · Local branch `codex/r045-project-automation` with the R03 and R04
changes. Hosted acceptance remains open. Editor SHA-256
`312d275f352c8d2f532ccd360626226fcc8e674b451ac6d3cd47043f024d8937`.

## Authorization and data flow

The hosted operator grants one collection for one hour, read only by default.
[Project setup](../../mcp/README.md#project-access) describes scope, staging,
provider exposure and revocation without a tab. Each service process starts
without a grant. A second grant requires revoking the first. The credential
is independent of the launch key, Review and Live. All project clients on
the same installation share the grant. Use this only with trusted clients.

The local adapter image is part of the trusted computing base. It reads a
scoped document, checks its checksum and settings, uses the editor history
functions and asks the Rust binary for a header-only output plan. It never
passes document bytes to the model. The server checks authorization, project
membership, trash, grant ID, revision, framing and original asset equality
again on save. It trusts the packaged worker to validate the editable header
and digest, just as the editor validates its own documents. New imports
consume only the bytes staged by the operator. They leave the active row alone.

The browser polls the owner endpoint and can follow consecutive project
writes if the active ID and original still match and the local draft is clean.
A conflict may still require a reload. The same 100-step history and redo
rules apply as in manual editing. No project preview, delete or export tool
is included. Pixel and physical print checks remain separate.

## Passed locally

- `npm run verify` passed with 38 Rust tests, two ignored fixture entry points,
  45 Node tests, both builds, type checks, DOM and native service integrations,
  the simulated launcher and the project worker. Synthetic files only.
- `tests/automation.ts` used the real native HTTP parser over stdio and a
  disposable SQLite library. It checked credential separation, scoped reads,
  denied writes, grant replacement, single-use import, rejected paths and
  invalid settings, original integrity, stale requests, trash, undo and redo,
  revocation between read and commit, restart and recovery with no browser.
  A 25.4 × 12.7 mm SVG produced a 300 × 150 px plan at 300 ppi. Increasing
  width to 50.8 mm produced 600 × 300 px. Rust also tested expiry.
- `tests/library.ts --restart` exercised the built editor in the DOM harness,
  both sharing modes, staging a file, a width change from 127 to 129 mm,
  undo reflected in the canvas, revocation and the original backup/redo test.
- `npm run check:native` and `npm run test:batch` passed, including both
  full-press orientations. Shell syntax checks passed for changed launchers.

## Pending on Mac

- Build the official rmcp adapter and runner and run `./mcp/verify-live.sh`.
  It now includes a disposable project connection over stdio. The sandbox
  denied the Podman connection and the local offline Cargo cache lacked
  serde_json. The worker tests bypass the rmcp process boundary.
- Run `npm run test:browser` and the [R04 hosted checks](r04-library.md).
  Chromium was denied a Mach bootstrap port before any browser assertion.
- Exercise a real client with synthetic data. Stage an SVG or PNG, close
  the tab, import, edit and reopen. Check revocation from the Mac launcher,
  verify other projects remain inaccessible and check the narrow layout
  in both languages. Do not mark the milestone accepted before these checks.
