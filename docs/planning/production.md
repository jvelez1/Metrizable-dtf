# Artwork, garment and production specification

[Plan](../../PLAN.md) · [Architecture](architecture.md) · [Acceptance roadmap](roadmap.md)

The [current limits](../../README.md#scope-and-limits) govern e982020. The extensions below describe intended behavior for later approval. Measurement, printability and physical validation are separate questions.

## Import and spatial model

- Current import preserves original bytes and uses content inspection, SVG XML checks and a restricted static subset. It accepts paths, shapes, groups, gradients, links between gradients of the same file and basic clipping. Reject active content, external references, complex unsupported effects and live text with actionable diagnostics. The current renderer produces pixels for inspection. It does not expose an editable SVG layer tree.
- Elements and attributes in the Inkscape, Adobe and Affinity namespaces, and `metadata`, are left out of the copy sent to the renderer. Other foreign elements are refused. Masks, filters, markers and vector effects are refused unless their value is `none`. A `DOCTYPE` without an internal subset is removed before parsing. One with an internal subset is refused.
- Attributes, inline styles and class rules follow one list of paint properties and values, in `src/css.ts`. Each accepted form was compared with Chromium. The renderer paints unknown colors black and drops other values it cannot read, so anything outside the list is refused: `var()`, `calc()`, `!important`, `inherit`, `color()`, `lab()`, slash alpha, decimals in `rgb()` or `hsl()` numbers, quoted `url()` and unknown properties. Text and filter properties are ignored, because they have nothing to act on.
- White space in attributes and class rules, also when written as `&#9;` or `&#10;`, becomes single spaces in the copy sent to the renderer. Otherwise it would miss class names and drop lengths. Unicode spaces in paint values are refused.
- A `style` block may contain up to 2,000 class rules. At-rules and other selectors are refused.
- An SVG without a physical unit opens at an assumed size and asks for the resolution of the original document. The resolution is never inferred, because files from 72 and 300 ppi documents look alike. Accepting a resolution is one undoable step, also when the width does not change. The project stores the width and the step that confirmed it, not the resolution. A physical unit on either axis fixes the size, and pixels on the other axis count as 1/96 in, as in CSS.
- PNG density sets the size only when it is metric and equal on both axes. Orientation metadata before the pixel data swaps width and height to match the browser decoder. Sizes outside 1 to 2,000 mm are limited to that range and ask for confirmation.
- A stored size that exceeds the output limit at the initial 300 ppi is kept as read. Import does not resize the artwork, rewrite its density or suggest a width. Automatic size suggestions are deferred to a dedicated issue.
- For future editable SVG, retain an immutable source and map supported elements to stable IDs, path segments, paint servers, fill rules, opacity, masks, clips, nested groups, transforms and asset handles. Preserve Bézier curves. Resolve allowed local fragments with cycle detection. Never fetch linked resources. Use supplied fonts only with suitable rights. Report missing fonts and provide a user-approved outline or raster fallback.
- For PNG, preserve dimensions and density metadata where valid. Without trustworthy physical sizing ask the operator to confirm. For JPEG, TIFF and WebP handle orientation, profiles, alpha conventions and multiple pages or animation explicitly. For PDF require a page, box and flattening policy. For DXF require drawing units, planar orientation and closed-contour decisions. Sandbox complex decoders with time and expansion limits.
- A multiple-file drop should summarize accepted files, duplicates, name conflicts and rejected features before placing assets. Deduplicate original bytes by hash. Keep separate document instances for different transforms and processing.

### Measurement contract

Use integer micrometres for committed physical dimensions and binary64 for curves and intermediate transforms. Convert display units at the interface. One centimetre is 10 mm, one metre 1,000 mm and one inch 25.4 mm. Raster pixels require a declared density. CSS absolute units use 96 CSS px per inch. Screen zoom and device pixel ratio affect the viewport only. Follow the [SVG coordinate specification](https://www.w3.org/TR/SVG2/coords.html) and [CSS units](https://www.w3.org/TR/css-values-4/#absolute-lengths).

Map the viewBox origin and extent to its viewport, respecting preserveAspectRatio, alignment and meet/slice or independent scales. Compose parent, local and placement matrices in a documented order. Keep garment coordinates in mm, x rightward and y downward, with explicit origins and clockwise display angles. Use inverse transforms for picking. Flag singular transforms. A bare viewBox cannot establish the intended print width. Include original transparent margins unless explicitly trimmed.

| Quantity | Definition and test |
|---|---|
| Output pixels per axis | Round physical mm × PPI / 25.4 once. Error at most half an output pixel relative to the committed dimension. 254 mm at 300 ppi gives 3,000 px. |
| Effective source sampling | Original raster pixels × 25.4 / placed mm. Check both axes and worst local stretch for transformed assets. Enlarging cannot restore lost detail. |
| PNG density | Round PPI / 0.0254 to integer pixels per metre with unit metre in both axes. At 300 ppi this gives 11,811. Verify downstream interpretation. |
| Geometry bounds | Transform curves and evaluate extrema including internal derivative roots. Separate control hulls, axis-aligned bounds and oriented bounds. |
| Painted and visible bounds | Expand for joins, caps, mitres and stroke transforms. Intersect clips. Resolve masks, opacity and effects using a declared sampling resolution and alpha threshold. Show the selected bounds mode. |
| Length, angle and area | Analytic lines and arcs where possible. Adaptive curve integration with recorded error tolerance. Distinguish open length, closed perimeter, signed area, filled union with holes and raster alpha coverage. |
| Interactive tolerances | Define snapping in screen pixels and convert to document distance at current zoom. Keep numerical epsilon, flattening error and manufacturing limits separate. Establish tolerances with fixtures before release. |

Proposed editing includes translation, proportional or independent scaling, rotation, reflection, anchor alignment, equal distribution, rulers, guides, grid and dimensions. Show the pivot and transformed dimensions. Validate offsets, joins, winding, self-intersections and tiny islands for booleans. Report degenerate outcomes without corrupting the last valid revision.

## Parametric construction

Represent named inputs as typed values with explicit dimensions. Parse a small allowlisted expression language with arithmetic, references and bounded functions. Reject invalid units, undefined names, cycles, division by zero, nonfinite results and excessive depth. Never evaluate arbitrary scripts.

Each feature has a stable ID, operation type and schema version, ordered input references, parameters, coordinate space, enabled state and output references. Build a directed acyclic graph. Use stable topological order, invalidate affected descendants, and hash inputs, assets, profiles, renderer version and numeric policies for caching. Suppression must define a pass-through or block dependents. Reordering cannot violate dependencies. Undo records intent. Persist checkpoints plus a replayable edit log and retain the last successful render when an edit fails.

**Rebuild fixture.** Import at 250 mm width, add a fixed 2 mm outside contour, remove selected colors and screen at 35 LPI. Increase the base width to 300 mm. Recompute the contour in physical space. Preserve 2 mm and 35 LPI, recalculate dependent placement and regenerate the raster. A contour defined proportionally would scale. Preserve that distinction in the inspector. Use directed anchor and dimension relationships initially. Consider a full constraint solver only for demonstrated simultaneous constraints.

## Color and screening

Separate document color, source profile, garment swatch, display simulation, encoded output and measured print. The baseline uses RGB/HEX and exports sRGB RGBA8. A profile warning does not establish correct conversion. Future HSL edits should convert explicitly to working RGB. Manage Lab comparisons with declared white point and adaptation. Test perceptual distance such as ΔE00 for non-neutral garment knockout with adjustable transition widths, protected regions and side-by-side previews. Never infer measured garment reflectance from a screen color. For calibrated CMYK, separations or spot channels choose a capable output format and approved ICC or named-ink mapping. Keep output intent, rendering intent and proof conditions with the profile.

### Baseline Rust kernel

1. Decode to straight sRGB RGBA8. Convert premultiplied samples once at their boundary. Preserve zero-alpha pixels. Never composite the preview background into the export.
2. Measure the greatest absolute channel difference to each enabled target. Black uses the maximum channel. White uses 255 minus the minimum. At zero tolerance match exactly. Otherwise use a smooth falloff across the selected percentage of 255. A translucent pixel whose difference is below one premultiplied 8-bit step also counts as exact, because browser canvases and the SVG renderer return it slightly off its source color. Opaque pixels must be identical. Combine by maximum match. Multiply source alpha by one minus the match.
3. Fine-detail protection estimates narrow positive features from opposed samples of the original alpha at a radius near 0.22 mm, with a one-pixel minimum. Glow protection uses partial opacity and chroma. The strongest weight attenuates reduction. Neither classifies text or reverses a deliberate knockout. Opaque linework inside an opaque background may require additional contrast detection.
4. Desired coverage equals remaining alpha × [1 − reduction × (1 − protection)], using normalized quantities. With screening off this remains continuous. With screening on, rotate pixel centers into a repeating grid. Compare desired coverage with the fraction of a unit cell inside the centered circle passing through that position. Subtract the four circular segments beyond the square for radii above half a cell. A fixed phase of 3/8 and 1/8 pixel keeps whole-pixel cells at 0° and 90° from sampling mirrored positions with equal ranks. Squares, diamonds of two proportions, ellipses, lines and crosshatch rank positions by the same rule, the fraction of the cell each shape covers. A project stores the shape only when it is not the circle.
5. Hard screening chooses binary alpha for sampled cells. Smooth screening uses a pitch-dependent transition, narrowed near zero and full coverage so mean tone is preserved, and blends protected pixels back toward continuous coverage. Solid areas need some reduction to acquire dots. Zero and full coverage remain endpoints. Draft cells below two samples are shown continuously. The final planner requires at least three samples per cell. Whole-pixel cells at 0° or 90° have only pitch² distinct samples, so hard tone can still miss by up to about 11 points at three samples and 2 at ten. Solid fields tested at 22° and 45° stay within one point.
6. Reduction can differ for shadows, midtones and highlights. Encoded Rec. 709 luma of the source color selects the value, linearly between black, 50% and white. Fine-detail strength and stroke width are adjustable. The defaults are 100% and 0.22 mm.
7. Edge cleaning runs first. An opaque pixel beside a removed background that fits a straight mix of that background and a color further inside, within 10 of 255 levels, gets the inner color and its share of the mix as opacity. Translucent pixels take the color of the nearest solid pixel. Both look up to 0.25 mm away, at most 4 pixels. A real tint on that line next to the background is also treated as a mix. Pixels below the faint limit are removed after knockout.
8. The stochastic screen gives every cell of a 128 × 128 blue-noise tile its own rank. One cell is one dot, the requested size rounded up to whole output pixels. The tone at the center of a dot decides all of it, so gradients never split dots. Artwork outlines still cut them. LPI and angle do not apply.
9. Wear multiplies coverage before screening with seeded value noise in millimetres, so the pattern does not depend on zoom or resolution. It also makes round and line screens ragged. Protected detail is spared. Ink is lost on purpose, and the reported coverage includes it.
10. A custom pattern is the middle square of an image on white, reduced to 64 × 64 grey levels. Its positions fill from dark to light in 32 steps, and equal ones from the middle of each area, so any image keeps the requested tone. The project stores each pattern once and refers to it from the undo steps, at most 8 in a history. The render command carries it between the header and the pixels.

**35 LPI at 300 ppi** gives 300 / 35 ≈ 8.571 samples and 25.4 / 35 ≈ 0.726 mm per cell. Preserve the fractional pitch to avoid drift. LPI is screen frequency. PPI is artwork sampling. Printer addressability in DPI is a separate device property. For an isolated circular dot occupying fraction f before cell-edge contact, diameter is 2 × pitch × √(f / π). This estimate ceases to describe connected regions. Analyze minimum positive and negative features on the final raster and compare against measured profile limits.

### Proposed extensions and rendering

For outsourced DTF, follow the [digital effects contract](effects.md#editing-and-rendering-contract). The supplier receives a single transparent PNG. Metallic highlights, textures and relief are drawn into the image. Keep the garment preview and any lighting simulation outside the production file. Specialty transfers, separate plates and material-specific processing are out of scope for this workflow.

Add localized masks, separate black/white tolerances, shadow/midtone/highlight ramps, contrast and clipping, edge and highlight protection, calibrated gain curves and shape-specific thresholds. Compare circles, lines, diamonds, squares, crosses, seeded stochastic screens and grayscale rank tiles. Record phase, seed, angle and coordinate anchor. Evaluate each for mean coverage, aliasing, moiré, highlight loss and minimum gaps. Never assume a shape across different devices behaves identically.

Use raster screening for pixel handoff. Vector dot generation can create excessive geometry, so reserve it for bounded workloads requiring scalable separations. A hybrid preserves upstream vectors and rasterizes at the final physical size. For large outputs, process tiles using global coordinates and neighborhood halos. Prove tiled and full-frame agreement before enabling parallel execution. Profile CPU scalar, SIMD, bounded Rayon and optional GPU using identical fixtures.

The editor should keep the artwork central, with tools above, an inspector at the side and a compact status line. Current original, split and processed views, checkerboard, dark and light swatches and actual-pixel inspection support the review loop. Future object and layer tree, operation timeline, garment, color and production panels should be collapsible. Keep common controls visible and specialist controls progressively disclosed. Provide keyboard equivalents, visible focus, accessible labels, localized unit formatting, light and dark themes, reduced motion and error text independent of color. Treat 2D mockup texture, shadows, warping and any future 3D scene as a separate visual pass. Preserve a clean production view.

For navigation transform already-rendered textures locally. Use SVG or DOM handles for guides and selection, Canvas 2D for bitmap layers, and optional WebGL/WebGPU for compositing after profiling. Cache visible tiles by revision and scale, debounce edits, prioritize the viewport, render progressively, cancel obsolete tasks and reject stale results. Label draft approximations.

## Garments, variants and placement

Store manufacturer, model, SKU, product category, template revision, size chart, measured dimensions, tolerances, fabric composition, weight and supported process profiles. Colorways include display swatch, supplier identifier and optional measured data. A variant joins size, color, surface geometry and production restrictions. Never infer physical dimensions from a size label across suppliers.

Support T-shirts, hoodies, sweatshirts, polos, jackets, trousers, caps, tote bags, aprons and extensible product types. Each front, back, side, chest or sleeve surface has a local origin, calibrated image or vector template, anchors, printable polygons, seams, restricted polygons and optional bleed/safe margins. Let users create, duplicate, calibrate and version their own templates. Pin template revisions to projects.

A placement references artwork, surface, pivot, physical size, rotation, anchor offsets, alignment, z-order and sizing policy. Offer fixed physical size or explicit scaling relative to a reference measure. Centering and manual placement must preserve inspectable coordinates. Validate multiple placements, collar and edge clearances and overlaps on every size. Names and numbers are variant inputs with font and overflow checks. A template revision change requires a preview of affected orders.

## Profiles, preflight and output

A profile records process, material, machine or supplier, version, provenance, units, validation thresholds, allowed formats, orientation ownership, proof status and observations. Unknown values stay unknown. Keep provisional settings distinct from values measured with a specific combination of film, RIP and substrate.

| Process | Rules to configure before enabling |
|---|---|
| DTF | Source sampling, transparency, minimum dots/gaps, film size, white generation and mirroring by one agreed stage. First handoff is an unmirrored transparent PNG. |
| DTG | Fabric and pretreatment, platen limits, white base, profile and soft-edge behavior. |
| Screen printing | Ink and spot plates, mesh-specific detail, screen angles, trapping, registration and marks. |
| Sublimation | Compatible substrate, mirror responsibility, bleed, ICC conversion and light-substrate assumptions. |
| Heat transfer vinyl | Closed cuts, weedable details, layer order, mirror ownership and registration. |
| Digital printing | Page boxes, bleed, allowed channels, output intent, supported PDF/TIFF settings and marks. |
| Laser cutting and engraving | Geometry, units, closure, duplicate paths, layer intent, material restrictions and process-specific tolerances. No machine commands. |

Preflight results contain stable rule ID, severity, affected object or region, observed value, unit, threshold, provenance, suggestion and validated revision. Informational findings explain assumptions. Warnings require review. Errors block production export until resolved. Never silently change size, colors, mirror state or geometry. Revalidate after edits.

Current checks cover import restrictions, size and sample limits, inferred scale, source/output resolution warnings, reference sheet orientation, missing transparency, potential soft alpha and empty final output. Later add effective resolution by object, suspicious pixelation, text height, minimum stroke, positive dots, negative gaps, unsupported fonts, missing ICC conversions, incompatible settings, overlaps, bleed and restricted garment areas. Warn when a limit cannot be evaluated. Avoid a universal pass threshold.

Use [PNG density and color metadata](https://www.w3.org/TR/png-3/). Future SVG export preserves supported vectors, outlines or embeds licensed text appropriately and identifies raster effects. TIFF needs explicit bit depth, alpha and profile handling. PDF needs page boxes, transparency, spot and separation checks. DXF needs units, layers and closure checks. Generate collision-safe filenames containing design, variant, size, revision and profile when appropriate. Keep marks outside the art unless explicitly requested.

[DTI por Metros' transfer listing](https://dtipormetros.com/products/dtf-por-metros-impresiones-de-alta-calidad) describes 56 × 100 cm, 300 ppi and transparent PNG or PDF alongside a CMYK request. Confirm how the [separate builder](https://dtipormetros.com/products/gang-sheet-builder-dtf) handles individual sRGB artwork, size, white ink and mirroring. No upload or physical result is recorded.

## Batch, film and cost

Import designs and CSV rows with preview, explicit column mapping, safe filename generation, quantity limits, missing glyph checks and row-level errors. Freeze inputs, profile and renderer version. Plan one resumable job per variant with progress, cancellation, retry, failure reason, output checksum and manifest. Retry only unfinished work. Prevent concurrent workers overwriting a completed output.

For gang sheets define roll width, allowed lengths, margins, clearance, marks, allowed rotations, orientation and copies. Begin with deterministic shelf packing sorted by height, then compare rectangle packing such as MaxRects. Sorting costs O(n log n). Scanning all existing shelves can take O(n²). Exact optimization is combinatorial. Irregular outline nesting requires robust offset polygons, collision tests, a time budget and deterministic tie-breaking. Always independently verify placement count, bounds, spacing and non-overlap. Keep manual overrides and show unused space.

Sum normalized output alpha times pixel area for a digital coverage estimate. Track fully transparent, partially covered and geometric union area separately. Define film utilization as occupied area / (purchased width × billed length). State whether occupied means contour union or allocated rectangles. Waste follows the same convention. Compute variable cost from billed film, garments, consumables, labor and setup allocations. Separate estimated from measured consumption. For a target gross margin m below one use cost / (1 − m). Markup uses cost × (1 + markup). Record currency, rounding, rejects and minimum order assumptions.
