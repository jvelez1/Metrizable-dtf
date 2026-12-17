# R04.5 · Project automation

17 December 2026 · Local branch `codex/r045-project-automation` with the R03 and R04
changes. The hosted Codex workflow passed. See the remaining Mac checks below.
Original editor SHA-256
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

## Podman follow-up

The operator's [17 December MCP run](r07-r08-studio.md#podman-mcp-verification)
passed the Project stdio suite with the official rmcp adapter, including
scoped import, native dimensions, stale revision refusal and revocation.

## Hosted Project workflow

In the [17 December Mac run](r07-r08-studio.md#hosted-integration-on-mac),
the editor staged `Approved.svg` for one empty project. After the tab closed,
Codex found only the granted collection, imported the staged file and
applied Chrome at 50.8 mm. Inspection reported 600 × 300 px. Reopening
kept Circuit 08 active and the imported design showed the new width.
Revoking access in Workspace made the next search return `not_authorized`.

## Pending on Mac

Before general acceptance, verify revocation with the Finder launcher,
attempt direct access to a different project through the hosted client
and inspect the narrow layout in English and Spanish. The integrated run
used a disposable launch script and an English 1440 × 900 viewport.
