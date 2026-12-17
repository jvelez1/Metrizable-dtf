#!/bin/sh
# Exercise the macOS launchers without starting Podman or accessing user settings.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d "${TMPDIR:-/tmp}/romy-live.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/mcp" "$tmp/bin"
export HOME="$tmp" PATH="$tmp/bin:$PATH"
sed '/^export PATH=/d' Start.command > "$tmp/Start.command"
sed '/^export PATH=/d' mcp/local.sh > "$tmp/mcp/local.sh"
cp mcp/live.sh mcp/project.sh "$tmp/mcp/"
printf '#!/bin/sh\nexit 0\n' > "$tmp/mcp/build.sh"
chmod +x "$tmp/mcp/build.sh"
cat > "$tmp/bin/podman" <<'STUB'
#!/bin/sh
set -eu
if [ "$1" = machine ]; then
  printf 'MemTotal: 4194304\nMemAvailable: 3145728\n'
  exit 0
fi
if [ "$1" = system ]; then
  echo 'podman-machine-default ssh://user@127.0.0.1:42/run/user/1/podman/podman.sock'
  exit 0
fi
[ "$1" = --connection ] && [ "$2" = podman-machine-default ]
shift 2
echo "$*" >> "$HOME/calls"
if [ -n "${ROMY_DTF_PROBE_RUN:-}" ]; then
  case "$*" in
    info*) echo true ;;
    'image exists '*) exit 1 ;;
    run*'--label io.romy-dtf.probe='"$ROMY_DTF_PROBE_RUN "*)
      case "$*" in
        *:missing-*) echo "missing image missing-$ROMY_DTF_PROBE_RUN" >&2; exit 125 ;;
        *) echo "$ROMY_DTF_PROBE_RUN" > "$HOME/probe-id" ;;
      esac ;;
    "ps --all --quiet --filter label=io.romy-dtf.probe=$(cat "$HOME/probe-id")")
      if [ -e "$HOME/leak" ]; then echo leaked-probe; fi ;;
    ps*) echo active-live-adapter ;;
    *) exit 2 ;;
  esac
  exit 0
fi
case "$*" in
  info*) echo true ;;
  'container exists romy-dtf') test -e "$HOME/exists" ;;
  'ps '*) printf 'own\nother\nunrelated\n' ;;
  inspect*'NetworkMode'*own) echo 'container:old' ;;
  inspect*'NetworkMode'*other) echo 'container:another' ;;
  inspect*'ImageName'*own) echo 'localhost/romy-dtf-mcp:0.2.0 /usr/local/bin/romy-dtf-mcp-probe editor' ;;
  inspect*'and .State.Running'*) echo new ;;
  inspect*'romy-dtf.app'*) echo dtf-v1 ;;
  inspect*'romy-dtf.live'*) if [ -e "$HOME/live" ]; then echo v1; fi ;;
  inspect*'State.Running'*) echo true ;;
  inspect*'.Id'*) echo old ;;
  'rm romy-dtf') rm "$HOME/exists" ;;
  'rm --force --ignore own'|'stop --time 15 romy-dtf'|build*|exec*|'image exists'*) ;;
  'secret create'*) test "$(wc -c | tr -d ' ')" = 64 ;;
  run*'--name romy-dtf'*) touch "$HOME/exists"
    case "$*" in *'io.romy-dtf.live=v1'*) touch "$HOME/live" ;; *) rm -f "$HOME/live" ;; esac ;;
  run*'--network=container:new'*) ;;
  *) exit 2 ;;
