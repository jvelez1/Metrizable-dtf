# RomyDTF third-party components

The bundled editor includes Svelte (MIT), fflate (MIT), Lucide (ISC and MIT) and Inter (SIL Open Font License 1.1). License texts from installed packages are included with the built editor in the third-party-notices template.

SVG rasterization uses @resvg/resvg-wasm 2.6.2 under the Mozilla Public License 2.0. The WASM binary is bundled unchanged. The corresponding upstream source is available from [resvg-js](https://github.com/yisibl/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406). See the [license terms](https://www.mozilla.org/MPL/2.0/).

The original Summit Trail Club demonstration artwork includes outlined lettering set in Anton and Barlow Condensed, both distributed under the SIL Open Font License. No user fonts or external artwork are required.

The DTF processing engine was written independently. No Espadan or SolidCraft code or assets are included. Before external redistribution review notices for all transitive components, including the Rust runtime and the packaged SVG renderer.

The separate MCP 01 sample executable uses [tinyjson 2.5.1](https://github.com/rhysd/tinyjson/tree/8f0ed1e06965797359c948cca71f16dba26622ac) under the [MIT license](mcp/tinyjson-LICENSE.txt). Its isolated Cargo lockfile pins the source revision. The editor and its WASM module do not depend on this crate.
