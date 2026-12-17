# RomyDTF

Prepare artwork for direct-to-film (DTF) printing in a local browser. Import a PNG or
static SVG, set the print width in millimetres, remove a background and inspect the
halftone dots before exporting a transparent PNG.

RomyDTF runs on your machine. After the first build, you can work offline without an
account or an AI service. The editor is available in English and Spanish.

Open **Workspace** to organize designs into projects, star favorites, duplicate
a design or restore it from Trash. The Podman app saves the library on this Mac.
If you open the standalone HTML file, download each design before closing the tab.
[Workspace and backups](docs/guide.md#workspace)

## Quick start

The tested launcher targets **macOS on Apple Silicon** with [Podman](https://podman.io/).
It needs a local rootless machine named `podman-machine-default`. If you have just
installed Podman and have no machine yet, run `podman machine init` once.

```sh
git clone https://github.com/jvelez1/romy-dtf.git
cd romy-dtf
./Start.command
```

The first build needs internet access and at least 1,200 MiB free in the Podman
machine. The launcher opens a private link on `127.0.0.1:3847`. Keep that link
private. On subsequent launches you can double-click **Start.command** in Finder.

**Try the included design.** Set the width to 254 mm and the resolution to 300 ppi.
Open **Preflight** and inspect the full-resolution preview. **Export PNG** should
give you an image 3,000 pixels wide. Use **Save project** to keep an editable
`.mdtf` copy. Each design has its own saved history in the hosted editor.

**Optional Live editing with Codex.** [Set up Live](mcp/README.md#live-editing)
to edit the open design without a pairing code or an approval for every change.
The standard launcher starts in Review mode on a fresh install. See the
[Mac test results and remaining checks](docs/acceptance/r025-live.md).

## Scope and limits

The editor prepares individual designs. You can compare the original and processed
artwork, save recipes, adjust coverage by tone and protect fine lines. Output is
unmirrored sRGB PNG with transparency and physical resolution metadata.

Check print settings with your print shop or RIP operator. The built-in reference
values are examples. RomyDTF has no verified printer profile, sends no orders and
does not control a printer. [Supported artwork and output limits](docs/guide.md#artwork-limits)

## Documentation

| I want to… | Start here |
| --- | --- |
| Prepare a transfer or recover work | [User guide](docs/guide.md) |
| Automate one saved project with the tab closed | [Project MCP · experimental](mcp/README.md#project-access) |
| Share one editor tab with an AI client | [Optional local MCP](mcp/README.md) |
| Render a reviewed set of files | [Experimental batch mode](mcp/batch/README.md) |
| Follow progress toward 450 × 500 mm transfers | [Roadmap to RomyDTF 1.0](docs/planning/v1.md) |
| Understand the engine or explore project history | [Documentation index](docs/README.md) |

## Development and verification

Rust handles image processing in WebAssembly and native builds. Svelte and
TypeScript power the editor. See [Contributing](CONTRIBUTING.md) to build from
source, run the tests or report a reproducible problem.

## License

The [Mozilla Public License 2.0](LICENSE) applies to the original RomyDTF source
code and documentation in this repository.

> This Source Code Form is subject to the terms of the Mozilla Public
> License, v. 2.0. If a copy of the MPL was not distributed with this
> file, You can obtain one at https://mozilla.org/MPL/2.0/.

See [third-party notices](THIRD_PARTY.md) for bundled components and artwork.
