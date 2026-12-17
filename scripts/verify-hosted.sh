#!/bin/sh
# Run from a checkout with npm dependencies and Playwright Chromium installed.
# Never reuse the Finder container, credentials, data volume or export directory.
set -eu
cd "$(dirname "$0")/.."
repo=$PWD
node=$(command -v node)
. ./mcp/local.sh
pod() { podman --connection podman-machine-default "$@"; }
[ "$(pod info --format '{{.Host.Security.Rootless}}')" = true ]
unset ONLY
loader=$("$node" -p "require.resolve('tsx')")
"$node" --input-type=module <<'JS'
import { chromium } from 'playwright'
import { createServer } from 'node:net'
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 12)) throw Error('Use Node 22.12 or newer')
const server = createServer()
server.listen(8080, '127.0.0.1', () => server.close())
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
await browser.close()
JS

# Refresh the two local adapter images and run the existing transport checks.
sh mcp/verify-live.sh
scratch=$(mktemp -d "$HOME/romy-integration.XXXXXXXX")
name=romy-check-$(echo "${scratch##*.}" | tr '[:upper:]' '[:lower:]')
tag=localhost/$name
images=
secrets=
id=
remove_host() {
  [ -n "$id" ] || return 0
  # The clients close their pipes before Podman finishes asynchronous --rm.
  attempt=0
  while :; do
    adapters=$(pod ps -aq --filter "label=io.romy-dtf.adapter=$id") || return 1
    [ -n "$adapters" ] || break
    attempt=$((attempt+1))
    [ "$attempt" -le 15 ] || { echo "Test adapters still attached to $id" >&2; return 1; }
    sleep 1
  done
  pod rm -f "$id" >/dev/null || return 1
  id=
}
cleanup() {
  status=$?
  trap - EXIT
  remove_host || status=1
  for key in $secrets; do pod secret rm "$key" >/dev/null || status=1; done
  for image in $images; do pod rmi "$image" >/dev/null || status=1; done
  rm -rf "$scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

mkdir -p "$scratch/src" "$scratch/dist" "$scratch/tests/fixtures" "$scratch/exports" "$scratch/live" "$scratch/project"
cp src/summit.svg "$scratch/src/"
cp tests/fixtures/v1-e982020.mdtf "$scratch/tests/fixtures/"
cp mcp/local.sh "$scratch/"
# Use the actual container build even on Macs with no Rust toolchain.
pod build --target editor --tag "$tag:editor" .
images="$tag:editor"
id=$(pod create --pull=never --network=none "$tag:editor" true)
pod cp "$id:/build/src/engine.wasm" "$scratch/src/engine.wasm"
remove_host
pod build --tag "$tag:app" .
images="$tag:app $images"
for key in "$name-web" "$name-live" "$name-project"; do
  openssl rand -hex 32 >"$scratch/random"
  tr -d '\n' <"$scratch/random" >"$scratch/$key"
  pod secret create "$key" - <"$scratch/$key" >/dev/null
  secrets="$key $secrets"
done
start_host() {
  id=$(pod run --detach --init --rm --pull=never --read-only --cap-drop=ALL \
    --security-opt=no-new-privileges --pids-limit=64 --memory=1g --cpus=2 \
    --userns=keep-id:uid=10001,gid=10001 --user 10001:10001 \
    --publish 127.0.0.1:8080:8080 --tmpfs /data:rw,size=256m,mode=1777 \
    --volume "$scratch/exports:/exports:rw" --label io.romy-dtf.app=dtf-v1 \
    --label io.romy-dtf.live=v1 --label io.romy-dtf.project=v1 \
    --secret "$name-web,target=/run/secrets/romy-dtf,uid=10001,gid=10001,mode=0400" \
    --secret "$name-live,target=/run/secrets/romy-live,uid=10001,gid=10001,mode=0400" \
    --secret "$name-project,target=/run/secrets/romy-project,uid=10001,gid=10001,mode=0400" "$tag:app")
  attempt=0
  until pod exec "$id" /app/romy-dtf health; do
    attempt=$((attempt+1))
    [ "$attempt" -lt 10 ] || exit 1
    sleep 1
  done
}

# The suites resolve their fixtures and outputs relative to the working directory.
suite() { (cd "$scratch" && "$node" --import "$loader" "$repo/tests/$1.ts" "$scratch"); }
start_host
pod cp "$id:/app/dist/index.html" "$scratch/dist/index.html"
ROMY_DTF_KEY_FILE="$scratch/$name-web" ROMY_DTF_PORT=8080 suite backend
remove_host
for test in browser artwork project garment; do suite "$test"; done
PODMAN_IMAGE="$tag:app" suite persistence

start_host
for mode in live project; do
  file="$scratch/$mode.sh"
  sed -e "s/ romy-dtf)\$/ $id)/" -e "s/romy-dtf-$mode,target/$name-$mode,target/" "mcp/$mode.sh" >"$file"
  grep -Fq " $id)" "$file"
  grep -Fq "$name-$mode,target" "$file"
  chmod 700 "$file"
done
ROMY_DTF_KEY_FILE="$scratch/$name-web" suite hosted
remove_host
