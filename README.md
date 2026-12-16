# RomyDTF · 0.1.0

A local editor for preparing one artwork file at a time for an external DTF supplier. The first target is Apple Silicon macOS. The editor supports English and Spanish. See [the step-by-step checklist](CHECKPOINTS.md) for MVP acceptance results and remaining limitations.

## Project plan

The [product and engineering plan](PLAN.md) links the scope, research, architecture, production rules and phased roadmap. See the [checkpoint list](CHECKPOINTS.md) for evidence and the [post-MVP options](docs/planning/next.md) to resume planning. The public repository excludes editable user projects and Podman data. Keep separate private backups.

## Try the current build

Open the generated `dist/index.html` in a recent desktop browser. This generated file includes the editor, Rust WebAssembly, the SVG renderer, fonts, icons and example art. No server is involved in file mode. Use **Save project** to keep an editable copy. Closing the tab without saving loses file-mode changes. The generated build is ignored by Git.

1. Try the Summit sample or choose **Import** and select one static SVG or PNG. The editor checks that the new artwork can render before asking you to replace an edited sample or an open design. If decoding or rendering fails, your current design and its undo history stay intact.
2. Enter the width or height in millimetres. The other dimension follows the source aspect ratio, including any transparent margins. When the size was inferred from pixel units, enter the real width or select **Confirm size** in **Preflight**. The initial output resolution is 300 ppi.
3. Choose black, white or a custom color for knockout. The eyedropper samples the original preview. Tolerance progressively reduces opacity near the selected RGB values. A tolerance of zero removes only exact matches, including their anti-aliased edges against transparency. Under **Edges**, clean the color that a removed background leaves on the outline, or remove faint pixels.
4. Enable halftoning. Start with 35 LPI to explore the effect. Choose circles, squares, diamonds, long diamonds, ellipses, lines, crosshatch or stochastic dots of one size, or use a PNG, JPEG or WebP image as the pattern. Every shape keeps the same tone. Solid areas stay solid at zero reduction. Reduce coverage to screen them, with separate values for shadows, midtones and highlights if needed. Wear removes ink in repeatable patches. Fine detail and glow protection are heuristics. Neither restores intentionally removed colors.
5. Check **Split**, then **Preflight** and the full-resolution view. Background swatches are preview-only. Review the export, download a PNG and check the size again in the supplier’s builder.
6. Save a portable `.mdtf` file to retain the original bytes, settings and up to 100 history states. Use **Open project** to resume. **Recipes** apply or save every setting except print size and resolution. They stay in the browser, not in the project, so export them to keep a copy or move them between file mode and the container. The checksum detects accidental damage.

Shortcuts include ⌘O, ⌘S, ⌘Z, ⇧⌘Z and ⌘E. Use F to fit, 1 for actual pixels and C to toggle split view. Drag to pan and scroll to zoom.

## Podman on the Mac

**Upgrading from an earlier name.** Save the current project as a portable `.mdtf` file before switching. Stop the previous container to free port 3847. RomyDTF uses a separate volume and launch key. Open the saved copy in RomyDTF and verify it before retiring any older data. Earlier v1 files open in this version. The editor keeps the size confirmation as a boolean for older readers and stores its undo position separately. A project that uses any setting added later, such as a screen shape, needs a version that has it.

The launcher is prepared for the local rootless connection named `podman-machine-default`. See the [acceptance record](docs/acceptance/issue-4.md) for what was tested on a real Mac.

- Double-click [Start.command](Start.command) in Finder or run `./Start.command` in the project directory. Allow network access for the first image build. The build needs 1200 MiB of available memory in the Podman machine and the launcher checks this first. The default 2 GiB machine is enough only if other containers leave that much free. A later normal launch uses the existing image and works offline. The launcher can start an existing Podman machine. It does not initialize or reset one.
- The script opens a private link to the editor on 127.0.0.1 port 3847. Reopen through the launcher to connect a new tab. Keep the link private. The key is stored under `~/Library/Application Support/RomyDTF/launch-key` and as a Podman secret. The page consumes the fragment, saves it in session storage and clears it from the address bar.
- One non-root container serves the UI, saves the current project in the named volume `romy-dtf-data` and runs the native image processing command for exports. Preview rendering runs in the browser. No home folder or Podman socket is mounted.
- Wait for **Saved locally** before closing. Autosave holds only one active project. Download a project copy before switching designs, updating, or deleting a Podman machine or volume. In case of a revision conflict, save a copy and reopen the latest version. There is no live collaboration.
- Autosave retries after a temporary outage. If the key expires, download your edits before reopening through the launcher. If the stored project is damaged, use **Recover**, download the original and verify the download before choosing **Start again**. Pending changes can replace the stored file immediately.
- Stop with `podman --connection podman-machine-default stop romy-dtf`. Reopen with the launcher. After source changes, `./Start.command --build` rebuilds and replaces the labelled app container, preserves the volume and rotates the key. Close old tabs first. The launcher requires a free port 3847 and a VM capable of the 1 GiB and two CPU container limits.
- If launch fails, check `podman --connection podman-machine-default info` and `podman --connection podman-machine-default logs romy-dtf`. Do not share the launch key. No installation of Docker or a separate database is needed.

