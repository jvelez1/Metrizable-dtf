# Effects Studio for outsourced DTF

[Product plan](../../PLAN.md) · [Roadmap](roadmap.md) · [Production rules](production.md) · [Architecture](architecture.md)

## Product decision · 2026-12-15

Printing is outsourced. Design for the standard full-color DTF order the operator can place today. The deliverable is **one transparent PNG per design** for manual placement in the supplier’s builder. Every approved visual effect must work as ordinary color and alpha in that file. Keep processing local. No artwork upload, supplier API, printer, RIP control or equipment purchase is part of this feature.

This is a post-MVP proposal. The existing editor already handles knockout, coverage, a circular alpha screen, and detail and glow protection. Protecting an existing glow does not create one. Existing projects keep their current appearance. The effects catalog below is proposed work.

**Example order.** A designer imports one transparent logo, sets its width to 280 mm and wants two versions for black shirts. They try Gold and Chrome, adjust the light bands and compare both over black and transparency. Each version can be saved as an editable project copy and exported separately at 300 ppi, about 3,307 px wide. The highlights are fixed in the image. Moving the shirt will not move them. The background swatch is excluded. Confirm size again in the builder.

## Proposed catalog

Priorities indicate sequencing. Each row is a family of candidate styles. Select a single testable effect per implementation issue.