esac
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/bin/sh
case "$*" in *api/current*) cat >/dev/null; printf 200 ;; esac
STUB
cat > "$tmp/bin/open" <<'STUB'
#!/bin/sh
case "$1" in *'&live=1') echo live ;; *) echo review ;; esac > "$HOME/mode"
STUB
chmod +x "$tmp/bin/"*
touch "$tmp/exists"
sh "$tmp/Start.command" --live
grep -qx live "$tmp/mode"
grep -q '^rm --force --ignore own$' "$tmp/calls"
if grep -Eq '^rm .*other|^rm .*unrelated|^volume rm|--depend' "$tmp/calls"; then exit 1; fi
grep -q 'RomyDTF-Exports:/exports:rw' "$tmp/calls"
grep -q 'romy-dtf-data:/data:U' "$tmp/calls"
sh "$tmp/Start.command"
grep -qx live "$tmp/mode"
sh "$tmp/mcp/live.sh"
grep 'network=container:new' "$tmp/calls" | grep -q 'romy-dtf-live,target=/run/secrets/romy-live'
sh "$tmp/mcp/project.sh"
grep 'network=container:new' "$tmp/calls" | grep 'romy-dtf-project,target=/run/secrets/romy-project' > "$tmp/project-call"
if grep -Eq 'romy-dtf-live|romy-dtf-key|--volume|--publish' "$tmp/project-call"; then exit 1; fi
grep -q 'romy-dtf-batch:0.2.0 project$' "$tmp/project-call"
sh "$tmp/Start.command" --review
grep -qx review "$tmp/mode"
if grep 'run .*--name romy-dtf' "$tmp/calls" | tail -1 | grep -Eq 'romy-dtf-live|:/exports:'; then exit 1; fi
echo 'PASS simulated launcher upgrade, scoped adapter cleanup, Live credentials, relaunch and return to Review'

# A failed update should identify the exact stage without switching Codex,
# leaking command output or touching the previous app.
sed '/^export PATH=/d' 'Enable Live.command' > "$tmp/Enable Live.command"
chmod +x "$tmp/Start.command"
export CODEX_HOME="$tmp/test-profile"
mkdir "$CODEX_HOME"
cat > "$tmp/bin/codex" <<'STUB'
#!/bin/sh
echo "$*" >>"$HOME/codex-calls"
STUB
chmod +x "$tmp/bin/codex"
printf '#!/bin/sh\necho "private-output-marker" >&2\nexit 32\n' > "$tmp/mcp/build.sh"
: > "$tmp/calls"
if printf '\n' | sh "$tmp/Enable Live.command" > "$tmp/result" 2>&1; then exit 1; else result=$?; fi
test "$result" = 32
grep -qx 'Building and checking the MCP image' "$tmp/.live-setup.log"
grep -qx 'Exit 32' "$tmp/.live-setup.log"
grep -q 'Live setup stopped' "$tmp/result"
test ! -e "$tmp/codex-calls"
if grep -q 'private-output-marker' "$tmp/.live-setup.log" || grep -Eq '^rm |^stop ' "$tmp/calls"; then exit 1; fi
printf '#!/bin/sh\nexit 0\n' > "$tmp/mcp/build.sh"
printf '\n' | sh "$tmp/Enable Live.command" > "$tmp/result" 2>&1
grep -qx 'Live setup completed' "$tmp/.live-setup.log"
grep -q '^mcp add romy_dtf -- ' "$tmp/codex-calls"
echo 'PASS simulated setup failure leaves Codex and app alone, redacted stage log, successful retry'

# The same image backs the sample, Live and Review. Exercise both outcomes
# of verify.sh without starting clients or waiting for the real retry timeout.
cp mcp/verify.sh mcp/stdio.sh "$tmp/mcp/"
printf '#!/bin/sh\nexec ./mcp/stdio.sh\n' > "$tmp/bin/node"
printf '#!/bin/sh\nexit 0\n' > "$tmp/bin/sleep"
cp "$tmp/bin/sleep" "$tmp/bin/claude"
chmod +x "$tmp/bin/"*
sh "$tmp/mcp/verify.sh" > "$tmp/result"
grep -q '^PASS no probe containers remain' "$tmp/result"
first=$(cat "$tmp/probe-id")
touch "$tmp/leak"
if sh "$tmp/mcp/verify.sh" > "$tmp/result" 2>&1; then exit 1; fi
test "$first" != "$(cat "$tmp/probe-id")"
grep -q 'Probe containers still present.*leaked-probe' "$tmp/result"
echo 'PASS simulated probe cleanup ignores active adapters and detects a leak from its own run'
