# Research record and technology choices

[Plan](../../PLAN.md) · [Architecture](architecture.md) · [Roadmap](roadmap.md)

These notes preserve the reasoning behind the implementation baseline and the alternatives to revisit. No throughput measurements or support guarantees are implied. Check licenses, maintenance, advisories, feature flags, platform targets and transitive dependencies for the exact release before adoption.

## Espadan-DTF-Studio

Read-only review of the local checkout at revision `6ed31ffc49266a300ad9c58486a8af665c3738d1`. The [public upstream](https://github.com/imanshirani/Espadan-DTF-Studio) is a reference. A different checkout may have changed. No reference application execution or source modifications were required.

| Evidence in the checkout | Observed behavior or limitation |
|---|---|
| README, CHANGELOG, Screenshot, .github | Product overview, change history, desktop examples and funding information. No tracked automated tests or test workflow located at this revision. |
| requirements.txt | NumPy 2.x array math, Pillow from 11.3 up to but excluding 13 for image operations, PyQt6 from 6.4 up to but excluding 7 for the UI. |
| main.py, halftone_ui.py, style.py | Controller, Qt widgets and visual styling. Timed edit coalescing, threaded render, pending requests, interruption, revision checks and preview backgrounds. An estimated alpha change is displayed. Save uses the processed result. |
| presets.py | Built-in starting points for unprocessed, dark/light fabric, neon and fine detail. Validated JSON settings, ranges, choices and custom mask path. No embedded source design. Path references limit portability. |
| halftone_core.py | Pillow EXIF orientation, RGBA conversion, optional Lanczos resize, full input/output and optional detail arrays. Processing in 256-row strips bounds some intermediates. Cancellation is checked between strips. |
| halftone_library.py | Periodic dot, square, diamond, line and cross functions. Custom image masks are sampled in the core. |
| Import and export | UI offers PNG, JPEG and TIFF raster sources, PNG or JPEG masks, and PNG export with available resolution and ICC metadata. No editable SVG scene in this workflow. |
| Licensing | An MIT badge appears in the README. No standalone license file was found in the reviewed tree. Obtain clear permission and verify attribution terms before any direct reuse. The implementation uses independent Rust code and original assets. |

### Processing findings

- Requested width in centimetres is divided by 2.54 and multiplied by output sampling density. Height follows aspect ratio. The optional resize path caps the result at 60 million pixels. LPI derives a cell pitch from samples per inch divided by lines per inch, with a three-sample floor.
- Luma uses 0.299, 0.587 and 0.114 channel weights. Black distance is the largest RGB channel. White distance is 255 less the smallest channel. Each tolerance maps a percentage to a channel range with a minimum denominator of one. A linear ramp fades matching alpha. Glow protection can attenuate the match.
- Local bright and dark strokes are inferred from grayscale opening and closing after compositing on neutral gray. An alpha opening finds narrow foreground elements. A smooth transition converts contrast to a protection weight. It cannot recognize text semantically.
- Glow combines dark saturated areas and partially transparent edges. Highlights use a separate brightness ramp. Reduction targets all pixels, black matches, white matches or their union. Optional shadow, midtone and highlight weights vary reduction across brightness. The strongest protection reduces its effect.
- Rotated coordinates retain global row position. Circular thresholds account for the intersection between a circle and its square cell. Square and diamond shapes use area ranks. Lines and crosses use periodic trigonometric functions. A grayscale tile uses its own alpha to drive empty mask regions toward white.
- Thresholds are compressed into the central 90% of the range. Hard comparisons or a narrow linear transition screen tone with special handling for zero and one. Alpha mode keeps RGB. Grayscale mode screens luminance and can screen reduced alpha. Optional smooth-edge blending protects detail and limits bright halo specks.
- Mean alpha relative to the source estimates digital coverage change. Printer ink, white generation and cured transfer feel remain unknown.

**Adaptation decisions.** Keep physical pitch, cancellable previews and original artwork. Use a shared Rust kernel, selectable custom RGB knockout, physically referenced detail tests, explicit preview fidelity and independently decoded output checks. Compare continuous and binary alpha with physical samples. Validate alternate shapes against measured area curves before claiming equal tone. See [production math](production.md).

## SolidCraft

[Product](https://solidcraft.io/) · [official guide](https://docs.solidcraft.io/) · [command reference](https://docs.solidcraft.io/reference/commands.html)

SolidCraft documents a Rust parametric CAD engine accessible from interactive, headless and agent workflows. A parameter change rebuilds a feature timeline. The command reference exposes typed parameters, expressions and command identifiers. CLI scripts and MCP share the application command surface. The guide states MIT OR Apache-2.0. Verify any individual file and dependency before reuse. No source or visual material is required here.

| Useful idea | Original 2D interpretation |
|---|---|
| Named dimensions and editable features | Lengths with units, anchors, contour offsets and screen pitch. Preserve expressions and rebuild dependent edits. |
| Shared commands and generated reference | One registry drives form validation, scripts, CLI, tool schemas, user documentation and replay tests. |
| Headless and attached operation | Use a separate isolated project for standalone processing or connect to the running authority. Prevent two writers to one store. |
| Model-assisted editing | Resolve IDs from inspection, propose a bounded change set, show a preview and diagnostics, obtain approval where required and commit against the expected revision. |

A 3D solid kernel and general sketch solver add cost without improving single-artwork export. Start with explicit dimensions and directed dependencies.

## Stack evaluation

Links point to project documentation or upstream sources. Current versions live in the lockfiles. Other entries are candidates only. License families below are screening notes. Distinguish wrapper, underlying library, font and transitive terms.

| Candidate | Strength and environment | Cost or risk and decision |
|---|---|---|
| [Svelte](https://svelte.dev/) + TypeScript, MIT | Native DOM controls, keyboard interaction, localized inspector and canvas integration. Compiles to local assets. | Selected. Keep the TS/Rust data boundary tested. Node is build-time only. |
| [React](https://react.dev/), MIT | Broad component and testing ecosystem for desktop browsers | More state conventions to choose. No current benefit from a rewrite. |
| [Leptos](https://github.com/leptos-rs/leptos), [Dioxus](https://github.com/DioxusLabs/dioxus), [Yew](https://github.com/yewstack/yew) | Rust reactive DOM, multi-target UI and component-based WASM respectively. [Leptos lists MIT](https://github.com/leptos-rs/leptos/blob/main/leptos/Cargo.toml). Dioxus and Yew offer MIT/Apache options. | Useful if Rust-only UI becomes important. Evaluate compile times, accessibility, browser integration and ecosystem churn with an inspector prototype. |
| [egui](https://github.com/emilk/egui), MIT/Apache | Immediate-mode native and web drawing for custom tools | Additional work for DOM text, focus, forms and assistive technology. Desktop experiment only. |
| Rust standard library | Current bounded render ABI, small HTTP surface and atomic file writes. Native Linux container plus wasm32 core. | Manual HTTP parsing requires scrutiny. Avoid expanding the bespoke parser for streaming, authentication or general APIs. |
| [Axum](https://github.com/tokio-rs/axum), [Tokio](https://tokio.rs/), [Tower](https://github.com/tower-rs/tower), [Serde](https://serde.rs/) | Routing, async I/O, middleware and typed serialization. First three generally MIT, Serde MIT/Apache. | Recommended when multi-document and event APIs are authorized. Keep CPU work off async executors. Compare Actix Web if measured needs justify it. |
| [resvg and usvg](https://github.com/linebender/resvg), [svgtypes](https://github.com/linebender/svgtypes), [tiny-skia](https://github.com/linebender/tiny-skia) | SVG normalization, token parsing and CPU rasterization. Current browser uses the [resvg-js](https://github.com/yisibl/resvg-js) WASM wrapper under MPL-2.0. | Normalization loses authoring semantics. Retain the source separately. Check upstream MIT/Apache and BSD-style notices separately from wrapper terms. |
| [kurbo](https://github.com/linebender/kurbo), [lyon](https://github.com/nical/lyon) | Curve primitives and measurement versus tessellation for vector display. MIT/Apache families. | Prototype topology separately. Require adversarial tests for booleans and offsets. Quantize only at declared boundaries. |
| [image](https://github.com/image-rs/image), [Rayon](https://github.com/rayon-rs/rayon), SIMD | Candidate native decoding, CPU parallelism and inner-loop optimization. Check MIT/Apache options and codec-specific licenses. | Start with scalar Rust. Benchmark stripes before parallelism. Avoid copying full images per thread. Keep single-thread WASM fallback. |
| [wgpu](https://wgpu.rs/), WebGPU, WebGL | GPU preview acceleration with a portable Rust abstraction. wgpu offers MIT/Apache terms. | Device support, driver variance, VM access, readback and color parity need tests. Canvas 2D and CPU remain baseline. |
| [SQLite](https://sqlite.org/), [SQLx](https://github.com/launchbadge/sqlx), [redb](https://github.com/cberner/redb) | SQLite’s public-domain engine supports relational metadata. SQLx offers MIT/Apache bindings. redb is a Rust key-value alternative. | One file is sufficient now. Prefer SQLite for joined project, variant and job queries later. A synchronous binding on a dedicated thread may cost less than an async pool. |
| [Official Rust MCP SDK](https://github.com/modelcontextprotocol/rust-sdk) | [Apache-2.0 workspace](https://github.com/modelcontextprotocol/rust-sdk/blob/main/Cargo.toml). Candidate for [stdio and Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports). | Pin protocol and SDK versions together, review license and interoperability, and keep transport details outside the document model. |

For every future dependency, record the pinned version, maintenance activity, advisory status, required target builds, offline preparation, binary impact, license obligations and removal path. Reassess risk before distributing an image or binary. Public visibility alone does not establish a project licensing decision.
