#!/bin/sh
# Use a minimal context. Do not copy projects, the web bundle or credentials.
set -eu
cd "$(dirname "$0")/.."
context=$(mktemp -d "${TMPDIR:-/tmp}/romy-probe.XXXXXXXX")
trap 'rm -rf "$context"' EXIT
mkdir -p "$context/engine/src" "$context/mcp/src"
cp Cargo.toml Cargo.lock "$context/"
cp engine/src/lib.rs "$context/engine/src/"
cp mcp/Cargo.toml mcp/Cargo.lock mcp/tinyjson-LICENSE.txt "$context/mcp/"
cp mcp/src/main.rs "$context/mcp/src/"
cp mcp/Containerfile "$context/"
podman --connection podman-machine-default build --tag localhost/romy-dtf-mcp-probe:0.1.0 "$context"
