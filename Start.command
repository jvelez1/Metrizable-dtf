#!/bin/sh
# Apple Silicon launcher. Only use the default local, rootless Podman machine.
set -eu
umask 077
export PATH="/opt/homebrew/bin:/opt/podman/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
app=romy-dtf
image=localhost/romy-dtf:0.1.0
keys="$HOME/Library/Application Support/RomyDTF"
fail() { printf '%s\n' "$*" >&2; exit 1; }
pod() { podman --connection podman-machine-default "$@"; }
# Report only fixed step names to the optional Live setup wrapper.
live_step() {
  if [ "${ROMY_LIVE_SETUP:-}" = 1 ]; then
    printf '%s\n' "$1" > .live-setup.log
    printf 'RomyDTF · %s\n' "$1"
  fi
}
# Show Podman's own message, then what to do about it.
not_started() {
  printf '%s\n' "$1" >&2
  case "$1" in *"address already in use"*)
    fail 'Port 3847 is already used by another program on this Mac. Close it and open Start.command again. To identify it, run: lsof -nP -iTCP:3847 -sTCP:LISTEN' ;;
  esac
  fail 'Podman could not start RomyDTF. See the message above, then run: podman --connection podman-machine-default logs romy-dtf'
}
case "${1:-}" in
  ""|--build|--live|--review) ;;
  *) fail 'Usage  ./Start.command [--build|--live|--review]' ;;
esac
live_step 'Checking the local Podman machine'
command -v podman >/dev/null || fail 'Podman is not installed. Install it from https://podman.io and open Start.command again. Docker is not needed.'
unset CONTAINER_HOST CONTAINER_CONNECTION
uri=$(podman system connection list --format '{{.Name}} {{.URI}}' 2>/dev/null | awk '$1=="podman-machine-default"{print $2}')
case "$uri" in
  ssh://*@127.0.0.1:*/run/user/*/podman/podman.sock) ;;
  *) fail 'No local rootless machine named podman-machine-default was found. To create one, run: podman machine init && podman machine start' ;;
esac
if ! pod info >/dev/null 2>&1; then
  podman machine start podman-machine-default || fail 'The Podman machine did not start. See the message above, or start it from Podman Desktop, then open Start.command again.'
fi
[ "$(pod info --format '{{.Host.Security.Rootless}}')" = true ] || fail 'This Podman machine runs as root. RomyDTF requires rootless mode. Changing it restarts the machine and hides containers created as root.'
mode=review
if pod container exists "$app"; then
  [ "$(pod inspect --type container --format '{{index .Config.Labels "io.romy-dtf.app"}}' "$app")" = dtf-v1 ] || fail 'The container name romy-dtf belongs to another app.'
  if [ "$(pod inspect --type container --format '{{index .Config.Labels "io.romy-dtf.live"}}' "$app")" = v1 ]; then mode=live; fi
fi
case "${1:-}" in
  --live) mode=live ;;
  --review) mode=review ;;
esac
if [ "$mode" = live ]; then
  exports="$HOME/RomyDTF-Exports"
  case "$exports" in *:*|*,*) fail 'Unsupported export path.' ;; esac
  [ ! -L "$exports" ] || fail 'Use a dedicated export folder, not a symlink.'
  mkdir -p "$exports"
  [ -w "$exports" ] || fail 'The export folder is not writable.'
fi
if [ -n "${1:-}" ] || ! pod image exists "$image"; then
  # The bundled export test needs about 1 GiB. Without this check, the VM can run out of
  # memory and stop unrelated containers.
  live_step 'Checking available memory'
  memory=$(podman machine ssh podman-machine-default cat /proc/meminfo </dev/null 2>/dev/null | \
    awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{if (t && a) print int(a/1024), (int(t/1048576)+3)*1024}') || memory=
  [ -n "$memory" ] || fail 'Could not read the available memory of the Podman machine, so nothing was built. Check that this works, then try again: podman machine ssh podman-machine-default cat /proc/meminfo'
  free=${memory% *}
  if [ "$free" -lt 1200 ]; then
    # Suggest about 2 GiB more than the machine has now, never less.
    fail "Building RomyDTF needs 1200 MiB of available memory in the Podman machine. It has $free MiB. Stop containers you do not need, or give the machine more memory. This stops every container in it: podman machine stop && podman machine set --memory ${memory#* } podman-machine-default && podman machine start"
  fi
  live_step 'Building the editor image'
  pod build --tag "$image" . || fail 'The image build failed. See the message above. The first build needs internet access. Exit status 137 means the Podman machine ran out of memory. Any existing RomyDTF container and saved project were not changed.'
fi
if [ -n "${1:-}" ] && [ "$mode" = live ]; then
  live_step 'Building and checking the MCP image'
  ./mcp/build.sh
fi
if [ -n "${1:-}" ] && pod container exists "$app"; then
  # Only retire our stdio sidecars. Leave all unrelated containers and volumes alone.
  live_step 'Checking previous MCP connections'
  old=$(pod inspect --type container --format '{{.Id}}' "$app")
  [ -n "$old" ] || fail 'Could not identify the old editor.'
  # An image rebuild may have moved the tag. Inspect container metadata by ID.
  for candidate in $(pod ps --all --quiet --no-trunc); do
    network=$(pod inspect --type container --format '{{.HostConfig.NetworkMode}}' "$candidate" 2>/dev/null) || continue
    [ "$network" = "container:$old" ] || continue
    case "$(pod inspect --type container --format '{{.ImageName}} {{.Path}} {{range .Args}}{{.}}{{end}}' "$candidate")" in
      "localhost/romy-dtf-mcp:0.2.0 /usr/local/bin/romy-dtf-mcp-probe editor"|"localhost/romy-dtf-mcp:0.2.0 /usr/local/bin/romy-dtf-mcp-probe live"|"localhost/romy-dtf-batch:0.2.0 /usr/local/bin/romy-dtf-mcp-probe project")
        pod rm --force --ignore "$candidate" >/dev/null ;;
    esac
  done
  live_step 'Replacing the previous editor container'
  pod stop --time 15 "$app" >/dev/null
  if ! pod rm "$app" >/dev/null; then
    pod start "$app" >/dev/null || true
    fail 'Close remaining MCP clients and retry. The previous container was retained.'
  fi
