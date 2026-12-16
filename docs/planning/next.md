# RomyDTF · after the MVP

**Historical decision record.** The [1.0 roadmap](v1.md) sets the current order of work and acceptance checks.

[Plan](README.md) · [Acceptance evidence](../acceptance/README.md) · [Architecture](architecture.md) · [Effects Studio](effects.md) · [Full roadmap](roadmap.md)

This historical prioritization predates the [editor and batch adapters](../../mcp/README.md). See the [integration record](../acceptance/mcp-live.md) for what was tested.

**Decision record · 15 December 2026.** The reduced software MVP is complete at [25e6d2a](https://github.com/jvelez1/romy-dtf/commit/25e6d2a). Local MCP was selected for [detailed planning](mcp.md). Work at that point was limited to the [synthetic MCP 01 probe](../acceptance/mcp-01.md). Editor access, redesign and supplier actions were separate decisions.

The working constraints remain local processing on Apple Silicon, rootless Podman, an offline editor, portable projects and outsourced printing. A designer should be able to prepare and inspect a transparent PNG without an AI model or printer. Frequent AI-assisted work makes automation a primary design consideration for the next release.

**Original focus.** The [MCP milestones](mcp.md) refine the initial ordering below. Test connectivity with synthetic data, then inspect one explicitly shared tab before moving to external writes. Keep the alternatives below for future decisions.

## Three ways to resume

| If the question is… | Smallest useful activity | Stop when… |
|---|---|---|
| Can I trust the editor on a real order? | Review one representative design and repeat the integrated checks below. | We have a concrete list of workflow failures, if any. |
| Can I drive the editor from Codex or Claude Code? | Trace one width change through the browser, project, undo history, Rust renderer and autosave. Design the shared command and conflict contract. | We can describe how both clients produce the same revision without data loss. |
| Would the finishes be useful on my designs? | Compare one logo with simulated Gold and Chrome concept references. | We know which appearance is worth implementing and which details must survive. |

The default recommendation if undecided is a short real-artwork review. It requires no architectural commitment. A concept comparison can also precede development. Starting with an entire UI redesign, a broad MCP catalog or a full effects engine would commit substantial work before these questions are answered.

## Validation and editor review

1. On the integrated revision, repeat the [browser](../../README.md#development-and-verification), [service](../acceptance/issue-5.md) and [persistence](../acceptance/issue-6.md) checks using isolated test data. Record the exact revision, environment and failures. The earlier real container runs and the final pipe test cover different things. Include a Finder launch offline when practical. Preserve the active volume and private projects.
2. Start with one private image and expand to 10–20 representative designs if useful. Include outlined SVG logos, transparent PNGs, photos, gradients, fine text and lines, large files and designs intended for light and dark shirts. Keep customer assets, filenames and exports outside the public repository. Reproduce defects with synthetic fixtures.
3. For each case record expected dimensions, inferred scale, transparent margins, knockout losses, halftone detail, split and actual-pixel views, preflight findings, save/reopen, undo and decoded PNG dimensions, density and alpha. Check the supplier's requirements separately. No upload or order is implied.
4. Audit the editor while doing these tasks. Note unclear labels, excessive steps, preview delays, keyboard focus, EN/ES layout and recovery from errors. Consider a desktop-style canvas, inspector and clearer separation of common and advanced controls. Figma, Affinity Designer and CAD tools are interaction references. Decide on a redesign only after identifying friction.
5. Check [#16](https://github.com/jvelez1/romy-dtf/issues/16) for an undoable size suggestion at output limits and [#17](https://github.com/jvelez1/romy-dtf/issues/17) for real SVG export compatibility. Retest against the merged importer before proposing changes. Never silently shrink a design or loosen active-content restrictions.

## Why consider MCP early

The initial UX-first proposal put a broad automation layer after presets, garments, effects, sheets and costs. Its concern was valid. Exposing a changing document model too widely would create unstable client contracts. But waiting until every feature exists would duplicate UI logic and make automation harder to retrofit. A small shared command path is useful for replay, undo, tests and batch work even without AI.

**Proposed first boundary.** Keep Rust as the shared implementation. The current browser owns settings and the host stores one opaque revision-checked project. Before external writes, establish one hosted document authority, stable IDs, typed units, an expected revision, idempotent request IDs, validated atomic edits, history and a v1 migration path. Keep file mode usable independently. Preserve unsaved browser drafts. Start with inspect, resize, undo and a revision notification. Compare the same action from the web UI and a headless client before widening the surface.

**Headless dependency.** Today the browser handles parts of SVG inspection, raster decoding and project handling. A native render command alone cannot open an arbitrary file unattended. Prove import safety, normalization, orientation, color, dimensions and alpha parity on fixtures before exposing headless import or promising identical PNGs. Until then, scope early tools to an already opened document and advertise only working capabilities.

### Candidate MCP v1

Use the [shared command and tool catalog](architecture.md#proposed-command-and-mcp-tool-catalog) as the naming authority. Earlier conversational names below describe user intent and need no duplicate endpoints.

| User intent | Proposed shared tools | Evidence before release |
|---|---|---|
| Open, inspect and measure | `document_open`, `document_state`, `geometry_measure` | Approved project handle, revision, physical dimensions and warnings agree with the editor. |
| Import and resize | `artwork_import_svg`, `artwork_import_png`, `parameter_set` | Approved local input, preserved bytes, linked aspect ratio and clear output limits. |
| Prepare artwork | `knockout_set`, `halftone_set`, `protection_set` | Validated settings shared by UI, CLI and agent. |
| Review and export | `preview_render`, `preflight_run`, `export_create` | Preview and transparent PNG reference the same reviewed revision. Recheck if the document changes. |
| Commit or undo | `commands_apply`, `history_undo`, `history_redo` | One batch creates one undo step. Retries never apply it twice. |

Use an opt-in Rust stdio adapter in Podman with a single local authority. Default to read-only access. Grant edits, artwork reads, previews and exports separately. Confirm destructive replacements and overwrites. Limit files to approved handles. Keep credentials and artwork out of logs. An external AI client may transmit content to its provider. Require informed opt-in before exposing content to it. Keep local-only operation available. Defer Streamable HTTP until a client needs it.

Publish committed events to the web editor. Refresh a clean tab automatically, protect a dirty tab, reject stale writes and recover after missed events. Test Codex and Claude Code separately for discovery, permissions, disconnects, cancellation, duplicate requests and recovery. No compatibility claim until tested.

**Acceptance example.** On an approved design with a removable black region, set width to 280 mm, remove black, set 35 LPI at 22°, enable fine-detail protection and preview at 300 ppi. Check for an empty result or lost features. Wait for review, then export a transparent PNG to an approved destination. Confirm the editor reflects the change and one undo restores the prior state. Garments and advanced constraints are independent of this example.

## Proposed sequence if automation is the priority

| Review point | Candidate scope | Decision before expanding |
|---|---|---|
| A | Integrated validation and UX audit | Fix actual blockers first. Decide whether the highest value is automation, editing speed or visual variety. |
| B | Shared Rust commands and reversible edits | Confirm v1 compatibility, ownership and conflict handling with one editable setting. |
| C | Local MCP v1 and browser synchronization | Demonstrate a useful workflow with authorized clients. Extend each tool only when its operation exists. |
| D | Reusable presets and style controls | Store resolved settings and versions in the project. Changing the library must leave repeat orders intact. Apply a preset in one undo step. |
| E | [Effects Studio v1](effects.md) | Compare Gold and Chrome first. Add Silver as a palette and Vintage as a separate wear operation if approved. |
| F | Additional screens and tonal controls | Choose one pattern, verify coverage, small features, gaps and angle behavior. Keep the circular baseline. |
| G | Measured garments and placement | Start with one measured model, two sizes and a collar anchor. Test a 280 mm design 80 mm below the collar. Keep the mockup out of production output. |
| H | Effects Studio v2 | Evaluate Neon, Glitter, Emboss and Liquid Metal individually against visual references. |
| I | Gang sheets, costs and personalization | Add roll margins, spacing, copies and material utilization. Separate estimated costs and selling margins from measured consumption. Validate CSV names and numbers before batch exports. |
| Later | Advanced automation, parametric constraints, local generation, 3D or other processes | Revisit each only with an operator need and its own acceptance criteria. |

This order expresses a preference. It does not impose MCP as a dependency for presets or a garment model as a dependency for effects. Small usability improvements can follow the audit independently. The [platform phases](roadmap.md) describe engineering dependencies, not a calendar.

## Revisiting the plan

Review the [product scope](README.md), [acceptance records](../acceptance/README.md)
and [MCP design](mcp.md) against the current branch before choosing an unfinished
milestone. Agree on scope and acceptance tests before implementation. Obtain
explicit approval before changing client configuration or transmitting artwork.
