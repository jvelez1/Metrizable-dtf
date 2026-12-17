#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo test --locked --offline
cargo build --locked --offline --release --bin romy-dtf
cargo build --locked --offline --release --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/romy_dtf.wasm src/engine.wasm
npm run check
npm run build
npm test
# The MCP editor integration needs the cargo test binary, so it runs here and not in
# npm test, which the editor image runs without a Rust toolchain.
node --import tsx tests/editor.ts --share
node --import tsx tests/editor.ts --live
node --import tsx tests/editor.ts --garment --live
node --import tsx tests/editor.ts --variants
node --import tsx tests/library.ts --restart
sh tests/live-launcher.sh
node --import tsx tests/automation.ts
node --import tsx tests/studio-proof.ts
