# Technical architecture and contracts

[Plan](../../PLAN.md) · [Research](research.md) · [Production](production.md) · [Roadmap](roadmap.md)

## Implementation at e982020

```text
Local SVG / PNG / .mdtf
       ↓ explicit selection
Browser · Svelte / TypeScript · in-memory edit history
       ├── worker → SVG via resvg WASM or browser PNG decode
       │                ↓ straight RGBA8 and versioned render header
       │            Rust WASM → draft or exact preview / file-mode export
       ├── hosted export → loopback API → native Rust → processed RGBA8
       │                                     ↓ returned to worker
       ├── browser PNG encoder → user download
       └── hosted save / restore → local Rust service → /data/current.mdtf
```

[Core](../../engine/src/lib.rs) owns output sampling, limits, knockout, protection, screening and coverage counts. [Host](../../engine/src/main.rs) owns the loopback-facing service, authorization, revision checks and atomic replacement. [Model](../../src/model.ts), [files](../../src/files.ts), [worker](../../src/render.worker.ts) and [service adapter](../../src/service.ts) connect controls, source bytes, preview and storage. The UI currently owns active settings. Hosted storage holds one revision-checked opaque project. The typed multi-client command architecture below is proposed work.

- Binary render command v1 uses twenty little-endian 32-bit words. Inputs are version, size in micrometres, PPI, LPI, degrees, flags, tolerance, custom RGB, reduction and raster dimensions. Results include final size, pixels per metre, coverage and visible/partial counts. A planning request has no pixels. Rendering supplies straight RGBA8. Preserve field order across both targets and version incompatible changes.
- GET / and /health serve the editor and liveness. GET /api/current returns a little-endian 64-bit revision followed by optional project bytes. POST /api/current/{expected} saves against that revision or reports conflict. POST /api/render processes a bounded buffer. Authenticated requests carry a bearer token. No endpoint accepts host paths.
- Project v1 starts with MDTF1 and a newline, a four-byte big-endian metadata length, JSON containing source name, settings snapshots and undo cursor, original source bytes and a SHA-256 digest over the preceding bytes. The browser validates the structure and checksum on open. The server checks size and signature prefix. The checksum checks integrity only. One hundred snapshots is the current limit.
- Draft previews are debounced and old workers terminated. Ticket checks reject stale results. Full inspection and final export use final sampling. The browser currently encodes PNG in both modes. Headless parity requires native decoding, SVG normalization and encoding with shared fixtures before automation can claim the same output.

## Local deployment and recovery

One rootless OCI container combines the static bundle and Rust process. A separate frontend service, database server, message broker, pod and Compose provider add lifecycle work without independent scaling needs. Consider a pod if a codec needs isolation or a bounded worker needs separate limits. Keep internal ports unpublished. Never expose a Podman socket to the app.

