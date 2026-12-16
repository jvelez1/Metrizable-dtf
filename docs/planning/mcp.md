# Local MCP design and acceptance plan

[Product plan](README.md) · [Architecture](architecture.md) · [Priorities](next.md) · [MVP evidence](../acceptance/README.md)

This design records the proposal of 15 December 2026 on `ef49258`. The milestones
describe intended behavior and tests. The [synthetic probe](../acceptance/mcp-01.md)
and [editor and batch adapters](../acceptance/mcp-live.md) were delivered in separate
increments. The latter combined milestones 02–07. For current commands and permissions,
use the [MCP guide](../../mcp/README.md).

## Goal and boundaries

Let an operator inspect a design with a local client, compare a proposed edit,
apply it as one reversible change and separately approve a PNG download. Approval
never authorizes uploading artwork, contacting a supplier or ordering a print.

**First demonstration.** Share measurements for a synthetic 254 × 127 mm canvas
at 300 ppi. The client should report 3,000 × 1,500 px, distinguish source and
output resolution, and identify incomplete checks. It should explain that
measurements alone cannot tell it what the image depicts.

**End-to-end demonstration.** Propose 280 mm, 300 ppi, black knockout, a 35 LPI
screen at 22° and fine-detail protection. Keep all other settings unchanged.
Show the comparison, flag an empty design and explain that fully opaque regions
can stay solid without coverage reduction. Test approval, undo and a separate
export decision for the reviewed revision.

The original editor scope excluded MCP over file mode, arbitrary folder access,
multiple active projects, generated recipes, garments, high-volume scheduling,
pricing, an embedded model, remote services and RIP control. A separate bounded
batch runner followed. The editor must remain usable offline with MCP disabled.
External clients may require their own network connection.

## Starting constraints

| Component at the planning baseline | Design consequence |
| --- | --- |
| [Editor](../../src/App.svelte) and [model](../../src/model.ts) own drafts, history and settings. Normal autosave waits 350 ms. | A saved file does not identify the active tab. A sample may never have been saved. |
| [Host](../../engine/src/main.rs) and [client](../../src/service.ts) store one file with a 64-bit revision reset on startup. | Revisions alone cannot serve as persistent identities. Avoid a second file writer. |
| The host handles up to four concurrent connections. | Two tabs and two agents could exhaust them with persistent streams. Start with short requests and measure. |
| The [worker](../../src/render.worker.ts) receives normalized SVG and handles rasterization and PNG processing. The [engine](../../engine/src/lib.rs) shares planning and pixel operations across WASM and native Rust. | Reuse the open tab for previews. Require separate parity tests for unattended import and export. |
| [Project v1](../../src/files.ts) stores original bytes, up to 100 states, scale confirmation and checksum. | Preserve v1 for reads. Validate writes and test reopen and recovery before any migration. |
| The [editor build](../../Containerfile) uses Rust 1.85 and offline Cargo. The [launcher](../../Start.command) owns its key and volume. | Isolate the SDK toolchain, dependencies, lockfile and execution identity from the editor build. |

## Architecture

A local client starts an ephemeral Rust adapter over stdio in rootless Podman.
The adapter forwards an authorized request to the Rust host. The authenticated
editor displays a comparison and collects the operator's decision before saving.

1. The host coordinates access, reads, revision checks and durable writes. The
   browser retains selection, zoom, uncommitted changes and caches. File mode
   remains independent.
2. Share domain operations, validation, types and rendering across interfaces.
   Preserve render protocol v1. Keep the adapter limited to translating messages.
   Prove one operation before generalizing the command engine or adding a CLI.
3. Use a fixed local image, no pull at launch, no TTY, no published MCP port and
   no mount of the home directory, editor volume, launch key or Podman socket.
   Reserve stdout for the protocol and exit at EOF.
4. Share only the editor network namespace for the live adapter. Contact a fixed
   internal loopback address and authenticate every request with a separate
   revocable credential. Network sharing alone neither authenticates nor isolates
   outbound traffic. A private Podman network with distinct identities is a
   fallback if the VM cannot support this flow.
5. An in-process adapter could read the web key and project under the current
   identity. Reconsider only with demonstrated privilege separation. Reserve
   Streamable HTTP for a proven client need. Avoid a public tunnel, new database,
   model server or broker for this workflow.

### Tab consent

- Start disconnected. Require the operator to compare codes on both sides and
  confirm the tab and scope. A display code or client label alone grants no rights.
- Bind short-lived, random, in-memory credentials to one adapter, tab and document.
  Limit attempts and support revocation. Keep credentials out of model context,
  arguments, logs and URLs. The client cannot grant itself access.
- Explain scope, remaining time and revocation in English and Spanish. Require
  explicit consent for potential external processing, including metadata.
  Revocation cannot retract previously transmitted information.
- Invalidate access on replacement, reload, closure, host restart or timeout.
  Expire lost tabs on a short lease. Never silently select another tab or the
  last saved project. A different client requires new approval.
- Share permitted measurements and settings first. Exclude customer and file
  names, paths, XML, free text, embedded metadata, source bytes, history, images
  and credentials. Treat artwork as untrusted. MCP permissions do not constrain
  independent shell access an agent may have.

### Synchronization goals

Publish a bounded in-memory snapshot with document identity, increasing sequence,
saved revision when available, save status and render status. The host validates
limits, uses the Rust planner and reports freshness. Include transparent margins.
A stale image, suspended tab or loading design cannot establish current output.
Keep snapshots out of the project format.