## Scope and limits

- PNG input up to 32 MiB. SVG up to 4 MB, with static shapes, paths, groups, gradients, basic clipping and simple class colors. Colors must be hex, `rgb()`, `hsl()` or standard names. CSS variables, `calc()`, `!important` and wide-gamut colors block import, because the renderer would show a wrong color. Outline text first. External references, embedded images, clones, patterns, filters, masks, scripts and unsupported elements block import. Check artwork against the original.
- Inkscape 1.4.4 exports open as Inkscape, plain or optimized SVG when they stay within those features. In Affinity 3.3.3, turn on **Export text as curves**. Affinity does not store the print size. After importing, choose the resolution of the original document under **Print size**, check the size in millimetres and select **Use this size**, or enter the width. Current Illustrator exports have not been tested.
- Maximum 25 million pixels and 16,384 px per side. The editor prepares individual designs. Full-film layouts, automatic nesting and garment fitting are outside this build. The optional [local MCP adapters](mcp/README.md) support a synthetic probe, one explicitly shared browser tab, or a separately authorized offline batch. Live integration is pending Mac acceptance.
- Import keeps the physical size stored in the file, up to 2,000 mm wide, even when that size exceeds the output limit at 300 ppi. A 2,000 × 2,000 px PNG tagged 72 ppi opens at about 705 mm, which needs about 8,330 px per side. The editor clears the previous artwork from the canvas, shows the limit and disables export. Enter a smaller print width or lower the resolution to continue. At 300 ppi a square design fits up to about 423 mm. The original file is not changed.
- The draft uses at most 1,800 px on the long side. Subpixel cells can be represented as continuous opacity. Use full resolution to inspect dots. The engine requires three or more output pixels per cell as a sampling guard. Physical minimum dots and gaps require test prints.
- Both preview and export use the same Rust processing source. The browser decodes PNG color and resamples artwork. Browser and native results can vary with source profiles, rounding and platform math. The export is unmirrored RGBA8 with sRGB and pixels-per-metre metadata. The coverage estimate describes alpha only.
- The reference sheet and resolution warnings come from [DTI por Metros' prepared transfer product](https://dtipormetros.com/products/dtf-por-metros-impresiones-de-alta-calidad). The [online builder](https://dtipormetros.com/products/gang-sheet-builder-dtf) is a separate workflow. Confirm RGB conversion, handling of partial alpha, white underbase and final dimensions with the supplier before ordering. There is no verified printer or RIP profile. Nothing is sent to the supplier automatically.

## Development and verification

The Containerfile builds the Rust library for native and wasm32 targets, runs unit tests and builds the single-page editor in Node 22. For a local build without starting any service, use Rust 1.85 with the `wasm32-unknown-unknown` target, Node 22.12 or newer in the 22 series and npm. Run `npm ci --ignore-scripts` followed by `npm run verify`. The latter builds both binaries, checks Svelte, bundles the UI, runs the test suite and writes a test export to `test-results/export.png`. A standalone frontend build needs the compiled `src/engine.wasm` first.

The optional command `npm run test:browser` needs Playwright Chromium installed or a compatible executable specified by `CHROMIUM_PATH`. It opens the offline bundle and runs the startup check, the [artwork acceptance script](tests/artwork.mjs) and the [project and export acceptance script](tests/project.mjs). The DOM harness exercises the bundled code using simulated browser APIs. It does not establish real browser layout, download permissions or container connectivity.

See [component notices](THIRD_PARTY.md).

For hosted checks with synthetic data, see [service and export tests](docs/acceptance/issue-5.md) and [autosave and recovery tests](docs/acceptance/issue-6.md). Use disposable test data. Keep your active project and volume separate.
