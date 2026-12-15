# Inkscape, Affinity and Illustrator SVG exports

Research for [issue #17](https://github.com/jvelez1/romy-dtf/issues/17), 15 December 2026. The results below describe the importer in 457859d, before any change. Group A was approved on 15 December 2026 and is implemented in [#26](https://github.com/jvelez1/romy-dtf/pull/26). With it, 6 of 11 Inkscape, 3 of 4 Affinity and 6 of 12 third-party files open.

## Findings

- Two of eleven Inkscape exports open. Three of twelve third-party Illustrator files open.
- The import rules are the blocker, not the renderer. The app's renderer, resvg 2.6.2, matched Inkscape's own PNG on 21 of 23 files. The other two contain live text. In those 21, at most 0.2% of painted pixels differed clearly.
- Live text is dropped without an error by the renderer, so refusing it is correct.
- Saving as plain or optimized SVG is not a complete workaround. Inkscape links gradients with `xlink:href="#…"` after an object is rotated, and that link is refused. The message then wrongly says that external references are blocked.
- All six files that identify Illustrator as their generator start with a `DOCTYPE`, which is refused as active content.

## Inkscape

Inkscape 1.4.4 (dcaf3e7, 2026-05-05) on macOS, command line. Sources are original designs in `svg-exports/inkscape/source`. Lettering uses STIX Two Text, under the SIL Open Font License. "Outlined" means `export-text-to-path`. "Plain" means `export-plain-svg`. "Optimized" means `org.inkscape.output.scour_inkscape` with default options, run on files 02 and 04.

| File in `svg-exports/inkscape` | Settings | Result | Refused because of |
| --- | --- | --- | --- |
| `01-inkscape-live-text.svg` | Inkscape SVG | Unsupported | `sodipodi:namedview`, `<text>` |
| `02-inkscape-outlined.svg` | Inkscape SVG, outlined | Unsupported | `sodipodi:namedview` |
| `03-plain-outlined.svg` | Plain SVG, outlined | Opens at 80 mm | |
| `04-inkscape-rotated-gradient.svg` | Inkscape SVG, one object rotated 20° | Unsupported | `sodipodi:namedview`, gradient link |
| `05-plain-rotated-gradient.svg` | Plain SVG, one object rotated 20° | Unsafe | Gradient link |
| `06-inkscape-clone.svg` | Inkscape SVG, outlined, one clone | Unsupported | `sodipodi:namedview`, `<use>` |
| `07-inkscape-mask.svg` | Inkscape SVG, mask | Unsupported | `sodipodi:namedview`, `<mask>` |
| `08-inkscape-pattern.svg` | Inkscape SVG, outlined, pattern fill | Unsupported | `sodipodi:namedview`, `<pattern>` |
| `09-inkscape-blur.svg` | Inkscape SVG, blur | Unsupported | `sodipodi:namedview`, `<filter>` |
| `10-optimized-outlined.svg` | Optimized SVG, outlined | Opens at 80 mm | |
| `11-optimized-rotated-gradient.svg` | Optimized SVG, one object rotated 20° | Unsafe | Gradient link |

Optimized exports need Inkscape opened as an app, for example with `open -n -W -a Inkscape --args …`. Started directly from Terminal, the export fails because macOS only lets the bundled Python run when Inkscape is the responsible app.

## Affinity

Affinity 3.3.3 (5004) on macOS. Added because the project owner works with it. The design in `svg-exports/affinity/source` is original and 100 × 100 mm. The owner exported it by hand with the preset "SVG (para exportar)": 3 decimal places, line breaks on, and relative coordinates, hexadecimal colors, flattened transforms and tile patterns off. The top of the options panel was not recorded. File 04 is a different drawing, one shape on a new A4 page at 300 ppi.

| File in `svg-exports/affinity` | Text as curves | Set viewBox | Size in the file | Result | Refused because of |
| --- | --- | --- | --- | --- | --- |
| `01-default-live-text.svg` | Off | On | `100%`, viewBox 284 × 284 | Unsafe | `DOCTYPE`, `<text>` |
| `02-outlined.svg` | On | On | `100%`, viewBox 284 × 284 | Unsafe | `DOCTYPE` |
| `03-outlined-no-viewbox.svg` | On | Off | `284px` | Unsafe | `DOCTYPE` |
| `04-a4-300ppi.svg` | No text | On | `100%`, viewBox 2481 × 3508 | Unsafe | `DOCTYPE` |

- With text as curves, `DOCTYPE` is the only refusal, so group A should open these files. The renderer matched Inkscape on both outlined files with no clearly different pixels.
- **Neither viewBox setting keeps the physical size.** With only the `DOCTYPE` removed, the current importer reads 280 mm with the viewBox and 75.14 mm without it. Both show the scale warning.
- **The scale follows the document resolution, and the file does not state it.** The first design uses 72 px per inch and the A4 page uses 300. Read at 300, the A4 page is 210.06 × 297.01 mm. Pages are rounded up to whole pixels.
- Every file declares the namespace `https://www.affinity.studio/` on its root element, so the importer could recognize Affinity files. It still could not know their resolution.

## Illustrator

**Controlled exports are pending.** Illustrator was not available on the Mac used for this research. No export was imitated.

As partial evidence, these are real files from Wikimedia Commons, marked there as made with Illustrator and published as CC0 or public domain. Their export settings are unknown and they may have been edited later. They are small and mostly old, so the counts do not describe current Illustrator behavior. Three are stored here unchanged.

| File | Version in the file | License | Result | Refused because of |
| --- | --- | --- | --- | --- |
| [Hex icon](https://commons.wikimedia.org/wiki/File:Hex_icon_with_lightning_black.svg), Heatherawalls, `hex-icon-16.0.4.svg` | 16.0.4 | CC0 | Unsafe | `DOCTYPE` |
| [Fruit morphology](https://commons.wikimedia.org/wiki/File:Fruit_morphology_-_Type_bur_with_achenes_and_involucral_bracts_Xanthium.svg), RoRo, `fruit-16.0.0.svg` | 16.0.0 | CC0 | Unsafe | `DOCTYPE` |
| [Stripes](https://commons.wikimedia.org/wiki/File:600px_vertical_HEX-FF962E_HEX-009349_Black_background.svg), Blackcat, `stripes-12.0.0.svg` | 12.0.0 | CC0 | Unsafe | `DOCTYPE` with `ENTITY` |
| [Horizontal stripes](https://commons.wikimedia.org/wiki/File:600px_Horizontal_Red_HEX-F31021_Aquamarine_HEX-02898F.svg) | 12.0.0 | CC0 | Unsafe | `DOCTYPE` with `ENTITY` |
| [Leitner system](https://commons.wikimedia.org/wiki/File:Leitner_system_no_text.svg) | 15.0.2 | CC0 | Unsafe | `DOCTYPE` with `ENTITY`, `<text>` |
| [Couleurs sable](https://commons.wikimedia.org/wiki/File:Couleurs-sable.svg) | 12.0.0 | Public domain | Unsafe | `DOCTYPE` with `ENTITY`, linked `<image>` |
| [190 years US–Thai relations](https://commons.wikimedia.org/wiki/File:190_years_us_thai_relations.svg) | Not stated | Public domain | Unsupported | `<style>` with color classes |
| [Baby](https://commons.wikimedia.org/wiki/File:Baby_%2875158%29_-_The_Noun_Project.svg) | Not stated | CC0 | Unsupported | `<switch>`, `<foreignObject>` |
| [Bitcoin iPhone](https://commons.wikimedia.org/wiki/File:Bitcoin-iphone.svg) | Not stated | CC0 | Unsupported | `<switch>`, `<use>`, `<text>`, `<filter>`, `<mask>` |
| [MSC Cruises flag](https://commons.wikimedia.org/wiki/File:House_Flag_of_MSC_Cruises.svg) | Not stated | CC0 | Opens | |
| [GamePro](https://commons.wikimedia.org/wiki/File:GAMEPRO.svg) | Not stated | Public domain | Opens | |
| [Imperial seal](https://commons.wikimedia.org/wiki/File:B%E1%BA%AFc_th%C3%A0nh_t%E1%BB%95ng_tr%E1%BA%A5n_chi_%E1%BA%A5n_(%E5%8C%97%E5%9F%8E%E7%B8%BD%E9%8E%AE%E4%B9%8B%E5%8D%B0).svg) | Not stated | Public domain | Opens | |

None of these files gives a physical size in mm or inches. The three that open ask the operator to confirm the size.

## Supported subset

| Group | Change | Samples that would open |
| --- | --- | --- |
| A, approved | Ignore editor-only elements, attributes and metadata in the copy sent to the renderer. Allow links between gradients in the same file. Accept a `DOCTYPE` without an internal subset. Accept `<style>` limited to simple class colors and strokes, with the existing link and script checks applied inside it. | Inkscape 2 → 6 of 11. Third-party 3 → 6 of 12. |
| B, not approved, separate decision | Same-file clones, masks, patterns and blur. Each needs limits, because nested clones and large blurs can exhaust memory. | Inkscape 6 → 10 of 11 |
| C, keep refusing | Live text, linked or embedded images, scripts, event handlers, `@import`, remote fonts, `ENTITY`, `<foreignObject>` and `<switch>`. Explain how to export again. | |

The group A counts were confirmed in the built app with #26. The group B count is derived from the listed causes. The saved project would still contain the original bytes.

## Pending

- How to size Affinity files. No fixed density is safe, because 72 and 300 ppi documents look alike. Until this is decided, the operator has to enter the real width after the scale warning. Asking for the document resolution is [#25](https://github.com/jvelez1/romy-dtf/issues/25). Group A does not change sizing.
- Controlled exports from a current Illustrator, with both **Save As** and **Export As**, and each styling option.
- Illustrator's physical size. A pixel width may mean 72 px per inch instead of the 96 px the importer assumes, which would make the artwork 25% too small. This needs a measured artboard.
- Files saved by Inkscape on Windows. A stored export path with backslashes is refused as unsafe.

## Method

Each file ran through the unchanged `inspect` function. A separate scan listed every refused construct, because the importer stops at the first. For the renderer check, each original file was drawn 600 px wide by resvg and by Inkscape. A pixel counted as clearly different when its opacity or a premultiplied color channel differed by more than 48 of 255.
