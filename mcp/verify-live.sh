#!/bin/sh
# Disposable editor host and synthetic artwork only. No published ports,
# application volumes, launch keys, or edits to personal client settings.
set -eu
. "$(dirname "$0")/local.sh"
cd "$(dirname "$0")/.."
pod() { podman --connection podman-machine-default "$@"; }
[ "$(pod info --format '{{.Host.Security.Rootless}}')" = true ]
free=$(podman machine ssh podman-machine-default cat /proc/meminfo </dev/null | awk '/^MemAvailable:/{print int($2/1024)}')
[ -n "$free" ] && [ "$free" -ge 1200 ] || { echo 'Need 1200 MiB available in the Podman machine.' >&2; exit 1; }
./mcp/verify.sh
./mcp/build-batch.sh
scratch=$(mktemp -d "$HOME/romy-mcp-test.XXXXXXXX")
id=
secret="romy-live-test-${scratch##*.}"
created=
web=
project=
cleanup() {
  if [ -n "$id" ]; then pod rm -f "$id" >/dev/null || true; fi
  if [ -n "$project" ]; then pod secret rm "$secret-project" >/dev/null || true; fi
  if [ -n "$web" ]; then pod secret rm "$secret-editor" >/dev/null || true; fi
  if [ -n "$created" ]; then pod secret rm "$secret" >/dev/null || true; fi
  rm -rf "$scratch"
}
trap cleanup EXIT
mkdir "$scratch/input" "$scratch/output"
cp mcp/local.sh "$scratch/"
printf '%064d' 1 | pod secret create "$secret" - >/dev/null
created=1
printf '%064d' 0 | pod secret create "$secret-editor" - >/dev/null
web=1
printf '%064d' 2 | pod secret create "$secret-project" - >/dev/null
project=1
# The headless image contains the same native binary as the editor.
id=$(pod run --detach --pull=never --network=none --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --pids-limit=64 --memory=256m --cpus=1 \
  --label io.romy-dtf.project=v1 --secret "$secret-project,target=/run/secrets/romy-project,uid=10001,gid=10001,mode=0400" \
  --secret "$secret-editor,target=/run/secrets/romy-dtf,uid=10001,gid=10001,mode=0400" \
  --secret "$secret,target=/run/secrets/romy-live,uid=10001,gid=10001,mode=0400" \
  --tmpfs /data:rw,size=4m,mode=1777 --label io.romy-dtf.live=v1 \
  --label io.romy-dtf.app=dtf-v1 --entrypoint /bin/sh localhost/romy-dtf-batch:0.2.0 \
  -c 'exec /app/romy-dtf')
attempt=0
until pod exec "$id" /app/romy-dtf health; do
  attempt=$((attempt+1))
  [ "$attempt" -lt 5 ] || exit 1
  sleep 1
done
sed "s/ romy-dtf)\$/ $id)/" mcp/editor.sh >"$scratch/editor.sh"
grep -Fq " $id)" "$scratch/editor.sh"
sed -e "s/ romy-dtf)\$/ $id)/" -e "s/romy-dtf-live,target/$secret,target/" mcp/live.sh >"$scratch/live.sh"
sed -e "s/ romy-dtf)\$/ $id)/" -e "s/romy-dtf-project,target/$secret-project,target/" mcp/project.sh >"$scratch/project.sh"
grep -Fq " $id)" "$scratch/project.sh"
grep -Fq "$secret-project,target" "$scratch/project.sh"
grep -Fq " $id)" "$scratch/live.sh"
grep -Fq "$secret,target" "$scratch/live.sh"
sed 's|^root=.*|root=$(dirname "$0")|' mcp/batch.sh >"$scratch/batch.sh"
grep -Fqx 'root=$(dirname "$0")' "$scratch/batch.sh"
node --import tsx mcp/live-test.ts "$scratch" "$id"
