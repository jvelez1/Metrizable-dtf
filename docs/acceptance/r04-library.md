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

## Pending before acceptance on Mac

Podman socket access was denied by the sandbox. Chromium stopped before opening
a page because the macOS Mach port registration was denied. Real browser layout,
the Linux images, replacement and forced-stop recovery remain unverified on this
revision. No personal volume, running app or launch key was used.

From the checkout on the Mac with the existing rootless Podman machine running,
Node 22 and Playwright installed, use a disposable image and the isolated tests.
The hosted suite needs port 8080 free. The local bundle must be built first for
the file-mode checks.

```sh
podman --connection podman-machine-default build -t localhost/romy-dtf-r04-test .
npm run test:browser
PODMAN_IMAGE=localhost/romy-dtf-r04-test node --import tsx tests/persistence.ts
```

The persistence suite uses separate test volumes and keys. Its library case
replaces a container, verifies the active document and a favorite byte-for-byte,
then exercises redo and checks the other design again. Complete these checks
before upgrading the installed editor. See the [backup steps](../guide.md#workspace).
