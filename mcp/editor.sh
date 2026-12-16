#!/bin/sh
# One ephemeral credential per stdio process. No project, socket or launch-key mount.
set -eu
. "$(dirname "$0")/local.sh"
[ "$#" -eq 0 ] || exit 2
id=$(podman --connection podman-machine-default inspect --type container \
  --format '{{if eq (index .Config.Labels "io.romy-dtf.app") "dtf-v1"}}{{.Id}}{{end}}' romy-dtf)
[ -n "$id" ] || { echo 'Open the hosted RomyDTF editor first.' >&2; exit 1; }
exec podman --connection podman-machine-default run --rm --interactive \
  --label "io.romy-dtf.adapter=$id" --pull=never --network="container:$id" --read-only --read-only-tmpfs=false \
  --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=24 --memory=96m --cpus=1 \
  localhost/romy-dtf-mcp:0.2.0 editor