- Multi-stage [Containerfile](../../Containerfile) builds native and WASM Rust, runs tests, then builds and checks the web bundle in Node. Runtime is non-root Debian. Lockfiles are tracked. Tags can move. Pin image digests, record versions, generate a component inventory and verify repeat builds before claiming reproducibility.
- [Mac launcher](../../Start.command) checks a rootless default local machine, builds a missing image, provisions a secret and mounts the named volume. It publishes only 127.0.0.1 port 3847. Internal listener uses 8080. The proposed acceptance sequence checks container health followed by host reachability and authenticated restore. A successful health response alone does not establish a writable store.
- Read-only root, dropped capabilities, no new privileges, 64 PID limit, two CPUs and 1 GiB apply to the container. Measure browser and VM memory separately. No host home mount. The persistent data directory belongs to the non-root runtime identity. Keep temporary work bounded. Write structured local logs without tokens, paths, source content or personalizations. Add rotation and retention before long-running jobs.
- Keep production assets compiled and offline. A future development profile may add a loopback-only hot reload frontend inside Podman, a narrowly scoped source mount and separate build caches. Never reuse customer volumes in development. Health/readiness and migrations precede accepting writes. Future graceful shutdown should stop admission, drain or checkpoint jobs, flush SQLite and close event streams. Current atomic write protection does not guarantee job draining.
- Mac and Windows use [Podman Machine](https://docs.podman.io/en/latest/markdown/podman-machine.1.html). Keep live databases on a VM volume. Test path sharing, Unicode, case handling, VM reset, memory pressure and host forwarding. Windows needs its own launcher and WSL or supported VM tests. Native Linux should verify rootless UID mapping, SELinux mount labels and user service lifecycle. GPU support requires separate host, browser and container capability checks. No GPU is required.
- Before an update, wait for a completed save, export private project copies and verify reopening. Test replacement against a disposable volume first. Retain the previous image and a compatible backup. To recover v1, open a verified project copy, confirm bytes and dimensions, save and restart. Never delete a machine to solve an application error. Later back up the database consistently with its asset manifest, restore into a fresh volume, verify checksums, then switch. Keep project files out of the public repository.

## Proposed modular Rust design

Keep the current crate until independent ownership, an adapter or platform-specific dependencies justify a split. Use internal modules first. All rows below describe logical boundaries.

| Boundary | Owns and exposes | Allowed dependencies |
|---|---|---|
| core, geometry | IDs, typed quantities, tolerance policy, path and affine values, measurement functions | Numeric primitives |
| document, parametric, garments | Versioned source graph, layers, parameters, constraints, templates, variants, rebuild plans | Core and geometry |
| assets, SVG, image, color | Validated immutable source descriptors, parsers, font and profile references, decode to working pixels | Core, geometry, codec adapters |
| render, halftone | Scene evaluation, render plans, raster tiles, screen thresholds, deterministic metrics | Geometry, immutable scene and decoded asset views |
| production, preflight, export | Profile rules, diagnostics, output specifications, manifests, encoding | Document views, render and color interfaces |
| commands, batch | Validated operations, transaction boundaries, undo records, job plans, revision events | Domain modules and narrow storage/job interfaces |
| storage | Catalog, migration, asset blobs, revision journal and job leases | Implements application interfaces. No UI dependencies. |
| API, CLI, MCP | Authentication, transport negotiation, schema conversion, event delivery | Command registry and host composition |
| web, future desktop | Accessible controls, transient gestures, viewport and localized help | Generated contracts, preview adapter and public commands |

```text
Web / CLI / MCP / desktop → validation and authorization → command coordinator
                                  ↓                           ↓
                        document + dependency graph     revision journal
                                  ↓                           ↓
                     geometry + asset resolution         committed events
                                  ↓                           ↓
                    preview / preflight / export ← immutable job snapshot
```

No domain crate imports a transport. The host injects storage, job scheduling and clocks. A desktop shell can reuse that composition. Never require a language model to execute a command.

### Proposed state and project v2

The hosted backend owns committed revisions once multiple writers are supported. The browser owns hover, pan, selection, uncommitted drag previews and caches. File mode has an isolated authority and explicit import. Browser-only persistence complicates external clients. Sending every pointer move to the host adds latency. Commit a coalesced gesture after local feedback.

- Project root contains schema version, stable ID, metadata, units, document IDs, pinned assets, fonts, templates, profiles, presets and a revision manifest. Documents contain ordered layer/object IDs, transforms, parameters, feature instances, placement constraints, variants and export intents. Keep model inputs independent of view state.
- Use SQLite transactions for indexes, revisions, jobs, audit and references when more than one project is needed. Put original bytes and immutable derivatives under content hashes with media type, byte count and provenance. Stage blobs, sync, verify hash, then commit references. Collect unreferenced blobs only after a recovery grace period. Browser storage holds preferences and disposable caches.
- JSON is inspectable but awkward for raw assets. A live database couples portability to its storage version. A portable bounded archive can hold a versioned JSON manifest, originals and optional thumbnails. Reject traversal, links, duplicate names, excessive expansion, corrupted hashes and unknown mandatory versions. Embed only redistributable fonts. Preserve source files during migration. Import v1 as a single-artwork document with mapped history. Test forward migration, failed migration recovery and older-reader refusal.
- Browser access is limited to explicit files, downloads and user-authorized pickers. Future approved directories use opaque handles under dedicated mounts, canonical containment, symlink checks, unique filenames and explicit overwrite approval.

### Commands and synchronization

Each request carries schema version, command ID, client request ID, document ID where applicable, expected revision for writes, and typed arguments with explicit units. Identity and scopes come from authentication. Responses return the request ID, resulting revision, changed IDs, warnings and either a value, artifact reference or job ID. Errors include stable code, field path, safe message and retryability.

Validate version, authority, size, references, units and dependencies. Evaluate a candidate state, check invariants and persist atomically. Cache request outcomes per principal and request ID with a payload digest. Replays return the original result. Reject mismatched reuse. Reject stale writes with current revision and changed IDs. Do not silently merge conflicting geometry. A batch validates all edits first and commits once. Queue external effects only after success.

Undo and redo create new revisions referencing prior state. Never rewind a shared revision counter. Bind jobs to document revision, input hashes, profile revision, renderer version and output settings. Cancellation must remove incomplete artifacts. Return a stale marker for obsolete jobs. Suppress stale preview display and require explicit selection of historical exports.

Use HTTP requests plus server-sent events for committed changes, diagnostics and job progress. Track event sequence separately from document revision. Resume using a cursor or refetch after a gap. Use authenticated streaming fetch or a scoped session cookie with CSRF checks. Avoid putting tokens in query strings. Consider WebSockets only for proven bidirectional needs. A dirty tab should show a conflict and preserve its draft. An idle tab should update from an authorized MCP edit without a reload.

## Proposed command and MCP tool catalog

The [MCP delivery plan](mcp.md) narrows the initial tools to inspection of a deliberately shared browser tab. It uses short requests while the current host has four connection slots. The long-term event stream and headless workflows below require separate acceptance.

Expose a versioned subset from the same registry. Names are provisional. Each row lists the domain action, MCP spelling and the principal arguments and results. Default to read-only access. Reuse shared validation in HTTP and CLI. Test the smallest useful subset before expanding.

| Domain | Tools | Input and output |
|---|---|---|
| Projects | project_create, document_open, document_state | Title or approved project ID → document ID, revision, capabilities and units |
| Import | artwork_import_svg, artwork_import_png | Scoped asset handle or bounded bytes → immutable asset and object IDs, import diagnostics |
| Inspection | objects_list, layers_list, object_inspect, geometry_measure | Document, IDs, bounds mode and unit → paginated descriptors, dimensions, area or distance |
| Editing | parameter_set, transform_apply, operation_suppress | ID, value or safe expression, pivot, transform or suppression flag → affected IDs and rebuild result |
| Garments | garment_select, garment_set_color, garment_set_size, artwork_place | Template revision, variant, surface, anchor, offset and size policy → placement and bounds findings |
| Processing | knockout_set, halftone_set, protection_set | Object, targets, tolerance, frequency, angle, reduction and protection policy → resolved settings and pitch |
| Review | preflight_run, preview_render | Profile, revision, region, quality → diagnostics or preview job and artifact |
| Production | variants_create, gang_sheet_generate, export_create | Validated rows, layout policy, profile, format, approved output handle → jobs, manifest and hashes |
| Control | commands_apply, history_undo, history_redo, job_get, job_cancel | Atomic list or revision/job reference → committed state, progress, failure or cancellation |

Discover resources for project summaries, document revisions, object trees, measurements, garment profiles, preflight reports, preview artifacts and job status. Use stable opaque URIs such as `romy-dtf://documents/{id}/revisions/{revision}`. Provide paged metadata before raw content. Advertise only supported tools and negotiated notifications. Keep resumable application state in storage, independent of transport sessions.

Start with [rmcp](https://github.com/modelcontextprotocol/rust-sdk) stdio in a Podman process connected to the single authority. Reserve stdout for protocol traffic. A standalone headless process must use an isolated workspace or acquire an exclusive lease. Add [Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports) only with explicit enablement, loopback binding, Origin checks, scoped revocable tokens and a tested protocol version. Validate Codex and Claude Code separately for discovery, edit, reconnect, cancellation and authorization. No compatibility guarantee precedes testing.

**Example acceptance scenario.** Resolve an approved SVG, measured black size-L shirt and collar anchor. Propose 280 mm width, centered horizontally with art top 80 mm below collar, black knockout, 35 LPI, fine detail and 300 ppi PNG. Preview the changes, validate printable boundaries and request approval for unresolved choices. Commit edits once. The browser sees the new revision. Export only to the authorized destination. Missing template dimensions must produce a specific error.

### Security boundaries

Treat imported metadata and agent-provided instructions as untrusted data. Deny automatic network loads, arbitrary paths and shell execution. Constrain input bytes, depth, decoded pixels, CPU, memory, job counts, archive expansion and temporary disk use. Enforce host and origin validation against DNS rebinding, deny cross-origin API access, limit framing and apply restrictive content policy. Review inline script permissions and SVG parsing before broader distribution. Enforce short-lived client grants and confirmation for deletion, overwrite, bulk changes or any external disclosure. Keep an audit of actor, request, revision, job and decision with sensitive fields redacted. A remote-model client can transmit even an inspection result. Require explicit informed opt-in before granting it project access.
