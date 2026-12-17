# RomyDTF licensing and third-party components

RomyDTF source code is available under the Mozilla Public License, v. 2.0.
Source and revision history are available at https://github.com/jvelez1/romy-dtf.
See [LICENSE](LICENSE) for the full text. Preserve these notices and identify the
corresponding source revision when distributing a build.

## Third-party components

Third-party components retain their own licenses. The [SVG research record](docs/research/svg-exports.md) identifies the external fixtures, authors and source links. These files are separate from the sample bundled with the editor.

The bundled editor includes Svelte (MIT), fflate (MIT), Lucide (ISC and MIT) and Inter (SIL Open Font License 1.1). License texts from installed packages are included with the built editor in the third-party-notices template.

SVG rasterization uses @resvg/resvg-wasm 2.6.2 under the Mozilla Public License 2.0. The WASM binary is bundled unchanged. The corresponding upstream source is available from [resvg-js](https://github.com/yisibl/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406). See the [license terms](https://www.mozilla.org/MPL/2.0/).

The original Summit Trail Club demonstration artwork includes outlined lettering set in Anton and Barlow Condensed, both distributed under the SIL Open Font License. No user fonts or external artwork are required.

The DTF processing engine was written independently. No Espadan or SolidCraft code or assets are included. Before external redistribution review notices for all transitive components, including the Rust runtime and the packaged SVG renderer.

The MCP adapters use the official [rmcp 3.15.0 SDK](https://github.com/modelcontextprotocol/rust-sdk/tree/rmcp-v3.15.0). Its manifest declares Apache-2.0. The [upstream license notice](mcp/rmcp-LICENSE.txt) details the transition and prior MIT contributions. The probe also depends directly on [Tokio](https://docs.rs/crate/tokio/1.54.2) (MIT) and [serde_json](https://docs.rs/crate/serde_json/1.0.157) (MIT or Apache-2.0). The [locked build report](docs/acceptance/mcp-01.md#declared-licenses) records the license expressions for all Cargo targets. Before redistribution, review the actual shipped components and collect the applicable license texts and notices, including the Unicode terms where applicable and the runtime image notices. These dependencies stay outside the editor and WASM builds.

The native editor and batch images include the Debian Bookworm SQLite shared library. See the [SQLite project notice](https://www.sqlite.org/copyright.html). The WebAssembly renderer does not link SQLite.
