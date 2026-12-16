# MCP 01 · Synthetic connectivity probe

This is a historical record of images 0.1.0 and 0.1.1. Follow the [current launcher
instructions](../../mcp/README.md) for a new build. Neither probe had access to the
editor, real projects or launch keys. These checks did not register a permanent server.

## MCP 01.1 · Official SDK

[rmcp 3.15.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.15.0)
replaced the manual adapter and tinyjson. The [SDK manifest](https://github.com/modelcontextprotocol/rust-sdk/blob/64dcfe7ca0ced60b010613888101f01bbfc8cf04/Cargo.toml)
requires Rust 1.88. Only the [MCP builder](../../mcp/Containerfile) moved to Rust
1.100.1. The original Rust core still computed the fixed sample.

- Reviewed the tagged SDK API, formatting, manifest metadata and shell syntax.
  The new test refused the 0.1.0 binary.
- A temporary Podman CLI substitute checked the minimal build context, lockfile
  extraction, mismatch rejection, image tag and argument rejection. It ran no containers.
- The editor passed `npm run verify` with 12 Rust and 33 TypeScript tests, Svelte
  checks and the offline bundle. The separate socket fixture was excluded.

### First build

On 15 December 2026 the operator supplied [verification output](../../mcp/verify.sh)
from a rootless Mac at `3ac1718`. Image `localhost/romy-dtf-mcp-probe:0.1.1` had ID
`8ce376f5a06d9f8408714785809800e878d4edf870dedfb23f0a6f8e46fda97a`.
The builder generated the lockfile before compiling with `--offline --locked`.

- Protocol, isolated sample, error paths, 64 KiB limit, clean stdout, EOF and restart passed.
- Codex app-server discovered and called `romy_dtf_sample`. The response identified a
  synthetic 254 × 127 mm sample at 300 ppi, 3,000 × 1,500 px, with no editor attached.
- Claude Code connected and discovered the single tool. The test did not invoke it from Claude.
- The reviewed [lockfile](../../mcp/Cargo.lock) had SHA-256
  `c19464aa9b13ad1319c120dd2ac5521d30678568ac2b2068baa91301646d948b`.
  It contained two local packages and 69 registry packages with valid checksum formats.
  The dependency graph matched the manifest, including rmcp 3.15.0, Tokio 1.54.2 and
  serde_json 1.0.157. No Git dependencies or tinyjson remained. The structural review
  did not download packages to recompute their hashes.

### Locked rebuild

The operator repeated verification on Apple Silicon at
[f5ceefb](https://github.com/jvelez1/romy-dtf/commit/f5ceefb51fa1f4b0df323e8b6e7acefd59d5fcef).
The same tag produced image ID `9fd6f70fd7e408ffd693927931cc9c7d457f88e6b82b81dd9a31deeaf462d197`.
The review environment could not access the Podman socket.

- The extracted lockfile matched the committed one byte for byte. Image IDs differed.
- Protocol and client checks passed again, with the same discovery-only scope for Claude.
- With a missing image and `--pull=never`, the launcher returned 125, named the tag on
  stderr and left stdout empty. No running or stopped probe containers remained.
- The probe did not require a running editor. Its state during the run was unrecorded.

### Declared licenses

The all-target Cargo report listed nine distinct expressions. The per-package
inventory was stored at `/usr/share/doc/romy-dtf-mcp-probe/dependencies.txt`.

- `(MIT OR Apache-2.0) AND Unicode-3.0`
- `Apache-2.0`
- `Apache-2.0 OR MIT`
- `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT`
- `MIT`
- `MIT OR Apache-2.0`
- `MIT OR Apache-2.0 OR LGPL-2.1-or-later`
- `Unlicense OR MIT`
- `Zlib OR Apache-2.0 OR MIT`

Under [SPDX syntax](https://spdx.github.io/spdx-spec/v3.0/annexes/SPDX-license-expressions/),
LGPL appears as an alternative to MIT or Apache-2.0. The first expression also
requires [Unicode-3.0](https://spdx.org/licenses/Unicode-3.0.html). Check the
components actually shipped, including the base image, before redistribution.

### Protocol boundaries

The [SDK transport](https://github.com/modelcontextprotocol/rust-sdk/blob/64dcfe7ca0ced60b010613888101f01bbfc8cf04/crates/rmcp/src/transport/async_rw.rs)
was limited to 64 KiB per line. The test waited for each reply before closing stdin.
Incomplete JSON was ignored. Oversized requests with a recoverable identifier
were expected to return -32600. The SDK controlled JSON depth and lifecycle,
replacing the manual 32-level limit.

## Historical adapter 0.1.0

Tested 15 December 2026 on base `911b74b` with the [original plan](../planning/mcp.md).
The environment used macOS 26.6.2 arm64, Rust 1.85.0, Node 22.23.3 and Podman 6.1.0.

| Check | Evidence for the retired adapter |
| --- | --- |
| Native Rust | Offline locked release build with prepared dependency. The core calculated 3,000 × 1,500 px at 300 ppi. |
| Protocol | Two starts, initialization, premature request, notifications, ping, single tool, escaped ID, invalid arguments, unknown methods, JSON errors, size and depth limits, EOF and clean stdout. |
| Codex CLI 0.177.4 | An ephemeral app-server discovered and called the tool. Every structured sample field matched. |
| Claude Code 2.1.348 | Temporary isolated configuration connected and listed only the expected tool. No model invocation. |
| Independent client | The official TypeScript SDK 1.32.2 in a temporary directory discovered and called the native binary. |
| MVP | Verification passed 12 Rust and 33 TypeScript tests, Svelte and bundled editor checks. The separate socket fixture was skipped. |
| Isolation | A substitute CLI inspected the minimal context and arguments. Protocol and client tests ran against a Mac build. Linux image, network and container permissions remained unverified there. |
| Podman sandbox | Machine access was denied. Build and launch returned 125 with clean launcher stdout. The verification script stopped at the prerequisite check. |

For PR #32 at `ae56d9f`, the operator supplied rootless Podman results for
`localhost/romy-dtf-mcp-probe:0.1.0`, ID
`448e0a478ea8d0cc32d39e340a853d46a28b622969282499a073a2eb2412975b`.
Lifecycle, errors, limits, clean output, EOF and restart passed. Codex called the
sample and verified its dimensions. Claude Code connected and discovered the tool.
Cleanup and missing-image behavior were first verified in the second 0.1.1 run.
