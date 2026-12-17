#!/bin/sh
# Trusted local launcher. Only this connector receives the project secret.
set -eu
[ "$#" -eq 0 ] || exit 2
. "$(dirname "$0")/local.sh"
id=$(podman --connection podman-machine-default inspect --type container \
  --format '{{if and .State.Running (eq (index .Config.Labels "io.romy-dtf.app") "dtf-v1") (eq (index .Config.Labels "io.romy-dtf.project") "v1")}}{{.Id}}{{end}}' romy-dtf)
[ -n "$id" ] || { echo 'Rebuild and open RomyDTF first.' >&2; exit 1; }
exec podman --connection podman-machine-default run --rm --interactive \
  --label "io.romy-dtf.adapter=$id" --pull=never --network="container:$id" \
  --secret romy-dtf-project,target=/run/secrets/romy-project,uid=10001,gid=10001,mode=0400 \
  --read-only --read-only-tmpfs=false --cap-drop=ALL --security-opt=no-new-privileges \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777 --pids-limit=48 --memory=768m --cpus=1 \
  --entrypoint /usr/local/bin/romy-dtf-mcp-probe localhost/romy-dtf-batch:0.2.0 project
