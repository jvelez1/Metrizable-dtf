#!/bin/sh
# Use a minimal context. Do not copy projects, the web bundle or credentials.
set -eu
cd "$(dirname "$0")/.."
image=localhost/romy-dtf-mcp-probe:0.1.1
context=$(mktemp -d "${TMPDIR:-/tmp}/romy-probe.XXXXXXXX")
trap 'rm -rf "$context"' EXIT
mkdir -p "$context/engine/src" "$context/mcp/src"
cp Cargo.toml Cargo.lock "$context/"
cp engine/src/lib.rs "$context/engine/src/"
cp mcp/Cargo.toml mcp/rmcp-LICENSE.txt "$context/mcp/"
cp mcp/src/main.rs "$context/mcp/src/"
cp mcp/Containerfile "$context/"
if [ -f mcp/Cargo.lock ]; then
  cp mcp/Cargo.lock "$context/mcp/"
else
  echo 'First MCP build. Resolving dependencies inside the isolated Rust builder.' >&2
fi
podman --connection podman-machine-default build --tag "$image" "$context"

# Capture the exact resolution used in the image without mounting a host directory.
podman --connection podman-machine-default run --rm --pull=never --network=none \
  --read-only --cap-drop=ALL --security-opt=no-new-privileges --entrypoint /bin/cat \
  "$image" /usr/share/doc/romy-dtf-mcp-probe/Cargo.lock > "$context/resolved.lock"
grep -Fxq 'name = "rmcp"' "$context/resolved.lock"
if [ -f mcp/Cargo.lock ]; then
  cmp mcp/Cargo.lock "$context/resolved.lock"
else
  (set -C; cat "$context/resolved.lock" > mcp/Cargo.lock)
  echo 'Generated mcp/Cargo.lock. Keep it for review and commit before merging.' >&2
fi
