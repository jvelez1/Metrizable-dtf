#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo test --locked --offline
cargo build --locked --offline --release --bin metrizable
cargo build --locked --offline --release --lib --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/metrizable_dtf.wasm src/engine.wasm
npm run check
npm run build
npm test
