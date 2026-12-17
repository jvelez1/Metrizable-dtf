# R06 · Named variants and comparison

**17 December 2026 · Local and hosted checks passed.** See the
[workflow](../guide.md#compare-variants) and [Project permissions](../../mcp/README.md#project-access).

## Checked locally

- `npm run verify` passed. Rust ran 48 tests with two host fixtures excluded from
  direct execution. The Node runner passed 57 tests, followed by the editor,
  library, automation, launcher and Studio checks.
- In the DOM harness, file mode and a native SQLite test host both exercised
  named copies, different print widths, the shared background, independent
  undo and selection for export. The chosen PNG matched its earlier bytes.
  The SQLite case also replaced a saved recipe, checked shared artwork identity
  and refused a switch and download after a concurrent rename.
- The Project worker and native host required a separate creation grant,
  rejected stale and out-of-scope requests and edited a copy independently.
  These checks used a test transport.
- `npm run check:native` and `npm run test:batch` passed, including the
  450 × 500 mm output and its rotation.

## Hosted integration on Mac

The operator confirmed that `npm run test:integrated` passed on the Mac.
The hosted suite covers the following scenarios with disposable test data.

1. The isolated Project transport creates a copy with a distinct ID and
   the same output dimensions.
2. With the editor closed, Codex creates Copper from the approved design
   and edits the copy. Reopening the original shows 50.8 mm.
3. On Paper, the two canvas widths have a 2:1 ratio. Reviewing Copper and
   choosing Download PNG produces a 300 × 150 PNG. The editor restores
   Copper at 25.4 mm after reload.
4. Revocation blocks subsequent Project calls.

Draft comparisons are for visual review. Physical transfer quality is unverified.
