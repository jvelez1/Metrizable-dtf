#!/bin/sh
# Dedicated, operator-prepared directories. The fixed digest is a launcher
# argument, never a tool argument. Authorizes this manifest only.
set -eu
[ "$#" -eq 1 ] && [ "${#1}" = 64 ] || exit 2
case "$1" in *[!0-9a-f]*) exit 2 ;; esac
. "$(dirname "$0")/local.sh"
root="$HOME/RomyDTF-Batch"
case "$root" in *:*|*,*) exit 2 ;; esac
for dir in "$root" "$root/input" "$root/output"; do
  [ -d "$dir" ] && [ ! -L "$dir" ] || exit 2
done
exec podman --connection podman-machine-default run --rm --interactive \
  --pull=never --network=none --read-only --read-only-tmpfs=false --userns=keep-id:uid=10001,gid=10001 \
  --user 10001:10001 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777 \
  --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=64 --memory=1200m --cpus=2 \
  --env "ROMY_MANIFEST_SHA256=$1" \
  --volume "$root/input:/input:ro" --volume "$root/output:/output:rw" \
  localhost/romy-dtf-batch:0.2.0
