#!/bin/sh
# The invoking client owns stdin and stdout. Never launch the editor here.
set -eu
if [ "$#" -ne 0 ]; then
  echo 'The RomyDTF probe takes no arguments.' >&2
  exit 2
fi
exec podman --connection podman-machine-default run --rm --interactive \
  --label "io.romy-dtf.probe=${ROMY_DTF_PROBE_RUN:-manual}" \
  --pull=never --network=none --read-only --read-only-tmpfs=false \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --pids-limit=16 --memory=64m --cpus=1 \
  localhost/romy-dtf-mcp:0.2.0
