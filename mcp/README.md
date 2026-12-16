# Local MCP tools

Use the Model Context Protocol (MCP) to inspect a design, propose a reversible edit
or run an approved batch. All three launchers speak stdio. The editor works without
a client. The launchers leave personal client settings alone.

**Choose a trusted client.** A client may send measurements, settings and any
approved images to its model provider. Check its privacy settings before sharing.
Revocation stops new reads. It cannot recall data a client has already received.

## Choose a launcher

Start the local rootless Podman machine and run `./mcp/build.sh` from the repository
root. The first build needs internet access. Register the absolute path of **one**
launcher as a local stdio command in your client. Start a new client session if needed.

| Launcher | Arguments | Access |
| --- | --- | --- |
| [stdio.sh](stdio.sh) | None | Synthetic sample only. Works with the editor closed. |
| [editor.sh](editor.sh) | None | One approved tab in the [hosted editor](../README.md#quick-start). Start the editor first. |
| [batch.sh](batch.sh) | Manifest SHA-256 | Separate [batch setup](batch/README.md) and image. Only the dedicated input and output folders. |

Keep the web launch key out of client configuration. The editor adapter shares the
app container's network namespace and contacts the service at `127.0.0.1:8080`.
It mounts neither the project volume nor the launch key. Sharing a network namespace
alone does not restrict outbound traffic. File mode cannot share an editor tab.

## Share a design

1. Open **MCP** in the hosted editor. Ask the client to call `session_pair` within
   two minutes. Compare the codes and select **Share measurements** only if they
   match. One client and one tab can pair at a time. Access lasts up to 15 minutes
   and expires after 15 seconds without updates.
2. Ask for `document_state`. Keep `documentId`, `sequence` and `revision` as strings.
   Supply all three to `geometry_measure` or `preflight_run`. Measurements include
   transparent margins. They cannot tell a model what the artwork depicts.
3. For an image, choose **Share thumbnail once** and call `preview_render` with
   the same identifiers within 60 seconds. This shares the processed design
   with transparency, up to 1,024 pixels per side. The preview background stays local.
4. Ask for `commands_propose` with the identifiers and a partial `changes` object.
   Compare the result in the editor. Only the requested settings change. Tone,
   edge cleanup, stochastic dots, protection strength and wear are supported.
   Choose custom pattern images in the editor. The adapter does not receive them.
5. To accept, call `commands_apply` with the identifiers and `proposalId`, then
   approve in the editor. Undo and redo requests also require a click. Check
   `request_status` with the last proposal ID. Only `applied` confirms a saved edit.
   Refresh state after synchronization. On `stale`, `conflict` or `draft_pending`,
   inspect the current design before trying again.
6. Confirm any inferred print size. Call `export_create` with the final identifiers.
   Approve the download separately. The browser chooses the destination.
   Check the downloaded file yourself. Stop sharing when finished.

Example request for a client with access to the tab:

> Propose a width of 280 mm at 300 ppi. Remove black, enable a 35 LPI screen
> at 22° and protect fine detail. Show me the warnings and wait for my review.

## Verification

Run the following checks from the repository root with Node 22, installed
[development dependencies](../CONTRIBUTING.md#build-and-test), Codex and Claude Code
on PATH, and a running rootless `podman-machine-default`. The scripts build local
images under the project tags. Run one verification at a time.

- `./mcp/verify.sh` builds `localhost/romy-dtf-mcp:0.2.0`, checks the locked build,
  protocol, errors, shutdown, restart, missing-image handling and container cleanup.
  `romy_dtf_sample` takes no arguments. The fixed 254 × 127 mm sample at 300 ppi
  must return 3,000 × 1,500 px and identify itself as synthetic.
- `./mcp/verify-live.sh` includes the checks above, builds the batch image and
  tests the newer tools with a local test client, a disposable Rust host and
  temporary synthetic input. No editor volume or published port is required.
  The scripts leave the built images available.
- To retest without rebuilding, run `node --import tsx mcp/test.ts` and
  `node --import tsx mcp/clients.ts`. Codex app-server discovers and calls the
  sample. Claude Code checks connection and discovery. These tests use temporary
  client directories and send no prompts to models. Client control APIs can change.

The probe uses a network-disabled, ephemeral container. Standard output carries
only protocol messages. A missing image or connection reports an error on stderr.
There is no automatic download or native fallback. The build compares the image's
[lockfile](Cargo.lock) with the checkout and stores dependency declarations in
`/usr/share/doc/romy-dtf-mcp-probe/dependencies.txt`.

### Native transport diagnostics

For development only, use a Rust toolchain compatible with the MCP crate
(the adapter image uses Rust 1.100.1). Fetch locked dependencies once before
building offline. The editor retains its own toolchain and lockfile.

```sh
cargo fetch --manifest-path mcp/Cargo.toml --locked
cargo build --manifest-path mcp/Cargo.toml --offline --locked --release
node --import tsx mcp/test.ts ./mcp/target/release/romy-dtf-mcp-probe
node --import tsx mcp/clients.ts ./mcp/target/release/romy-dtf-mcp-probe
```

[rmcp 3.15.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.15.0)
handles negotiation and JSON over stdio with a 64 KiB input line limit. The probe
tests cover 2025-11-25 and 2025-06-18 handshakes. See the [design](../docs/planning/mcp.md),
[probe results](../docs/acceptance/mcp-01.md) and [integration evidence](../docs/acceptance/mcp-live.md).
