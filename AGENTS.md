# Working on RomyDTF

RomyDTF is a local, offline-first editor that prepares one artwork file at a
time. Read [the plan](docs/planning/README.md) for scope and [acceptance records](docs/acceptance/README.md)
for what has been accepted so far.

## Which language owns what

**Rust owns** computational geometry, the production algorithms, image
processing, native rendering and the MCP server. Anything that decides an
output pixel lives in `engine/` or `mcp/`. The browser and the headless
runner call the same Rust code, as WebAssembly in the browser and as the
native binary everywhere else, so one source decides the result.

**TypeScript owns** the browser UI and interaction, orchestration, web
integrations and the JavaScript-ecosystem tests under `tests/`, `scripts/`
and `mcp/`.

Do not reimplement a Rust production algorithm in TypeScript. If the editor
needs a number the engine already computes, ask the engine for it. The few
TypeScript functions that mirror engine behaviour, such as `finest()` in
`src/model.ts`, exist to describe a result to the operator, not to produce
one, and they are checked against the engine by the tests.

Keep the editor local-first and offline-first. No first-party source may
reach the network at runtime, and the standalone `dist/index.html` must keep
working from a `file:` URL.

## TypeScript

Every manually maintained file in the JavaScript ecosystem is strict
TypeScript. There are no first-party `.js`, `.mjs` or `.cjs` files, and new
ones should not be added.

- `tsconfig.base.json` holds the options every project shares.
- `tsconfig.json` covers the browser application and `vite.config.ts`. This
  is the project `svelte-check` reads.
- `tsconfig.node.json` covers `tests/`, `scripts/` and `mcp/`.

Both projects run `strict`, plus `noUnusedLocals`, `noUnusedParameters`,
`noImplicitOverride` and `noFallthroughCasesInSwitch`.
`noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are deliberately
off; [the migration record](docs/acceptance/typescript-migration.md) says why.

Write `unknown` and narrow it rather than `any`. Avoid `as`, `!`,
`@ts-ignore` and `@ts-nocheck`. Where a boundary is genuinely untyped, such
as a WebAssembly export or a JSON protocol reply, name the shape once in a
helper and check what can be checked at runtime, as `tests/support.ts` does
for the engine. Keep the runtime validation that already exists: a type is
not a substitute for `check()` refusing a bad project.

Reuse the domain types in `src/model.ts` instead of redeclaring them.

Generated JavaScript stays out of the repository. `dist/` and
`src/engine.wasm` are build outputs and are ignored.

## Commands

| Command | What it does |
| --- | --- |
| `npm run check` | `svelte-check`, then both TypeScript projects |
| `npm run typecheck` | both TypeScript projects, nothing else |
| `npm run typecheck:native` | the same two projects on the native Go compiler |
| `npm run check:native` | `svelte-check --tsgo`, then `typecheck:native` |
| `npm test` | unit tests and the DOM harness, with no Rust toolchain needed |
| `npm run test:browser` | Playwright acceptance including Garment Studio |
| `npm run test:batch` | the headless batch runner |
| `npm run test:mcp` | the MCP probe image and both clients |
| `npm run build` | the single-file bundle |
| `npm run verify` | Rust tests and binaries, `check`, `build`, `test`, and the MCP editor integration |

`typescript` is the stable compiler the build depends on.
`@typescript/native` is an alias for the native Go compiler and is used only
by the two `:native` commands. Both packages install a binary called `tsc`,
so `node_modules/.bin/tsc` is whichever npm linked last: the npm scripts name
the path of the compiler they mean, and so should you.

Everything runs through `tsx`, so imports stay extensionless as they are
elsewhere in the repository.

## Things that are easy to break

- `mcp/src/batch.rs` spawns `mcp/batch/run.mjs`. The file on disk is
  `run.mts`; `tsx` resolves the specifier. Renaming it breaks the headless
  runner, so `mcp/batch/test.ts` spawns the same path the launcher does.
- Container build contexts are deliberately minimal. A new first-party file
  that a container needs must be added to `.containerignore` and to the
  relevant `Containerfile`, or it is silently absent.
- The batch image keeps `node_modules` because it runs `tsx`, so its
  `Containerfile` removes the native compiler after `npm ci`.
- `tests/editor.ts --share` starts the Rust host through `cargo test --no-run`,
  so it runs from `npm run verify` and not from `npm test`: the editor image
  has no Rust toolchain. Keep that split.
- `button()` returns `HTMLButtonElement | undefined`. `!button(x)?.disabled`
  is true when the button is absent, so a wait on it returns at once and the
  test passes without the button ever appearing. Write
  `button(x)?.disabled === false`.
- Changing a Rust production algorithm changes exported pixels. The browser
  acceptance scripts compare rendered bytes; do not update an expected result
  to make a run pass.
