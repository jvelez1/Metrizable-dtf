#!/bin/sh
# Trusted local launcher. Only this connector receives the Live secret.
set -eu
[ "$#" -eq 0 ] || exit 2
. "$(dirname "$0")/local.sh"
id=$(podman --connection podman-machine-default inspect --type container \
  --format '{{if and .State.Running (eq (index .Config.Labels "io.romy-dtf.app") "dtf-v1") (eq (index .Config.Labels "io.romy-dtf.live") "v1")}}{{.Id}}{{end}}' romy-dtf)
[ -n "$id" ] || { echo 'Open RomyDTF in Live mode first.' >&2; exit 1; }
exec podman --connection podman-machine-default run --rm --interactive \
  --label "io.romy-dtf.adapter=$id" --pull=never --network="container:$id" \
  --secret romy-dtf-live,target=/run/secrets/romy-live,uid=10001,gid=10001,mode=0400 \
  --read-only --read-only-tmpfs=false --cap-drop=ALL --security-opt=no-new-privileges \
  --pids-limit=24 --memory=96m --cpus=1 localhost/romy-dtf-mcp:0.2.0 live
