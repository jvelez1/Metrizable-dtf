# Contributing to RomyDTF

For a bug report, include the commit, OS and CPU, browser, launch mode, steps,
expected result and actual result. For print-size issues, include source pixel
dimensions, requested width in mm and output ppi. Use the bundled sample or a
small synthetic file you can share. Remove private artwork, local paths, launch
links and credentials from screenshots and logs.

Discuss changes to the project format, print behavior or permissions in an issue
first. Keep each pull request focused. Describe what changed, how to reproduce
the result and which checks you ran, including any you could not run.

## Build and test

For the local editor toolchain use Node.js 22.12 or later in the 22.x series,
npm and Rust 1.85 with the `wasm32-unknown-unknown` target. Native builds also link SQLite with JSON and RETURNING support (macOS system SQLite or Debian Bookworm `libsqlite3-dev`). Run from the repository root.

```sh
npm ci --ignore-scripts
npm run verify
```

This runs Rust tests, builds native and WebAssembly targets, checks both TypeScript
projects, bundles the editor, runs the unit and DOM tests and exercises editor
sharing against a Rust test host. It creates `dist/index.html` and a test PNG.
The generated `src/engine.wasm` must exist before a standalone frontend build.
The DOM harness cannot verify browser layout, download permissions or Podman.

| Change | Additional check |
| --- | --- |
| TypeScript or Svelte | `npm run check:native` compares the optional Go-based compiler path. [Compiler notes](docs/acceptance/typescript-migration.md) |
| Import, canvas, project or PNG | `npm run test:browser` with Playwright Chromium installed or `CHROMIUM_PATH` set |
| Hosted editor or export | `node --import tsx tests/backend.ts` with temporary data and no personal launch key |
| Autosave and recovery | `node --import tsx tests/persistence.ts` with Chromium and a disposable project |
| Headless processing | `npm run test:batch` after the native build |
| MCP or containers | [Isolated MCP checks](mcp/README.md#verification) and [hosted acceptance records](docs/acceptance/README.md) |

### Hosted integration on macOS

Run `npm run test:integrated` before signing off a change that spans the
editor, render service and MCP. Use the Node version above, installed npm
dependencies, Playwright Chromium, Codex CLI, Claude Code and a running
rootless `podman-machine-default`. Keep loopback port 8080 free. The first
image build can require network access. Host Rust is optional for this check.

The command runs `mcp/verify-live.sh`, refreshing the local MCP and batch
image tags. It builds private editor images and tests browser workflows,
native export, persistence and recovery. A temporary Codex profile drives
Live and Project with synthetic files and no model turn. It compares a mixed
finish with a manual PNG and verifies project access after the tab closes.
Tests use temporary credentials, containers, storage and exports. The Finder
installation on port 3847 can stay open. Record the commit and results before
marking hosted acceptance complete.

## Review expectations

- Keep production pixel calculations in Rust. Reuse the same implementation for
  browser and native output. Explain any intentional change to expected pixels.
- Write documentation in English. Update English and Spanish editor strings together.
- Keep the ordinary editor offline after setup. Never fetch resources referenced by artwork.
- Use isolated containers, ports and volumes for tests. Keep personal projects out of Git.
- Include attribution and permission details for new assets or dependencies. Keep
  third-party notices and container build inputs in sync.
- Submit only work you can contribute under the [project license](LICENSE).
  See [engineering conventions](AGENTS.md) for type safety and build details.
