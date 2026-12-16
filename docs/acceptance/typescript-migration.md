# TypeScript migration and the native compiler

Branch `claude/typescript-native-migration`. The repository had no first-party
JavaScript left to maintain after this change, and the native Go-based
compiler runs beside the stable one.

## What moved

Fourteen files, all renamed with `git mv` so history follows them.

| Before | After |
| --- | --- |
| `tests/png-fixture.mjs` | `tests/png-fixture.mts` |
| `tests/mcp-host.mjs` | `tests/mcp-host.ts` |
| `tests/editor.mjs` | `tests/editor.ts` |
| `tests/backend.mjs` | `tests/backend.ts` |
| `tests/persistence.mjs` | `tests/persistence.ts` |
| `tests/browser.mjs` | `tests/browser.ts` |
| `tests/artwork.mjs` | `tests/artwork.ts` |
| `tests/project.mjs` | `tests/project.ts` |
| `mcp/test.mjs` | `mcp/test.ts` |
| `mcp/clients.mjs` | `mcp/clients.ts` |
| `mcp/live-test.mjs` | `mcp/live-test.ts` |
| `mcp/batch/test.mjs` | `mcp/batch/test.ts` |
| `mcp/batch/run.mjs` | `mcp/batch/run.mts` |
| `scripts/bluenoise.mjs` | `scripts/bluenoise.ts` |

`git ls-files` now matches no `.js`, `.mjs` or `.cjs` file.

Two files keep the `.mts` extension rather than `.ts`. `png-fixture.mts` is
imported as `./png-fixture.mjs` from several tests, and `run.mts` is spawned
by the Rust launcher as `mcp/batch/run.mjs`. In both cases `tsx` resolves the
`.mjs` specifier to the `.mts` file, so nothing else had to change.

New: `tests/support.ts`, which loads the engine and builds a `Source` once for
every test that needs them. It checks the WebAssembly exports at runtime with
`assert`, which is what let the per-test `as unknown as Engine` casts go.

## The Rust launcher

`mcp/src/batch.rs` spawns `node --import tsx mcp/batch/run.mjs`. That line is
unchanged, and no Rust was edited. The contract was verified directly:

```
node --import tsx mcp/batch/run.mjs <args>   exit 3   (ran, refused the manifest)
node --import tsx mcp/batch/nope.mjs         exit 1   (ERR_MODULE_NOT_FOUND)
```

`mcp/batch/test.ts` spawns the native binary, which spawns that same path, so
a future rename that breaks the resolution fails the test suite.

Four Rust references to the renamed scripts were updated with the owner's
approval: `engine/src/lib.rs:112` and `engine/src/main.rs` at lines 316, 319
and 336. All four are comments or `#[ignore]` reason strings; no Rust logic
changed. `mcp/src/batch.rs:63` still spawns `mcp/batch/run.mjs`, which is
correct and deliberate.

## Compiler configuration

`tsconfig.base.json` holds what every project shares. `tsconfig.json` covers
the browser application and `vite.config.ts` and is what `svelte-check`
reads; `tsconfig.node.json` covers `tests/`, `scripts/` and `mcp/`. A single
project was not possible: the application needs `vite/client` and the Node
tools need `@types/node`, and `svelte-check` takes one project.

Beyond `strict`, both projects run `noUnusedLocals`, `noUnusedParameters`,
`noImplicitOverride`, `noFallthroughCasesInSwitch`, `isolatedModules` and
`verbatimModuleSyntax`.

Two options were evaluated separately and are **off**:

- `noUncheckedIndexedAccess`: 73 errors in the application project, 217 in
  the Node project, concentrated in `src/css.ts` and `src/files.ts`. Clearing
  them means either non-null assertions, which is the unsafety the option
  exists to prevent, or restructuring parsing and geometry code that decides
  production output. Not worth changing the renderer for.
- `exactOptionalPropertyTypes`: 8 errors, and fixing them required edits
  inside `src/recipes.ts` and `src/render.worker.ts`. Those edits changed
  `dist/index.html` from sha256 `037961dc…` to `da416af7…`. A type option
  that changes the shipped bundle is not a free win, so it was reverted.

One production type changed, in `src/checks.ts`: `checks()` now takes
`Pick<Outputs, 'w' | 'h' | 'visible' | 'partial'>` instead of a whole
`Outputs`, so the headless runner no longer has to invent the fields it does
not have. Type-only; the bundle stayed byte-identical.

## Compilers

`typescript` moved from 5.9.3 to **6.0.3**, the last JavaScript-based release
and the newest version `svelte-check@4.8.1` accepts
(`typescript: ^5.0.0 || ^6.0.0 || ^7.1.0`).

