#!/bin/sh
# A separate probe image. No editor launch, updates or persistent client setup.
set -eu
cd "$(dirname "$0")/.."
for tool in node codex claude podman; do
  command -v "$tool" >/dev/null || { echo "Missing $tool on PATH" >&2; exit 1; }
done
podman --connection podman-machine-default info --format '{{.Host.Security.Rootless}}' | grep -qx true || {
  echo 'A running rootless podman-machine-default connection is required.' >&2
  exit 1
}
./mcp/build.sh
node mcp/test.mjs
node mcp/clients.mjs
