# Prepare a DTF transfer

[Install and start RomyDTF](../README.md#quick-start) · [Artwork limits](#artwork-limits) · [Autosave and recovery](#autosave-and-recovery)

## From artwork to PNG

1. Try the Summit sample or choose **Import** and select one static SVG or PNG. The editor checks that the new artwork can render before asking you to replace an edited sample or an open design. If decoding or rendering fails, your current design and its undo history stay intact.
2. Enter the width or height in millimetres. The other dimension follows the source aspect ratio, including any transparent margins. When the size was inferred from pixel units, enter the real width or select **Confirm size** in **Preflight**. The initial output resolution is 300 ppi.
3. Choose black, white or a custom color for knockout. The eyedropper samples the original preview. Tolerance progressively reduces opacity near the selected RGB values. A tolerance of zero removes only exact matches, including their anti-aliased edges against transparency. Under **Edges**, clean the color that a removed background leaves on the outline, or remove faint pixels.
4. Enable halftoning. Start with 35 LPI to explore the effect. Choose circles, squares, diamonds, long diamonds, ellipses, lines, crosshatch or stochastic dots of one size, or use a PNG, JPEG or WebP image as the pattern. Compare the result with your original. Solid areas stay solid at zero reduction. Reduce coverage to screen them, with separate values for shadows, midtones and highlights if needed. Wear removes pixels in repeatable patches. Fine detail and glow protection are heuristics. Neither restores intentionally removed colors.
5. Check **Split**, then **Preflight** and the full-resolution view. Background swatches are preview-only. Review the export, download a PNG and verify the physical dimensions in the software that will receive the file.
6. Save a portable `.mdtf` file to retain the original bytes, settings and up to 100 history states. Use **Open project** to resume. **Recipes** apply or save every setting except print size and resolution. They stay in the browser, not in the project, so export them to keep a copy or move them between file mode and the container. The checksum detects accidental damage.

Shortcuts include ⌘O, ⌘S, ⌘Z, ⇧⌘Z and ⌘E. Use F to fit, 1 for actual pixels and C to toggle split view. Drag to pan and scroll to zoom.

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
- Maximum 40 million pixels and 16,384 px per side, enough for a full 450 × 500 mm press at 300 ppi (5,315 × 5,906 px, 31,390,390 pixels) in either orientation. The editor prepares individual designs. Full-film layouts, automatic nesting and garment fitting are outside this build.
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
