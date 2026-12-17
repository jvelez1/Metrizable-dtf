# Local MCP tools

Use the Model Context Protocol (MCP) to inspect a design, apply or review edits,
or run an approved batch. All five launchers speak stdio. The editor works without
a client. Only the optional Codex setup changes personal client settings.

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
| [live.sh](live.sh) | None | Active Live tab, automatic reversible changes and new PNGs. Requires Live setup below. |
| [project.sh](project.sh) | None | One [shared project](#project-access) while the service runs. Requires the runner image. |
| [batch.sh](batch.sh) | Manifest SHA-256 | Separate [batch setup](batch/README.md) and image. Only the dedicated input and output folders. |

Keep the web launch key out of client configuration. The editor adapter shares the
app container's network namespace and contacts the service at `127.0.0.1:8080`.
It mounts neither the project volume nor the launch key. Sharing a network namespace
alone does not restrict outbound traffic. File mode cannot share an editor tab.

## Project access

**Experimental on Apple Silicon.** Save a backup and finish any running jobs
before updating the app. Build the matching images from the same checkout with
`./mcp/build.sh`, then `./mcp/build-batch.sh` and `./Start.command --build`.
The last command replaces the local editor container and keeps the data volume.
Register the absolute path of `mcp/project.sh` as a separate stdio server in
your trusted client. Do not copy any key into the client configuration.

1. Open **Workspace → Projects**, enter one project and select **Project MCP**.
   Start with **Share read only for 1 hour**. Everything saved in that project,
   including future additions, is in scope. Trash and unopened samples are excluded.
2. To authorize edits, revoke read access, reopen the panel and select **Allow
   automatic edits, undo and redo**. Optionally select one supported SVG or PNG
   with a physical size. For an inferred size, import and confirm in the editor.
   A staged file expires with the grant unless consumed first.
3. Close the tab if desired. Keep the app container running. For example, ask
   the client to find “Sol”, check its width, set it to 280 mm, turn on black
   knockout and a circular 35 LPI screen at 22°, then report the output dimensions.
4. **Project access active → Revoke project access** stops further access.
   With no browser open, run `./mcp/revoke-project.sh` on the Mac. The grant
   also ends after one hour or when the service restarts. Closing a tab,
   pausing Live or disconnecting one client does **not** revoke project access.

**Scope and privacy.** All clients using this local project connector share the
one active authorization. The trusted worker handles approved document bytes
locally. Tools return names (including original filenames when no title is set),
settings and measurements. External clients may transmit these to their provider.
No tool returns artwork, accepts paths, deletes, moves, exports or changes the
active design. Use Review or Live separately for thumbnails and PNG output.

| Tool | Contract |
| --- | --- |
| `project_search` | Send `query` (empty for recent designs, up to 256 UTF-8 bytes). Literal substring search, ASCII case folding, up to 50 titles. Narrow the query when truncated. Returns `grantId`, string `revision`, permissions and design IDs. |
| `project_inspect` | Send grant, revision and numeric `designId`. Returns saved settings, history availability, sizing and Rust output plan. Pixel preflight remains pending and the DTF reference is unverified. |
| `project_import` | Send grant and revision. Consume the approved file once and return the new ID. |
| `project_edit` | Send grant, revision, design ID and a `changes` object using the editor fields. One saved history step. As in the editor, editing after undo replaces redo steps. |
| `project_undo`, `project_redo` | Send grant, revision and design ID. Move one step in that design’s saved history. |

Use the returned revision for the next operation. If a call is interrupted or
returns `stale`, search and inspect again before deciding whether to retry.
A manual edit or a change elsewhere in the library can invalidate a revision.
Clean tabs poll for consecutive project changes. Keep unsaved work as a
portable copy before reloading a conflicting tab.

## Live editing

**Experimental on Apple Silicon.** Save a portable `.mdtf` copy, close the old
editor tabs and finish any running jobs before changing modes. The setup rebuilds
the app and adapter, replaces the editor container and reuses its data volume.
Keep the checkout in place because the client stores an absolute launcher path.

1. With the Codex CLI installed, open [Enable Live.command](../Enable%20Live.command)
   in Finder. Read the one-time grant and press Return to accept. This backs up an
   existing Codex configuration before registering or replacing a plain
   `romy_dtf` launcher. It requests [per-tool approvals](https://learn.chatgpt.com/docs/extend/mcp)
   for the twelve current tools. Existing Live settings are preserved. If the
   previous server has custom permissions, use the manual setup below and keep
   its permissions when updating the launcher. Managed policies may still prompt.
2. Wait for **MCP · Live** in the hosted tab. Restart Codex. On later launches
   use **Start.command** and keep the tab open. If Codex started before the app,
   reconnect the client after the editor opens.
3. Try the included sample. Ask Codex to read `document_state`, change the width
   to 280 mm at 300 ppi with a 35 LPI screen using `commands_edit`, run
   `preflight_run` and use `export_create` when ready. Watch the controls and
   canvas update. Look for a new `~/RomyDTF-Exports/RomyDTF-<proposalId>.png`.
4. Open **MCP · Live** for the edit history, pause, or undo the current run of
   consecutive AI changes. Group undo stops at the last manual step or session
   boundary. Individual history steps remain available after reopening a project.
   Close dialogs and finish typing to let queued changes proceed.

For another local client, use `./Start.command --live` and register the absolute
path to `mcp/live.sh` yourself. To switch the app back, use `./Start.command --review`.
Then remove the Live registration with `codex mcp remove romy_dtf` or restore the
previous server settings from the backup. Register `mcp/editor.sh` for manual
review. Check for later changes before restoring any configuration backup.

### What the grant covers

- All sessions using the trusted launcher share access to the open Live design,
  including subsequent designs opened while Live is enabled. The adapter gets
  its own Podman secret. Anyone with control of this user's Podman environment
  is trusted. Pause before opening sensitive work. Pause persists in this browser.
- Measurements, settings and print checks can reach your model provider. A
  processed thumbnail requires a separate checkbox for the current design.
  Disable it to stop new requests. Original files stay outside the tool API.
- One tab owns the connection. The foreground editor polls roughly every 250 ms
  when idle. Rendering, manual input and browser background throttling can delay
  updates. A lost heartbeat releases the tab after 15 seconds. A new connection
  needs fresh identifiers. No editor tab means no Live editing.
- Read `document_state` first. Use its string `documentId`, `sequence` and
  `revision` with `commands_edit` and a partial `changes` object. Use
  `commands_propose` only to stage a change for later `commands_apply`.
  Live lets the client apply it. Choose Review for mandatory human approval.
  Poll `request_status` with `proposalId` until `applied` or `generated`.
  Repeat state inspection after each change and on stale or conflicting requests.
- Undo and redo use the same history as the editor, including manual steps.
  PNG export requires passing the editor's blocking checks. The host writes a
  new file in the dedicated directory. Tools cannot choose a path, overwrite
  files, delete designs or submit an order. Undo does not remove exported files.

## Share a design in Review mode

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
