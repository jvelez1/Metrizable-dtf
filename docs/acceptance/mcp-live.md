# MCP 02–07 · Editor and batch integration

This report describes checks from the integration branch based on `44a9171`.
The [probe](mcp-01.md) covers a separate synthetic tool. For current setup see
the [MCP guide](../../mcp/README.md).

## 02 · Read a paired tab

The hosted editor offers pairing through **MCP**. The client calls `session_pair`
and the operator confirms the matching code and measurement access.
[editor.sh](../../mcp/editor.sh) shares the editor network namespace and contacts
only 127.0.0.1:8080. It mounts no editor key or project volume. Network sharing
alone does not prevent other connections.

One client pairs with one tab within two minutes. Access lasts up to 15 minutes
and expires after 15 seconds without published updates. Closing the tab or
replacing the design invalidates access. Queries include age and revision.
`geometry_measure` and `preflight_run` require all three identifiers from
`document_state`. A conflicting saved revision blocks the query.

Synthetic Rust and TypeScript tests covered updates, revocation, expiry, a second
tab, conflicts and data minimization. Svelte checks passed. These checks did
not exercise a real client against the new Podman image.

## 03 · Single-use thumbnail

**Share thumbnail once** authorizes `preview_render` for 60 seconds with matching
identifiers. The processed canvas retains transparency and excludes the simulated
background. The editor re-encodes and downsizes as needed to stay within 1,024 px
per side and under 1 MiB. Rust tests checked refusal, single retrieval and
invalidation on snapshot changes or revocation. A client may retain a retrieved image.

## 04 · Proposal and comparison

`commands_propose` accepts identifiers and partial `changes`. The server validates
allowlisted settings and retains one proposal for two minutes. The editor renders
the comparison and derives height from the original aspect ratio. Discarding a
proposal adds no history step. Rust and TypeScript covered 254 × 127 to 280 × 140 mm,
original preservation and invalid settings.

## 05 · Approval, history and recovery

`commands_apply` requires identifiers and a proposal ID. Apply, undo and redo
each need another click in the paired tab. `request_status` covers the most
recent request only. Refresh `document_state` after synchronization.

The authenticated editor serializes v1 and reopens it with the recovery reader.
Rust verifies permission, expiry, revision, envelope and preservation of original
bytes before an atomic write. The host relies on the editor for v1 settings and
history validation. There is no migration or project transfer to the adapter.
A clean same-origin tab can adopt the new revision through BroadcastChannel if the
original matches. A dirty tab keeps its draft and conflict protection.

Simulations covered lost responses, competing revisions, an adapter attempting to
confirm a change, expiry, replay, history and concurrent drafts.

## 06 · Browser export

`export_create` requires separate approval for the current revision. Confirm inferred
scale first. The editor shows dimensions and warnings, uses the manual export worker
and native renderer, checks the revision again and requests a download.
`request_status` can report requested, rendering, generated, cancelled, failed,
declined or expired. Generated means the image was produced. Check the browser to
confirm the download. MCP receives no file, path or name. A repeat of the last
generated request for the same revision returns its receipt. New requests need approval.

The bundled DOM harness connected HTTP requests through pipes to the Rust router.
It passed pairing, resizing to 25.4 mm, black knockout, approval, revision update,
a 300 px wide export identical to manual output and revocation. This test now runs
inside `npm run verify`. It does not cover rmcp transport, a real client or browser
download behavior.

## 07 · Independent batches

The [batch runner](../../mcp/batch/README.md) reuses the editor filter, resvg WASM,
native Rust planner and processor, checks and PNG encoder. Node uses jsdom for XML
and pngjs for a restricted PNG subset. The separate runner stays off during normal editing.

After verification, `npm run test:batch` compared complete PNGs and pixels with Rust
WASM for two equivalent synthetic figures. It covered density, variants, PNG scaling
rejection, changed content, scripted SVG, symlinks, empty results, duplicate names,
bad manifest hashes, overwrite prevention and cancellation before the first item.
Font, profile, browser and physical-print equivalence remain outside this test.

## Limits of this record

The original review environment denied Podman socket access, Cargo registry access
and Chromium startup. That review left the following checks for a suitable host.

- Repeat `./mcp/verify-live.sh` for SDK schema checks, internal networking, mounts,
  output permissions and hard links in the VM. Repeat `npm run test:browser`.
- Check a four-corner thumbnail, two real tabs, lost connections and recovery
  against a disposable volume. Verify image consumption and approvals with each
  client. No personal client settings or real projects were used in that review.
- Only the latest receipt remains in memory. There is no durable audit log.
  A stale tab lease is checked on access. Read state again after a confirmed change.
  There is no autonomous project access, supplier connection or print guarantee.
