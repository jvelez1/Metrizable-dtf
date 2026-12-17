#!/bin/sh
# Build the separate offline runner after mcp/build.sh.
set -eu
. "$(dirname "$0")/local.sh"
cd "$(dirname "$0")/.."
context=$(mktemp -d "${TMPDIR:-/tmp}/romy-runner.XXXXXXXX")
trap 'rm -rf "$context"' EXIT
mkdir -p "$context/engine/src" "$context/src" "$context/mcp/batch"
cp Cargo.toml Cargo.lock package.json package-lock.json "$context/"
cp engine/src/lib.rs engine/src/garment.rs engine/src/live_effects.rs engine/src/studio.rs engine/src/materials.rs engine/src/surface.rs engine/src/bluenoise.bin engine/src/main.rs engine/src/garment_live.rs engine/src/live.rs engine/src/share.rs engine/src/proposal.rs engine/src/catalog.rs engine/src/sqlite.rs engine/src/automation.rs "$context/engine/src/"
cp src/garment.ts src/garmentCommands.ts src/effectEdit.ts src/svgObjects.ts src/studio.ts src/model.ts src/files.ts src/css.ts src/png.ts src/checks.ts src/svgPixels.ts "$context/src/"
cp mcp/project.mts "$context/mcp/"
cp mcp/batch/run.mts "$context/mcp/batch/"
cp mcp/batch/Containerfile "$context/"
podman --connection podman-machine-default build --pull=missing --tag localhost/romy-dtf-batch:0.2.0 "$context"