fi
if ! pod container exists "$app"; then
  live_step 'Preparing local credentials'
  mkdir -p "$keys"
  key=$(openssl rand -hex 32)
  printf '%s' "$key" > "$keys/launch-key"
  chmod 600 "$keys/launch-key"
  printf '%s' "$key" | pod secret create --replace "$app-key" - >/dev/null
  project_key=$(openssl rand -hex 32)
  printf '%s' "$project_key" | pod secret create --replace "$app-project" - >/dev/null
  unset project_key
  set --
  if [ "$mode" = live ]; then
    live_key=$(openssl rand -hex 32)
    printf '%s' "$live_key" | pod secret create --replace "$app-live" - >/dev/null
    unset live_key
    set -- --label io.romy-dtf.live=v1 --userns=keep-id:uid=10001,gid=10001 --user 10001:10001 \
      --secret "$app-live,target=/run/secrets/romy-live,uid=10001,gid=10001,mode=0400" \
      --volume "$exports:/exports:rw"
  fi
  # --init forwards the stop signal. The health check lives here because OCI images cannot store one.
  live_step 'Starting the new container'
  err=$(pod run "$@" --detach --init --name "$app" --label io.romy-dtf.app=dtf-v1 \
    --health-cmd '["/app/romy-dtf","health"]' --health-interval=30s --health-timeout=5s --health-retries=3 \
    --pull=never --read-only --cap-drop=ALL --security-opt=no-new-privileges \
    --pids-limit=64 --memory=1g --cpus=2 \
    --label io.romy-dtf.project=v1 --secret "$app-project,target=/run/secrets/romy-project,uid=10001,gid=10001,mode=0400" \
    --secret "$app-key,target=/run/secrets/romy-dtf,uid=10001,gid=10001,mode=0400" \
    --volume "$app-data:/data:U" --publish 127.0.0.1:3847:8080 \
    "$image" 2>&1 >/dev/null) || not_started "$err"
else
  [ -r "$keys/launch-key" ] || fail 'The launch key is missing. To create a new one and keep the saved project, run this and open Start.command again: podman --connection podman-machine-default rm --force romy-dtf'
  key=$(cat "$keys/launch-key")
  if [ "$(pod inspect --type container --format '{{.State.Running}}' "$app")" != true ]; then
    err=$(pod start "$app" 2>&1 >/dev/null) || not_started "$err"
  fi
fi
live_step 'Checking editor health and access'
bad_key='The saved launch key does not match RomyDTF. To create a new one and keep the saved project, run this and open Start.command again: podman --connection podman-machine-default rm --force romy-dtf'
[ "${#key}" = 64 ] || fail "$bad_key"
case "$key" in *[!0-9a-f]*) fail "$bad_key" ;; esac
for attempt in $(seq 1 30); do
  if pod exec "$app" /app/romy-dtf health >/dev/null 2>&1 && \
      curl -q -fsS --noproxy '*' --max-time 2 http://127.0.0.1:3847/health >/dev/null 2>&1; then
    # Health alone does not prove that the key and the stored project work. The key goes through stdin.
    code=$(printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -q -sS -K - -o /dev/null -w '%{http_code}' \
      --noproxy '*' --max-time 15 http://127.0.0.1:3847/api/current) || code=none
    case "$code" in
      200) ;;
      401) fail "$bad_key" ;;
      *) fail "RomyDTF started but could not read its saved project (response $code). Do not delete the romy-dtf-data volume. Run: podman --connection podman-machine-default logs romy-dtf" ;;
    esac
    printf '%s\n' 'RomyDTF is running on this Mac at 127.0.0.1 on port 3847.'
    suffix=
    if [ "$mode" = live ]; then suffix='&live=1'; fi
    live_step 'Opening the editor'
    open "http://127.0.0.1:3847/#key=$key$suffix" || fail 'RomyDTF is running but no browser opened. Choose a default browser in System Settings, then open Start.command again.'
    exit 0
  fi
  sleep 1
done
fail 'RomyDTF started but did not answer within 30 seconds. Run: podman --connection podman-machine-default logs romy-dtf'
