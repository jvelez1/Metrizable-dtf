# Prepare a DTF transfer

[Install and start RomyDTF](../README.md#quick-start) · [Artwork limits](#artwork-limits) · [Autosave and recovery](#autosave-and-recovery)

## From artwork to PNG

1. Try the Summit sample or choose **Import** and select one static SVG or PNG. The editor checks that the new artwork can render before asking you to replace an edited sample or an open design. If decoding or rendering fails, your current design and its undo history stay intact.
2. Enter the width or height in millimetres. The other dimension follows the source aspect ratio, including any transparent margins. When the size was inferred from pixel units, enter the real width or select **Confirm size** in **Preflight**. The initial output resolution is 300 ppi.
3. Choose black, white or a custom color for knockout. The eyedropper samples the original preview. Tolerance progressively reduces opacity near the selected RGB values. A tolerance of zero removes only exact matches, including their anti-aliased edges against transparency. Under **Edges**, clean the color that a removed background leaves on the outline, or remove faint pixels.
4. Enable halftoning. Start with 35 LPI to explore the effect. Choose circles, squares, diamonds, long diamonds, ellipses, lines, crosshatch or stochastic dots of one size, or use a PNG, JPEG or WebP image as the pattern. Compare the result with your original. Solid areas stay solid at zero reduction. Reduce coverage to screen them, with separate values for shadows, midtones and highlights if needed. Wear removes pixels in repeatable patches. Fine detail and glow protection are heuristics. Neither restores intentionally removed colors.
5. Check **Split**, then **Preflight** and the full-resolution view. Background swatches are preview-only. Review the export, download a PNG and verify the physical dimensions in the software that will receive the file.
6. Save a portable `.mdtf` file to retain the original bytes, settings and up to 100 history states. Use **Open project** to resume. **Recipes** save print settings. Applying one keeps the current size, resolution, selection and effect. They stay in the browser, not in the project, so export them to keep a copy or move them between file mode and the container. The checksum detects accidental damage.

Shortcuts include ⌘O, ⌘S, ⌘Z, ⇧⌘Z and ⌘E. Use F to fit, 1 for actual pixels and C to toggle split view. Drag to pan and scroll to zoom.

## Select a region and try an effect

Open **Effects**. At the top, choose a part in **Selection** or leave **Select all** active for the whole artwork. Check the target beside **Effects Studio**, then click a finish. Each card shows the same letter rendered by the Rust engine. Transparent pixels stay clear.

| Tool | How to select |
| --- | --- |
| Wand | Click **Pick on artwork** and click inside a connected color region. Transparent gaps stop the wand. |
| Color | Pick a color on the canvas or use the color input to find all matches. Click a sample to edit its tolerance. |
| Brush | Set the diameter as a percentage of the shorter side. Click **Paint on artwork**, then drag. |
| Lasso | Click **Draw on artwork**, drag around the region and release to close. |
| Object | Click a shape thumbnail. Use the arrows or **Select object** list for longer sets. Large SVGs use the list alone. Check the overlay. This uses the object's projected footprint, including any artwork overlapping it. |

**New selection** replaces the mask. **Add** and **Subtract** modify it. **Invert** flips it within visible artwork. Each layer accepts up to eight operations. Escape cancels a stroke. **Remove** reduces opacity. **Protect** preserves original pixels through knockout, edge cleanup and screening.

### Choose a finish

New finishes start in **Studio**. Existing layers open in their saved style. Choose **Classic** for the earlier look. **Undo** restores the exact settings after changing styles. Switching back to Studio starts with default lighting.

- **Effect strength** mixes color or controls the ink lost to cracks and wear. **Effect scale** changes the size of the pattern or bevel from 25% to 200%.
- **Light angle** moves the simulated light clockwise from the right. Try 235° for light from above and left. **Relief** controls apparent depth. **Roughness** changes the spread of highlights or the variation in the texture. Vintage, Cracked Ink and Wear only use scale and roughness alongside strength.
- **Gold** has seven samples. Select a sample for Yellow gold, Champagne, Rose gold, Brushed gold, Molten gold, Antique gold or Gold leaf. Try a low relief on small letters. To compare different finishes, keep the same selection and use Undo after each change.
- Changing finishes resets lighting, scale and tint. Save a portable copy before opening a Studio project on another computer. It needs a compatible editor.

| Finish | Try it on | What to check |
| --- | --- | --- |
| Gold | Bright lettering | Try Rose gold or Champagne, then shift the light to see the lettering stand out. |
| Chrome | Logos | Look for a distinct highlight on both the outline and internal cutouts. |
| Vintage | Flat illustrations | Increase roughness for more visible fibers and faded pigment. |
| Wear | Broad fills | Start at 45% strength. Examine transparent areas against your garment color. |
| Liquid Chrome | Large numbers and bold lettering | Curved reflections follow the silhouette and internal holes. Compare with the flatter **Chrome** bands. |
| Holographic | A lightning bolt or geometric badge | Scale adjusts the width of the color bands. The spectrum stays fixed when viewed from different angles. |
| Glitter | Short text or stars | Choose a color. Increase scale for larger flakes. Zoom in to inspect the small highlights. |
| Puff 3D | Rounded logos | Keep the original colors or pick a tint. Adjust the rim width to avoid filling a narrow stroke. |
| Neon Glow | Signs and outlines | Pick a tube color. The glow stays inside the silhouette to keep the surrounding film clear. |
| Cracked Ink | Wide solid areas | Strength opens transparent cracks. Scale changes their spacing. Try a dark and a light background. |
| Embroidery | Letter patches | Choose thread color or keep the source colors. Increase scale to enlarge the stitches. |

**Reset color** restores the original colors for Puff 3D and Embroidery, warm gold for Glitter and cyan for Neon Glow. Classic **Gold** and **Chrome** use directional bands, **Vintage** adds warm grain and **Wear** makes faded patches.

These are flat RGB and transparency effects. The PNG cannot create metallic foil, raised ink, light emission or real stitches. Inspect fine textures in **Exact preview** at actual pixels. Drafts can lose detail. Check a supplier sample before relying on fine gaps or highlights.

### Combine finishes on the same selection

1. Open **Circuit 08** and choose **Effects**. Select the lightning bolt (object 2) or keep **Select all** to treat the whole design.
2. Choose **Gold** as the base and **Rose gold** as the sample. On an older Classic layer, select **Studio** first.
3. Choose **Combine effects**. Add **Puff 3D** at 65% strength, then **Glitter** at 53% strength and 135% scale. The reflection wraps around the raised edges and the glitter picks up the color underneath.
4. Use the arrows to reorder the additions. The base stays first. Try reducing one strength to zero to compare. Lighting is shared across the selection. Check **Exact preview** at print size, especially when using Wear or Cracked Ink, which can open transparent gaps.
5. Choose **Clear mix** to keep just the base and selection. Use **Undo** to restore the mix. Save the project to keep the controls editable.

A Studio layer supports one base and up to three distinct extra finishes. Use **Base finish** to change the base. Choosing one of the additions as the new base removes that duplicate. Clear the mix before switching to Classic. Use another layer when you want to target another part of the design.

### Try different finishes on Circuit 08

1. Open **Circuit 08** and choose **Effects**. Click the lightning bolt thumbnail (2), then **Gold**.
2. Choose **Add layer**, click the number 8 thumbnail (3) and apply **Chrome** to the number.
3. Add a third layer. Choose **Color** and pick the red stripes at 8% tolerance. Apply **Wear** to distress just the red accents.
4. Click the eye beside any layer to compare. Click the layer name to edit its selection or strength. Up to four layers are available. Where selections overlap, the top visible layer with an active finish takes priority. Only finishes within the same layer mix. Protect always preserves selected pixels when it wins.
5. Check **Split** and **Exact preview**, especially thin strokes and gaps. The percentage counts selected pixels across the entire canvas at the current resolution. The draft can join or omit small features. The overlay never enters the PNG.

**No effect** retains the mask. The trash icon removes the active layer. Undo restores the previous state. Save a portable project to keep the layers and history. Reopen it with a version that supports these effects. Gold and Chrome simulate reflections with RGB color. Ask your print shop for a physical sample to judge the result.

### Try the same sample with Live

Start with the unedited Circuit 08 sample and an active [Live connection](../mcp/README.md#live-editing).
Keep the Effects panel visible to watch the layers change. Try this request.

> In one edit, apply rose gold to object 2, liquid chrome to object 3 and
> embroidery to objects 1 and 4. Keep the print size. Confirm the saved layers.

**Undo** restores the original in one step. On your own SVG, check object
numbers in **Selection** first. On a PNG, pick a color, draw a mask or use
the entire artwork. Ask Live to apply a finish to the existing layer by number
to retain a hand-drawn mask. The client can read layer settings while Live is
enabled. Sharing processed thumbnails is a separate choice.

## Garment Studio

Open a design and select **Garment** beside **Variants**. Choose a crew-neck
T-shirt, sweatshirt or pullover hoodie, then select XS, S, M, L, XL or XXL.
The six size presets per model are examples. Choose a fabric swatch or a custom
color. The preview uses the processed artwork, including its effects and screen.

| Print area | Reference point |
| --- | --- |
| Front | From the lower collar seam to the top of the artwork canvas. Try Summit at 280 mm wide and 80 mm down. |
| Back | From the back neckline, or from the tip of the folded hood on the hoodie. |
| Left or right sleeve | From the upper arm guide towards the cuff. Left and right refer to the wearer. Artwork follows the sleeve angle. |
| Front or back hem | From the bottom of the shirt up to the **bottom** of the artwork canvas. Enter 30 mm to keep the canvas 30 mm above that edge. |

Under **Flat measurements**, enter the actual chest width from armpit to armpit
and the distance from the active body anchor to the hem. The front and back
have independent lengths. Sleeve dimensions and seam locations are estimated
from the template. Check them against the real garment.

- Drag the design or type distances in millimeters. The initial sleeve and hem
  widths are capped at 65 and 90 mm respectively. Adjust them as needed.
  **Guides** shows the local axes and print bounds. Use **2×** for detail.
- Inspect the selected panel, seams and nominal 450 × 500 mm press separately.
  Warnings include transparent margins. On hoodies also check the pocket and
  folded hood. A rotation suggestion leaves the artwork upright.
### Combine designs

1. Start with **Front**. Set the width and drag it towards the chest.
2. Select **+ Left sleeve**. Under **Design for** choose another Workspace
   design or use the upload button for a local SVG, PNG or MDTF. Set its
   width and distance from the shoulder. Repeat for the back or the hem.
3. A checkmark means the print is included. Select it or click that print
   on the garment to edit it. **Remove print** removes just that area.
   The last print stays. Each of the six areas holds one artwork. The front
   view includes the sleeves. Select a rear area to see the back.
4. **Download mockup** captures all prints on the visible side without
   guides. **PNG** in the footer exports only the selected area's artwork
   at its print width and resolution, without garment pixels or distortion.
   Review the warnings and repeat for each transfer.
5. **Apply placement** saves the selected garment and all included areas in
   one undo step. Cancel discards the dialog changes. Save a portable MDTF
   for use on another computer.

The **Editor** option follows the open artwork. Applying that area updates
the editor's print width. Other designs are independent copies of their
current artwork, effects and screen settings at the time you select them.
Their other placements and undo history stay in the original. Choosing a
copy preserves the area width and leaves the main editor's artwork and
production width unchanged. To refresh a copy, select its Workspace source
again. Copies live inside the project, including those needed for undo.
The project limit is 36 MiB with at most 32 distinct copies across history.

**Using MCP.** With Live enabled, ask for a hoodie in XL, your current
artwork on the back and the same print at 53 mm on the left sleeve.
Keep the studio open to see the changes. Apply or cancel your manual edits
first. To add a different saved logo, grant Project edit access to the
project containing both designs. Each area can be exported separately
through Live. **Share mockup with AI** is optional and lets your client
see all saved artwork on the displayed side. Your AI provider may receive
that image. See [Garment Studio tools](../mcp/README.md#garment-studio).

Keep a backup before sharing a project with an older build that predates
garment settings.

## Read the preflight warnings

At 300 pixels per inch (ppi), a width of 254 mm is exactly 3,000 pixels.
A 35 lines per inch (LPI) screen at that resolution has about 8.57 pixels per cell.
Zoom to actual pixels to see how individual dots look. Extra output pixels cannot
restore detail missing from a low-resolution original.

The 300 ppi and 560 × 1,000 mm sheet checks are fixed examples. The sheet check
uses the current orientation. It does not rotate, crop or resize the design.
Check your film width, margins, white underbase and minimum printable detail
with the printer or print shop. A clean preflight cannot certify a physical transfer.

## Artwork limits

- PNG input up to 32 MiB. SVG up to 4 MB, with static shapes, paths, groups, gradients, basic clipping and simple class colors. Colors must be hex, `rgb()`, `hsl()` or standard names. CSS variables, `calc()`, `!important` and wide-gamut colors block import, because the renderer would show a wrong color. Outline text first. External references, embedded images, clones, patterns, filters, masks, scripts and unsupported elements block import. Check artwork against the original.
- Inkscape 1.4.4 exports open as Inkscape, plain or optimized SVG when they stay within those features. In Affinity 3.3.3, turn on **Export text as curves**. Affinity does not store the print size. After importing, choose the resolution of the original document under **Print size**, check the size in millimetres and select **Use this size**, or enter the width. Current Illustrator exports have not been tested.
- Maximum 40 million pixels and 16,384 px per side, enough for a full 450 × 500 mm press at 300 ppi (5,315 × 5,906 px, 31,390,390 pixels) in either orientation. The editor prepares individual designs. Full-film layouts and automatic nesting are outside this build.
- Import keeps the physical size stored in the file, up to 2,000 mm wide, even when that size exceeds the output limit at 300 ppi. A 2,000 × 2,000 px PNG tagged 72 ppi opens at about 705 mm, which needs about 8,330 px per side. The editor clears the previous artwork from the canvas, shows the limit and disables export. Enter a smaller print width or lower the resolution to continue. At 300 ppi a square design fits up to about 535 mm. The original file is not changed.
- The draft uses at most 1,800 px on the long side. Subpixel cells can be represented as continuous opacity. Use full resolution to inspect dots. The engine requires three or more output pixels per cell as a sampling guard. Physical minimum dots and gaps require test prints.
- Both preview and export use the same Rust processing source. The browser decodes PNG color and resamples artwork. Browser and native results can vary with source profiles, rounding and platform math. The export is unmirrored RGBA8 with sRGB and pixels-per-metre metadata. The coverage estimate describes alpha only.

## Workspace

Use **Workspace** or **Cmd/Ctrl + Shift + H**. Home shows recent designs.
Search by title, original name or project. Import from Home for a standalone
design, or open a project first. Change the project below a thumbnail to move
the design. A star adds the design to Favorites.

In the Podman editor, use **…** on a card to rename, duplicate, download a
portable project or move a design to Trash. A duplicate starts with the same
original and history. Edits stay separate. Renaming changes the library title
and preserves the original filename. To trash the active design, open another
one first. Confirm the move and use **Trash → Restore** to recover it. The app
does not permanently delete artwork. Items in Trash still use disk space.

**Save project** downloads one editable design. The library stores project
membership, favorites and titles separately. Keep portable copies of important
work. Opening a portable file creates a new design. The HTML file opened directly
from Finder still has a temporary workspace.

**Optional project automation.** In a project, **Project MCP** grants one
hour of read access or automatic edits. It can keep working after you close
the tab. See [setup, privacy and revocation](../mcp/README.md#project-access).

**Back up the library** after closing tabs and stopping RomyDTF. Export the
whole named volume to a new private archive, including any SQLite journal and
legacy file. Run these commands from a private folder with a fresh archive name.

```sh
podman --connection podman-machine-default stop romy-dtf
podman --connection podman-machine-default volume export romy-dtf-data --output romy-dtf-backup.tar
```

Restore into a **new empty volume** and check it with an isolated installation
before switching over. Keep the original volume until you have opened several
designs and checked undo, redo and original bytes. Never import over the only
working copy. The first upgrade keeps the old `current.mdtf` as a rollback
snapshot. Earlier builds only see that snapshot. Export newer edits before
downgrading. Keep backups private because they contain original artwork.

## Compare variants

1. Open a design and select **Variants** beside **Workspace**. Enter a name such as **Rose** and choose **Create and edit**. If a comparison is already open, select **New variant** first.
2. Apply Gold in Studio. To try Chrome from the same starting point, reopen **Variants**, select the original and choose **Edit** on its card. Create **Silver** from there. A copy starts with the current settings and history of the design in the editor. Each copy has its own undo and redo.
3. With Silver open, choose **Variants → Compare with → Rose**. Both drafts use the same physical scale and background. A 100 mm design looks half as wide as a 200 mm one. The background is for inspection only.
4. Choose **Edit** to continue working or **Review PNG** on the version you want. That version becomes active. Check its dimensions and preflight before **Download PNG**. If another tab changed the library, refresh the comparison before deciding.

In the hosted editor, variants and Workspace duplicates share one stored original. Trash hides a version from comparison. A new import creates a separate original even when the file looks identical. A saved Prepare recipe can be reused across versions. Changing a recipe later leaves previously applied settings intact.

**Save project** downloads the selected version with its artwork and history. Each portable file opens independently, without a link to the other versions. In standalone file mode, save each version you want to keep before leaving the tab.

## Autosave and recovery

The launcher is prepared for the local rootless connection named `podman-machine-default`. See the [acceptance record](acceptance/issue-4.md) for what was tested on a real Mac.

- Double-click [Start.command](../Start.command) in Finder or run `./Start.command` in the project directory. Allow network access for the first image build. The build needs 1200 MiB of available memory in the Podman machine and the launcher checks this first. The default 2 GiB machine is enough only if other containers leave that much free. A later normal launch uses the existing image and works offline. The launcher can start an existing Podman machine. It does not initialize or reset one.
- The script opens a private link to the editor on 127.0.0.1 port 3847. Reopen through the launcher to connect a new tab. Keep the link private. The key is stored under `~/Library/Application Support/RomyDTF/launch-key` and as a Podman secret. The page consumes the fragment, saves it in session storage and clears it from the address bar.
- One non-root container serves the UI, stores the SQLite library in the named volume `romy-dtf-data` and runs the native image processing command for exports. Preview rendering runs in the browser. No home folder or Podman socket is mounted.
- Wait for **Saved locally** before closing. The hosted app remembers the active design and saves each design independently. Back up the volume before updating or deleting a Podman machine or volume. In case of a revision conflict, save a copy and reopen the latest version. There is no live collaboration.
- Autosave retries after a temporary outage. If the key expires, download your edits before reopening through the launcher. If the stored project is damaged, use **Recover**, download the original and verify the download before choosing **Start again**. Starting again saves a fresh design.
- Stop with `podman --connection podman-machine-default stop romy-dtf`. Reopen with the launcher. After source changes, `./Start.command --build` rebuilds and replaces the labelled app container, preserves the volume and rotates the key. Close old tabs first. The launcher requires a free port 3847 and a VM capable of the 1 GiB and two CPU container limits.
- If launch fails, check `podman --connection podman-machine-default info` and `podman --connection podman-machine-default logs romy-dtf`. Do not share the launch key. No installation of Docker or a separate database is needed.

## Upgrading an older installation

**Upgrading from an earlier name.** Save the current project as a portable `.mdtf` file before switching. Stop the previous container to free port 3847. RomyDTF uses a separate volume and launch key. Open the saved copy in RomyDTF and verify it before retiring any older data. Earlier v1 files open in this version. The editor keeps the size confirmation as a boolean for older readers and stores its undo position separately. A project that uses any setting added later, such as a screen shape, needs a version that has it.

## Standalone mode

After a [local build](../CONTRIBUTING.md#build-and-test), open `dist/index.html`
in a desktop browser. This generated file includes WebAssembly, fonts, icons and
the sample. It has no autosave or editor sharing. Download a project file before
closing the tab. Browser storage for recipes can differ between this file and
the hosted editor.
