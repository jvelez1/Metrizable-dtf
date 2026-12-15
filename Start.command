#!/bin/sh
# Apple Silicon launcher. Only use the default local, rootless Podman machine.
set -eu
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
app=metrizable-dtf
image=localhost/metrizable-dtf:0.1.0
keys="$HOME/Library/Application Support/Metrizable-dtf"
fail() { printf '%s\n' "$*" >&2; exit 1; }
pod() { podman --connection podman-machine-default "$@"; }
case "${1:-}" in
  ""|--build) ;;
  *) fail 'Usage  ./Start.command [--build]' ;;
esac
command -v podman >/dev/null || fail 'Install Podman for macOS first.'
unset CONTAINER_HOST CONTAINER_CONNECTION
uri=$(podman system connection list --format '{{.Name}} {{.URI}}' | awk '$1=="podman-machine-default"{print $2}')
case "$uri" in
  ssh://*@127.0.0.1:*/run/user/*/podman/podman.sock) ;;
  *) fail 'A local rootless podman-machine-default connection is required. Check Podman Desktop.' ;;
esac
if ! pod info >/dev/null 2>&1; then
  podman machine start podman-machine-default || fail 'Could not reach the local Podman machine. Check Podman Desktop.'
fi
[ "$(pod info --format '{{.Host.Security.Rootless}}')" = true ] || fail 'This launcher requires rootless Podman.'
if [ "${1:-}" = --build ] || ! pod image exists "$image"; then
  pod build --tag "$image" .
fi
if pod container exists "$app"; then
  [ "$(pod inspect --type container --format '{{index .Config.Labels "io.metrizable.app"}}' "$app")" = dtf-v1 ] || fail 'The container name is already in use.'
  if [ "${1:-}" = --build ]; then
    pod stop --time 15 "$app" >/dev/null
    pod rm "$app" >/dev/null
  fi
fi
if ! pod container exists "$app"; then
  mkdir -p "$keys"
  key=$(openssl rand -hex 32)
  printf '%s' "$key" > "$keys/launch-key"
  chmod 600 "$keys/launch-key"
  printf '%s' "$key" | pod secret create --replace "$app-key" - >/dev/null
  pod run --detach --name "$app" --label io.metrizable.app=dtf-v1 \
    --pull=never --read-only --cap-drop=ALL --security-opt=no-new-privileges \
    --pids-limit=64 --memory=1g --cpus=2 \
    --secret "$app-key,target=/run/secrets/mdtf,uid=10001,gid=10001,mode=0400" \
    --volume "$app-data:/data:U" --publish 127.0.0.1:3847:8080 \
    "$image" >/dev/null
else
  [ -r "$keys/launch-key" ] || fail 'Missing launch key. Recreate the container using ./Start.command --build.'
  key=$(cat "$keys/launch-key")
  if [ "$(pod inspect --type container --format '{{.State.Running}}' "$app")" != true ]; then
    pod start "$app" >/dev/null
  fi
fi
[ "${#key}" = 64 ] || fail 'Invalid launch key.'
case "$key" in *[!0-9a-f]*) fail 'Invalid launch key.' ;; esac
for attempt in $(seq 1 30); do
  if pod exec "$app" /app/metrizable health >/dev/null 2>&1 && \
      curl -fsS --noproxy '*' --max-time 2 http://127.0.0.1:3847/health >/dev/null 2>&1; then
    printf '%s\n' 'Metrizable-dtf is running on this Mac at 127.0.0.1 on port 3847.'
    open "http://127.0.0.1:3847/#key=$key"
    exit 0
  fi
  sleep 1
done
fail 'The local editor failed its health check. Inspect podman logs metrizable-dtf.'
