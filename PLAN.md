# RomyDTF · product and engineering plan

**The reduced P0 software MVP is complete through [checkpoint 7](CHECKPOINTS.md).** Supplier proof is optional and requires separate approval. Review the evidence and limitations before choosing a P1 feature. The first signed implementation is [e982020](https://github.com/jvelez1/romy-dtf/commit/e982020b28a98aab67a66c3590800a7bf190e613). This planning record consolidates the original brief, research and later scope decisions. It summarizes decisions and requirements in project form. The conversation itself is outside this record. Where the original proposal and the smaller release differ, the smaller release governs current work.

| For this question | Read |
|---|---|
| How would Codex and Claude Code work with the editor? | [Local MCP plan in Spanish, demos and acceptance gates](docs/planning/mcp.md) |
| Where can I resume without choosing a feature today? | [Post-MVP options, AI workflows and proposed sequence](docs/planning/next.md) |
| What can I try, and how do I rebuild it? | [README](README.md) |
| What passed, what remains, where do we stop? | [Acceptance checkpoints](CHECKPOINTS.md) |
| What did the references teach us and why this stack? | [Research and alternatives](docs/planning/research.md) and [component notices](THIRD_PARTY.md) |
| How do state, geometry, rendering, deployment and automation fit together? | [Technical architecture and contracts](docs/planning/architecture.md) |
| What determines whether an output is usable? | [Artwork, garment and production specification](docs/planning/production.md) |
| Which effects can we prepare for outsourced DTF? | [Effects Studio, digital finishes and acceptance criteria](docs/planning/effects.md) |
| What might we build next and how do we accept it? | [Phases 0–12, quality gates and decisions](docs/planning/roadmap.md) |

## Product direction

Give a designer or print operator an editable, physically sized design that can be regenerated, checked and handed to a production partner. The first user prepares individual designs for an external DTF builder. The broader product should serve print shops, DTF and DTG operators, graphic designers, screen printers and garment personalization teams. Preserve original artwork and the rules that produced each variant.

### Confirmed constraints

- Rust core and application backend. Browser first. All application services local in Podman. First acceptance host is macOS on Apple Silicon. A self-contained browser file is a supplementary way to inspect the editor with no service running.
- No required account, outbound rendering, hosted database, remote authentication, API subscription, external fonts, analytics or AI at runtime. Prepare dependencies beforehand. Keep projects, previews, credentials and exports local.
- Own the implementation and visual identity. Use other products as references. Verify permissions before incorporating third-party material. Keep control of substantial corrections, destructive operations, external transfers and purchases with the operator.
- Start with one SVG or PNG and export one transparent PNG for manual placement in the supplier’s builder. No printer or RIP has been validated. Avoid claims about color matching, reduced ink consumption, breathability or print quality without evidence.
- Printing is outsourced. All planned DTF styles must be reproducible as ordinary color and transparency in a single PNG. Gold and chrome are simulated. Specialty materials and physical finishing workflows are excluded from the current product.
- Work one agreed checkpoint at a time. Report changes, test evidence, limitations and the next decision. Pause before a new feature. Publication of source code gives no permission to send project assets.

### How the scope changed

The initial concept included a basic garment, placement, editable operation history and a small MCP interface in the first usable product. The smaller MVP prioritizes artwork preparation. Garments and MCP remain planned. Current undo snapshots preserve editable settings. They do not yet represent a named dependency graph. A preview background does not select a garment or modify the export.

### Primary workflows

1. **Prepare a transfer.** Import, confirm source dimensions and margins, choose a physical width, set output sampling, remove selected colors, adjust coverage and screening, inspect over transparency and contrasting backgrounds, run checks, save a project and download the individual PNG.
2. **Revise a repeat order.** Reopen the original bytes and settings, change width, inspect the rebuilt image, compare and export under a new name. Recheck size in the builder. Preserve each approved project outside the rolling autosave slot.
3. **Plan a garment run later.** Choose a measured model, size, color and surface. Define collar or seam offsets. Apply one of the sizing policies, inspect each affected variant and approve exceptions.
4. **Automate later.** Use the same typed operations from UI, scripts or an authorized local MCP client. Generate variants, validate, queue outputs and produce a manifest. External AI access is a separate opt-in.

## Priority matrix

P0 is the reduced MVP including acceptance work. P1 describes the proposed first professional release. P2 is advanced functionality. P3 is future exploration. Priority indicates intended scope, not delivery status or authorization.

| Area | P0 | P1 | P2 | P3 |
|---|---|---|---|---|
| Runtime | Apple Silicon, rootless Podman, localhost, offline resources, file preview | Linux acceptance, backup and restore, migration and update tests | Windows VM acceptance, optional acceleration | Standalone desktop shell |
| Import and assets | Static SVG subset, PNG, single original, size and security checks | Multiple imports, JPEG, TIFF, WebP, deduplication, richer SVG and font diagnostics | PDF pages, DXF units, embedded rasters, licensed fonts and editable text | Other interchange formats by demand |
| Editor | Dark EN/ES workspace, linked mm dimensions, rulers, zoom, pan, picker, split and exact view, shortcuts | Object tree, inspector, selection, direct transforms, snap, guides, grid, light theme, accessibility audit | Timeline editing, constraints, annotations, batch workspace | Deformed fabric and optional 3D view |
| Design | Original plus reversible settings, undo/redo | Named inputs, layers, physical units, alignment, basic expressions and suppressible operations | Relational geometry, booleans, offsets, distributions, variants, advanced solver if justified | Multiplayer only after separate review |
| Garments | Preview swatches only | Measured templates, swatches, size variants, anchors, front/back placements and bounds | Multi-surface personalization, custom libraries, calibrated mockups | Simulation |
| Processing | Color knockout, tolerance, coverage reduction, round alpha screen, angle, LPI, smoothing, detail/glow heuristics | Reusable presets, per-color and tonal controls, highlights, alternate patterns, measurable feature limits | Editable masks, stochastic and custom screens, calibrated dot gain, spot separations | Device-specific experimental models |
| [Digital effects](docs/planning/effects.md) | No additions to MVP | Simulated Gold and Chrome, color maps, vintage wear and reusable recipes | Liquid metal, light, relief and textile illustrations, masks and variants | Optional fabric preview research |
| Color and output | RGB/HEX, sRGB transparent PNG, unmirrored, density metadata, essential checks | Palettes and HSL, calibrated conversions where available, SVG/TIFF, profile rules and reports | Lab matching, ICC proofing, CMYK/spot workflows, PDF and DXF | Additional device integrations by demand |
| Storage and automation | Portable project, one hosted autosave slot, conflict detection, shared Rust render operation | Project catalog, revisioned commands, CLI, local MCP subset, event stream, persistent jobs | Streamable HTTP if needed, CSV, batch exports, gang sheets, nesting, cost estimates | Optional local language model and assistant panel |
| Production | DTF artwork handoff | Verified profiles where evidence exists, process-specific preflight | DTG, screen printing, sublimation, vinyl, digital workflows | Laser and engraving profiles, further manufacturing processes |

## Continuity rules

When a decision changes, record the date, rationale, replaced decision, impact on existing projects and the evidence required for acceptance. Keep the scope table, architecture and checkpoint status consistent. Link each finished checkpoint to its commit or test report and preserve uncertainty where a test could not run. Do not silently interpret a proposed setting as a verified supplier requirement.

Git protects tracked source, lockfiles, tests, notices and these documents. It excludes generated builds, dependencies, temporary results, private artwork projects and Podman data. Export editable project copies and back them up separately in private storage. Rebuild the editor from the tracked source using the [build instructions](README.md#development-and-verification).