**TypeScript 7.0.2**, the stable native Go compiler, is installed as
`@typescript/native`, the alias `svelte-check` looks for. It is not the
mandatory compiler. TypeScript 7 publishes no `main` or `types` and no
classic `ts.*` API, so a tool like `svelte-check` cannot load it the way it
loads 6; it is a command-line compiler here, nothing more.

Diagnostic parity was measured, not assumed. Three errors were injected into
`src/model.ts` and two into `tests/support.ts`, both projects were compiled
with 6.0.3 and with 7.0.2, and the sorted output was diffed: **identical**.

Failure propagation was checked by putting a single error in one place at a
time and recording each command's exit status:

| Error in | `check` | `typecheck` | `typecheck:native` | `check:native` |
| --- | --- | --- | --- | --- |
| a test file | 2 | 2 | 1 | 1 |
| a `.svelte` file | 1 | 0 | 0 | 1 |
| an application `.ts` file | 1 | 2 | 1 | 1 |
| nothing | 0 | 0 | 0 | 0 |

`typecheck` passing on a Svelte-only error is correct: `tsc` cannot resolve
`.svelte` imports, which is why `svelte-check` exists. `check` and
`check:native` each catch all three.

Both packages install a binary named `tsc`, so `node_modules/.bin/tsc` is
whichever npm linked last — currently the native one. Every npm script names
the path of the compiler it means so neither can silently run the other.

`package-lock.json` records all twenty platform packages, including
`@typescript/typescript-linux-arm64`, so `npm ci` resolves the right binary
inside Podman on Apple Silicon. npm filters by `os`/`cpu`, so only the host's
binary is downloaded.

### TypeScript 7.1 and content mappers

`svelte-check --tsgo` with 7.1.1-rc and `@sveltejs/ts-content-mapper` works:
all 4,971 files checked through the mapper, 0 errors. It is **not adopted**
because 7.1 has reached only `7.1.1-rc`, and because `contentMappers` in
`tsconfig.json` then makes a plain `tsc -p tsconfig.json` fail with
`TS18068: Content mappers require the '--runExternalCode' command line flag`.
Revisit when 7.1 is stable.

With 7.0.2, `svelte-check --tsgo` falls back to the generated-source backend
and reported the same Svelte diagnostics as the default path in every case
tried, including three simultaneous errors in three different components.

## Benchmarks

Apple Silicon, Node 22.23.3, same worktree, measured back to back in one
session by reinstalling each dependency set. Median of five `real` seconds.

| | before, 5.9.3 | after, 6.0.3 | after, native 7.0.2 |
| --- | --- | --- | --- |
| `svelte-check` | 1.90 | 1.92 | 0.85 (`--tsgo`) |
| `tsc -p tsconfig.json` | 0.45 | 0.47 | 0.08 |
| `tsc -p tsconfig.node.json` | — | 0.69 | 0.10 |
| `npm run typecheck` | — | 1.48 | 0.30 |
| `npm run check` | 1.70 | 3.22 | 1.01 |

`npm run check` before this change ran `svelte-check` alone and type checked
no test, script or MCP file. The 1.70 → 3.22 s is the cost of checking a body
of code that was not checked at all; `check:native` does the larger job in
1.01 s.

| | before | after |
| --- | --- | --- |
| cold `vite build` | 3.35 s | 2.82 s |
| warm `vite build` | 2.97 s | 3.08 s |
| `npm test` | 6.35 s | 6.07 s |
| `dist/index.html` | 3,940,694 bytes | 3,940,694 bytes |

Build and test durations are unchanged within run-to-run variation. The
bundle is byte-identical: sha256
`037961dc775ab3d0464c3a70015f305057c76df2364fa0870243a84bab4f7aab`.

Peak resident set size:

| | before, 5.9.3 | after, 6.0.3 | after, native 7.0.2 |
| --- | --- | --- | --- |
| `svelte-check` | 511 MB | 537 MB | 271 MB (`--tsgo`) |
| `tsc -p tsconfig.json` | 240 MB | 244 MB | 122 MB |
| `tsc -p tsconfig.node.json` | — | 288 MB | 205 MB |

Container images, each built under its own tag:

| Image | before | after |
| --- | --- | --- |
| application | 104 MB | 105 MB |
| MCP probe | 105 MB | 105 MB |
| headless batch | 397 MB | 398 MB |

The batch image first came out at 427 MB: it keeps `node_modules` because it
runs the runner through `tsx`, so `npm ci --include=dev` brought the native
compiler and its 26 MB platform binary along for nothing. Its `Containerfile`
now removes `@typescript` after the install.

## Tests

Run on the migrated branch. Nothing expected was changed to make a run pass.

**Passed**

- Rust unit tests, 28 passed, 0 failed, 2 ignored. Run in the engine stage of
  the root Containerfile with `--no-cache`, because this machine has no Rust
  toolchain.
- `npm run check`: `svelte-check` 4,971 files 0 errors, both `tsc` projects
  clean.
