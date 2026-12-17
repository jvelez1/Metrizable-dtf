#!/bin/sh
# Use a minimal context. Do not copy projects, the web bundle or credentials.
set -eu
. "$(dirname "$0")/local.sh"
cd "$(dirname "$0")/.."
image=localhost/romy-dtf-mcp:0.2.0
context=$(mktemp -d "${TMPDIR:-/tmp}/romy-probe.XXXXXXXX")
trap 'rm -rf "$context"' EXIT
mkdir -p "$context/engine/src" "$context/mcp/src"
cp LICENSE THIRD_PARTY.md Cargo.toml Cargo.lock "$context/"
cp engine/src/lib.rs engine/src/garment.rs engine/src/live_effects.rs engine/src/studio.rs engine/src/materials.rs engine/src/surface.rs engine/src/bluenoise.bin "$context/engine/src/"
cp mcp/Cargo.toml mcp/Cargo.lock mcp/rmcp-LICENSE.txt "$context/mcp/"
cp mcp/src/main.rs mcp/src/garment.rs mcp/src/live.rs mcp/src/batch.rs mcp/src/project.rs "$context/mcp/src/"
cp mcp/Containerfile "$context/"
podman --connection podman-machine-default build --tag "$image" "$context"

# Verify the image contains the reviewed lock. Do not mount any host directory.
read_build_report() {
  podman --connection podman-machine-default run --rm --pull=never --network=none \
    --label "io.romy-dtf.probe=${ROMY_DTF_PROBE_RUN:-manual}" \
    --read-only --cap-drop=ALL --security-opt=no-new-privileges --entrypoint /bin/cat \
    "$image" "/usr/share/doc/romy-dtf-mcp-probe/$1"
}
read_build_report Cargo.lock > "$context/resolved.lock"
cmp mcp/Cargo.lock "$context/resolved.lock"
echo 'PASS image matches mcp/Cargo.lock'
read_build_report dependencies.txt > "$context/dependencies.txt"
grep -Fq 'rmcp v3.15.0 |' "$context/dependencies.txt"
echo 'Declared third-party licenses (all targets)'
awk -F ' [|] ' '!/^romy-dtf(-mcp-probe)? v/ {sub(/ [(][*][)]$/, "", $2); print ($2 ? $2 : "(missing) " $1)}' "$context/dependencies.txt" | sort -u
