#!/bin/sh
# The probe shares an image with Live and Review. Track only this invocation.
set -eu
. "$(dirname "$0")/local.sh"
cd "$(dirname "$0")/.."
for tool in node codex claude podman; do
  command -v "$tool" >/dev/null || { echo "Missing $tool on PATH" >&2; exit 1; }
done
podman --connection podman-machine-default info --format '{{.Host.Security.Rootless}}' | grep -qx true || {
  echo 'A running rootless podman-machine-default connection is required.' >&2
  exit 1
}
scratch=$(mktemp -d "${TMPDIR:-/tmp}/romy-lifecycle.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
export ROMY_DTF_PROBE_RUN="${scratch##*.}"

# Reproduce the Finder launcher's private mask. The image must still let
# UID 10001 read both reports for the lock and license checks in build.sh.
(umask 077; ./mcp/build.sh)
node --import tsx mcp/test.ts
node --import tsx mcp/clients.ts

# Test the real launcher with only its image tag replaced. Never remove a user's image.
missing="localhost/romy-dtf-mcp:missing-$ROMY_DTF_PROBE_RUN"
image_status=0
podman --connection podman-machine-default image exists "$missing" || image_status=$?
[ "$image_status" -eq 1 ] || { echo 'Cannot confirm the test tag is absent.' >&2; exit 1; }
sed "s|localhost/romy-dtf-mcp:0[.]2[.]0$|$missing|" mcp/stdio.sh > "$scratch/absent.sh"
grep -Fq "$missing" "$scratch/absent.sh"
status=0
sh "$scratch/absent.sh" </dev/null >"$scratch/out" 2>"$scratch/err" || status=$?
if [ "$status" -ne 125 ] || [ -s "$scratch/out" ] || ! grep -Fq "${missing##*:}" "$scratch/err"; then
  echo "Unexpected missing-image result (status $status)" >&2
  cat "$scratch/err" >&2
  exit 1
fi
echo 'PASS missing probe image fails with clean stdout'

# Allow asynchronous --rm cleanup. Never stop or remove unrelated containers.
attempt=0
while :; do
  remaining=$(podman --connection podman-machine-default ps --all --quiet \
    --filter "label=io.romy-dtf.probe=$ROMY_DTF_PROBE_RUN")
  [ -n "$remaining" ] || break
  if [ "$attempt" -ge 10 ]; then
    echo "Probe containers still present for run $ROMY_DTF_PROBE_RUN: $remaining" >&2
    exit 1
  fi
  attempt=$((attempt + 1))
  sleep 1
done
echo 'PASS no probe containers remain for this run'