- `npm run check:native` and `npm run typecheck:native`, both clean.
- `npm test`: 44 unit tests, plus the DOM harness.
- `npm run test:browser`: `tests/browser.ts`, `tests/artwork.ts` and
  `tests/project.ts`, all PASS on Chromium 148.0.7778.96.
- `mcp/batch/test.ts`, run inside a disposable container against the real
  native binary, which also exercises the `mcp/batch/run.mjs` spawn path.
- `mcp/test.ts` against an isolated probe image: rmcp probe 0.2.0, isolated
  sample, errors, 64 KiB limit, clean stdout, EOF and restart.
- `mcp/clients.ts`: Codex app-server and Claude Code both discovered and
  called `romy_dtf_sample`, with disposable client homes.
- The MCP editor integration, `node --import tsx tests/editor.ts --share`,
  run in a disposable `rust:1.85.0-bookworm` container with Node 22.23.3:
  pairing, edit approval, revision, native render, identical manual and
  requested PNG, undo, redo, revocation.
- The root Containerfile builds end to end, bundle 3,940.69 kB as before.
- `scripts/bluenoise.ts` reproduces `engine/src/bluenoise.bin` byte for byte,
  sha256 `ae6e718af79c23d1980beb505ef0e70642270fe1c1887c35ed9884d684e194ac`.

**Blocked**, all type checked but not executed. This machine has no Rust
toolchain, and these three start the native binary from a local `cargo build`
rather than from an image:

- `npm run verify` (`scripts/build.sh`), whose Rust, check, build and test
  steps and whose MCP editor integration were each run separately
- `tests/backend.ts`, the manual acceptance script of `docs/acceptance/issue-5.md`
- `tests/persistence.ts`, the manual acceptance script of `docs/acceptance/issue-6.md`
- `mcp/verify-live.sh` and `mcp/live-test.ts`, which need the live editor image

**Failed**: none.

## Output comparison

The full suite was run twice on the unmigrated code first, to learn which
artifacts are deterministic. 29 of the 34 files in `test-results/` are
byte-stable; five UI screenshots differ between two runs of unchanged code:
`issue-20-review.png`, `issue-25-es.png`, `issue-3-Ink-Processed.png`,
`issue-3-Paper-Split.png` and `issue-3-Transparent-Original.png`.

After the migration, all 29 deterministic artifacts are byte-identical to the
baseline, and only those same five differ. `test-results/export.png` is
unchanged at sha256
`3e4f97d6eaf6a74691dc98aca23551f50ff3eee4e0b6bd672cf2ee4562fa6655`.

## Dependencies

| Change | Package |
| --- | --- |
| updated | `typescript` 5.9.3 → 6.0.3 |
| added | `@typescript/native`, an alias for `typescript@7.0.2` |
| added | `@types/pngjs`, because `pngjs` ships no types |
| removed | none |

## Known limitations

- `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are off, for
  the reasons above. Turning either on is a change to production code.
- TypeScript 7 is an optional parallel check, not the compiler the build
  depends on. It cannot be, while `svelte-check` needs the classic API that
  7.0 does not publish.
- `tsc -p tsconfig.json` cannot resolve `.svelte` imports on its own; the
  application's components are checked by `svelte-check`, as before.

## Review corrections

Codex reviewed `79a8d8a` and found two defects, both introduced by the
migration and both confirmed here before fixing.

**Waits that passed on a missing button.** Nine places were rewritten as
`!button(x)?.disabled`. When the button is absent that is `!undefined`, which
is `true`, so the wait returned at once and the step after it ran against a
UI that had never reached the state being waited for. On `main` the same
checks were written `button(x) && !button(x).disabled` in `mcp-host.mjs`, and
`!button(x).disabled` in `editor.mjs`, which threw if the button was missing.
Both forms failed loudly; the optional chain made them silent.

All nine now read `button(x)?.disabled === false`: seven `Export PNG` checks
in `tests/editor.ts` and two `Apply and save` checks in `tests/mcp-host.ts`.
With the old expression restored, the integration dies with
`TypeError: Cannot read properties of null (reading '_location')`; with the
correction it passes. The seven `editor.ts` sites run in plain `npm test` and
pass, so the buttons really are present and enabled there.

**Generated files committed.** Eleven files under `.svelte-check/`, the
generated-source output of `svelte-check --tsgo`, were picked up by a
`git add -A` during the native compiler evaluation. They are untracked now
and `.svelte-check/` is in `.gitignore`. `.containerignore` excludes
everything by default, so no container ever saw them.

**The regression can no longer return quietly.** `scripts/build.sh` now ends
with `node --import tsx tests/editor.ts --share`, so `npm run verify` covers
the MCP editor integration. It stays out of `npm test`, which the editor
image runs without a Rust toolchain, because the fixture starts the host
through `cargo test --no-run`.