| Priority | Family | Looks and controls |
|---|---|---|
| P1 | Color and simulated metal | Start with **Gold** and **Chrome**. Map tones or a directional gradient across the artwork to editable shadows, midtones and highlights. Use the same controls for silver, rose gold, copper, bronze, black chrome and titanium. Include duotone, tritone and posterization. |
| P1 | Vintage and distressed | Fading, cracked ink, worn edges, grunge, scratches, grain, dry brush, washed, bleached and photocopy looks. Separate color fading from real alpha cutouts. Control amount, feature scale, edge bias and seed. |
| P1 | Print preparation | Reusable recipes, selective color and tonal controls, fringe cleanup, protection of fine details, lines, diamonds, squares and crosses. Reuse the [screening rules](production.md#color-and-screening). |
| P2 | Shaded surfaces | Liquid chrome, molten gold, brushed metal, gold leaf, simulated iridescence, rust, glass, gel, bubble, plastic, bevel, emboss, deboss and extrusion. Derive shading from contours, distance fields and simulated light. No physical height. |
| P2 | Light and graphic color | Neon appearance, inner and outer glow, bloom, chromatic shifts, glitch, RGB split, aurora, fire, ice, smoke and plasma. Control radius, tint, falloff, channel offsets and alpha. |
| P2 | Textures and textile illustrations | Embroidery, chenille, patches, woven labels, knit, denim, leather, velvet, carbon fiber, camouflage, sequins, rhinestone and glitter illustrations. Use directional strokes and repeatable textures. Require owned or redistributable assets. |
| P2 | Screens and print styles | Ellipses, waves, crosshatch, honeycomb, stochastic and hybrid screens, blue noise, ordered and error-diffusion dithering, stippling, mezzotint, newspaper and risograph looks. Explore custom rank tiles and logo-shaped marks with minimum feature checks. |
| P2 | Local edits and variants | Editable object or region masks, protection masks for text, named recipe variants and batch application once the corresponding document and job features exist. |
| P3 | Optional preview research | More realistic lighting or fabric previews must remain separate from the fixed exported image. |

## First deliverable after MVP approval

**One logo, two digital finishes.** Start with Gold and Chrome using one gradient-map operation. Other families can wait. This first increment needs neither a garment model nor a general layer editor.

1. Select the artwork and choose a finish in English or Spanish. Label the presets **Gold (simulated) / Oro (simulado)** and **Chrome (simulated) / Cromo (simulado)**. Show a short explanation of fixed printed highlights in the picker and export review.
2. Default to a directional gradient across the visible artwork bounds so a solid black or white logo has variation. Offer source luminance for shaded artwork. Keep transparent margins in the output dimensions. Define behavior for empty and one-pixel bounds.
3. Adjust direction, band placement, palette and intensity. At zero intensity or when disabled, restore the previous image exactly. Gold uses warm bands and Chrome uses contrasting neutral bands. Keep alpha unchanged for this operation. Retain the original bytes and print settings.
4. Compare original and processed artwork, inspect at actual pixels, undo and redo, save a copy, reopen and export. Use distinct suggested filenames per look. Never overwrite an earlier variant silently.
5. Demonstrate both looks on a one-color silhouette, a shaded logo and a transparent PNG with anti-aliased edges. Record digital results separately from any future supplier proof. Stop for review.

## Editing and rendering contract

- **Ordering.** Use the original color for source knockout so a new dark chrome band is not accidentally removed. Preview the resulting silhouette before styling. If removing black empties a black logo, block export and suggest disabling that knockout. Apply creative color and texture operations next, then coverage reduction and one final production screen. Warn about double screening if a decorative dot pattern is already present.
- **Reversibility.** Begin with one optional style. Grow into an ordered list with stable IDs, versions, enabled flags, editable parameters, units, optional mask references and saved seeds. Allow reordering within compatible stages. Store resolved preset values in each project so a library update cannot change a repeat order. Make a recipe application one undo step.
- **Geometry and transparency.** Declare sizes as fixed millimetres or fractions of the artwork bounds. Regenerate from the original on resize. Preserve holes and transparent edges. Only an explicitly enabled operation may extend the silhouette. Warn about clipping and ask before adding margins or changing output dimensions.
- **Consistency.** Implement shared algorithms in Rust for WebAssembly previews and native rendering. Define color interpolation, alpha handling and rounding once. Use global artwork coordinates and stable seeds independent of zoom, tile order and thread count. Version changes to the render request and project schema. Preserve v1 rendering with effects disabled and reject unknown mandatory operations before replacing the document.
- **Interface.** Use the existing inspector, split view and full-resolution preview. Keep advanced parameters collapsed. Support keyboard navigation and localized error messages. Reject stale preview results and keep the last valid document on failure.
- **Recipes for later review.** Luxury Gold combines warm bands and bevel. Y2K Chrome adds warped reflections. Vintage Racing combines wear and screening. Cyberpunk combines glow and channel offsets. Retro Athletic combines simulated stitches and fading. Each recipe exposes its individual steps.

## Acceptance and supplier boundaries

- [ ] With all effects off, legacy fixtures match the previous decoded RGBA pixels, dimensions and density. Old projects retain history after migration.
- [ ] Both initial presets produce visible bands on a solid logo. Compare representative colors and exact alpha against reference fixtures. Transparent holes, partial edges and margins survive. Check for halos on light and dark swatches.
- [ ] Changing the swatch, zoom or interface language never changes output pixels. Reopening a saved copy or replaying undo and redo regenerates the same result under the same engine version.
- [ ] Run offline and hosted tests with identical decoded inputs. Independently decode the exported unmirrored sRGB RGBA8 PNG, check density, size and transparency, and compare with the exact render. Investigate discrepancies before accepting parity.
- [ ] Run existing size, empty-art and alpha checks on the final result. Flag small islands, thin lines and gaps against documented supplier limits when available. Unknown limits stay unverified. Report digital alpha coverage separately from ink use, cost, durability and comfort.
- [ ] Neither presets nor exports require spot plates, white-only masks, separate underbase files, foil layers, multiple pressing steps or material selection. Keep the existing manual supplier handoff and review warnings.

**Excluded from the current product.** Real mirror foil, metallic or fluorescent inks, holographic films, reflective or luminous transfers, temperature or UV-reactive finishes, puff, flock, raised silicone, embroidery, vinyl and applied stones require a separate production decision. Do not expose them as available services or export modes. Reconsider only if the operator chooses a specific external service, obtains its file specification and approves a separate validation plan. A physical proof is evidence for that supplier and material only.
