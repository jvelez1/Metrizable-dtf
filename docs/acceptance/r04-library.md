# R04 · Persistent Workspace

17 December 2026 · Local branch `codex/r04-library` based on `550f6cd` and the
approved R03 layout. Tested editor SHA-256
`7521caf2abe6adc463d1d1d4ac67ca37e290baaca372b0547fcbaf5883e4d80e`.

## What is durable

One Rust service owns `/data/workspace.sqlite3` on the existing named volume.
Designs reference immutable artwork blobs. The editable header and checksum
belong to each design, including its cursor and redo steps. Duplicates share
the asset and have independent histories. Thumbnails can be regenerated from
validated documents. The client requests visible thumbnails serially, discards
inactive full documents and cancels preview work on return to the editor.

The initial catalog imports a copy of the previous `current.mdtf` in a transaction
and verifies the reconstructed bytes before committing schema version 1. The
previous file remains untouched. A future schema is refused. Migration preserves
unreadable project bytes for the recovery workflow. The editor still validates
MDTF checksums, source content and settings. The Rust host checks framing and
immutable source identity on scoped updates.

The native binary uses the platform SQLite library through a small Rust binding.
The image build installs the Debian development package, then copies the shared
library into the runtime. No SQL service or changes to the WASM engine are required.
Originals are inside the database for a single transaction and backup boundary.
No project or asset paths come from the client.

The service serializes writes against one revision. Opening another design changes
the active row. A stale tab cannot silently redirect an edit to a copy with
identical bytes. A stale switch requires a reload. Existing editor authorization
covers the library endpoints. The MCP adapter has no catalog permissions.
The browser pauses editor sharing while browsing. File mode remains temporary.

## Local verification

- `npm run verify` passed. Rust 37 passed with two fixture entry points ignored by
  the unit runner. Native and WASM builds, both TypeScript projects, Svelte, the
  editor build, 45 Node tests, the DOM editor harness, MCP Review and Live,
  library integration and the simulated launcher checks passed.
- `npm run check:native` and `npm run test:batch` passed. Full press tests covered
  both orientations and the pixel limit.
- `node --import tsx tests/library.ts --restart` is part of verification. It
  starts disposable native hosts over stdio through the HTTP parser and runs the
  built UI in a DOM harness. It migrated the first-release v1 fixture, kept the
  old file identical, advanced its cursor from 5 to 6 and reopened it. A separate
  run saved Summit at 165 mm and an imported SVG at 127 mm with redo to 138 mm.
  Its duplicate was edited to 201 mm, moved and trashed. A fresh process in
  another directory opened a stopped database backup, restored the favorite,
  project names and trash, and checked independent edits and original SVG bytes.
- Rust tests also cover stale requests, failed transactions, binary sources,
  unknown schema versions and restoration of the pre-migration file into a fresh
  directory. The simulated service tests reject a switch to an identical copy
  after a stale revision.

## Hosted recovery on Mac

Accepted on 17 December 2026 in the [integrated Mac run](r07-r08-studio.md#hosted-integration-on-mac)
on `ddf25a9` with the updated test harness. Chromium and Podman used temporary
credentials and separate test volumes. After container replacement the active
design and a favorite matched the saved bytes. Redo on the favorite left
the second design unchanged. The old key was refused and the new link worked.

All ten forced stops during large saves kept the previous complete project.
A portable backup opened in a second installation and in file mode. The
suite also covered concurrent tabs, a lost save response, recovery from a
damaged project and a project saved by the first release. See the
[backup steps](../guide.md#workspace) before upgrading an installation.