Bind writes to document identity, a host epoch and expected revision. Encode large
integers as strings. Give each replacement a new identity even for identical
bytes. Subject legacy saves to the same conflict checks. Preserve rescue downloads.

While sharing, use bounded short requests, back off under load and refresh on
focus. The original two-second update target for a visible clean tab is unmeasured.
Clean tabs should refresh without a write. Dirty tabs should keep drafts available
for download. Test interruption, recovery and out-of-order replies before adopting
server events. See the [integration report](../acceptance/mcp-live.md) for the
actual split between browser validation, BroadcastChannel and host checks.

## Proposed tool contract

Expose working domain tools from the [catalog](architecture.md#proposed-command-and-mcp-tool-catalog).
Avoid a generic executor. Resources may supplement tools if supported.

| Tool | Input and expected result |
| --- | --- |
| `session_pair`, `document_state` | Establish consent, then report source type, sample status, identity, sequence, save state, revision, settings and freshness. |
| `geometry_measure` | Read a specific snapshot. Report mm, output pixels and ppi, effective PNG density when known, screen frequency and angle. Avoid synthetic source ppi for vectors. |
| `preflight_run` | Report applicable findings, measurements and pending checks. Distinguish draft, exact and unavailable results. |
| `preview_render` | After independent permission, return a bounded PNG for the approved snapshot. Keep the comparison in the editor if the client lacks image support. |
| `commands_propose` | Validate a limited list of changes. Return a proposed difference and warnings for a base revision without saving. |
| `commands_apply`, `request_status` | Approve the exact proposal in the editor. Track its receipt. A group of edits should create one history step. |
| `history_undo`, `history_redo` | Confirm a single step against the expected revision. Prevent silent changes to another writer's work. |
| `export_create` | Request a separate download for the reviewed revision. The browser handles the destination. Do not attach the image to chat. |

Start with proportional width, output resolution, RGB, black or white knockout,
tolerance, round screen, frequency, angle, reduction and protection. Reuse bounds
and rounding. Keep screening independent of color removal. The operator confirms
inferred scale. Exclude arbitrary expressions, paths, code and method names.

Validate changes on a copy. Bind consent to identity, engine version, revision,
sequence and exact proposal. Recheck before atomic commit. Recover a lost reply
without another edit. Reject previous epochs after restart, reconcile state and
avoid blind export retries.

Distinguish unavailable service, missing tab, unauthorized or revoked session,
stale state, draft, conflict, invalid input, empty result, pending render, limits
and cancellation. Explain retries without revealing private content. A retention-
limited local action log was proposed. The integration keeps only the last receipt.

## Original acceptance milestones

| Step | Dependency and effort | Test |
| --- | --- | --- |
| 01 · Synthetic probe | Isolated Apple Silicon build, medium | Discover a clearly labeled sample in Codex and Claude Code. Check restart, EOF, clean output, missing image and absence of editor dependencies. Record client versions and cleanup. |
| 02 · Read a tab | After 01, medium to high | Repeat the measurement demo after a manual resize. Test sample, two tabs, revocation, conflict and closure. Reads leave the file and revision unchanged. |
| 03 · Thumbnail | After 02, medium | Share zero image bytes without consent. Check four-corner orientation, alpha, revision, invalidation, 1,024 px per side and 1 MiB cap. Measure both clients. |
| 04 · Proposal | After 02, high | Compare 254 × 127 mm with 280 × 140 mm. Cancel preserves revision and history. Concurrent edits invalidate the proposal. Returning an image also requires 03. |
| 05 · Apply and undo | After 04, high | Match manual settings. Two writers at one revision yield one success and one conflict. Test draft preservation, expiry, lost replies, restart, recovery and undo/redo. Test migrations separately if needed. |
| 06 · PNG | After 05, medium to high | Compare decoded manual and requested PNG pixels, alpha, orientation, dimensions and density. Block empty or stale results. Keep supplier portals closed. |
| 07 · Headless | Separate decision, high | Test SVG and PNG from an approved folder. Record import differences, limits, cancellation, unique outputs and recovery before scaling batches. |

The probe used temporary client configurations and synthetic input only. Read-only
inspection was the first operator workflow. Thumbnail review could precede edits
or run independently. Repeat regressions on disposable data before enabling writes.

## Reference decisions

- [Official Rust SDK](https://github.com/modelcontextprotocol/rust-sdk),
  [workspace](https://github.com/modelcontextprotocol/rust-sdk/blob/main/Cargo.toml)
  and [crate](https://github.com/modelcontextprotocol/rust-sdk/blob/main/crates/rmcp/Cargo.toml).
  Check the selected release, license, compiler and transitive dependencies.
  Prepare locked builds and keep Tokio outside the editor WASM.
- [OpenAI client guide](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
  and [Claude Code guide](https://code.claude.com/docs/en/mcp). Test fresh local
  sessions, GUI executable paths, cold start, permissions and image support
  separately. A remote runner may lack access to the local Mac.
- [MCP stdio](https://modelcontextprotocol.io/specification/latest/basic/transports/stdio),
  [tools](https://modelcontextprotocol.io/specification/latest/server/tools)
  and [Podman networking](https://docs.podman.io/en/latest/markdown/podman-run.1.html).
  Check protocol negotiation, network isolation, explicit failure without consent,
  memory, startup time and remaining processes. Keep persistent grants,
  unattended editor exports and external transfers disabled by default.
