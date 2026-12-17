#!/bin/sh
# One-time, explicit opt-in for this local Codex installation.
set -eu
umask 077
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/opt/podman/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
command -v codex >/dev/null || { echo 'Install the Codex CLI first.' >&2; exit 1; }
config="${CODEX_HOME:-$HOME/.codex}/config.toml"
if [ -L "$config" ]; then echo 'Configure this linked Codex profile manually.' >&2; exit 1; fi
# Re-registering a Codex server drops its per-tool policy. Only replace a
# plain launcher registration. Keep an existing Live setup byte-for-byte.
registered=false
if [ -f "$config" ]; then
  codex mcp list --json >/dev/null
  if entry=$(codex mcp get --json romy_dtf 2>/dev/null); then
    current=$(printf '%s' "$entry" | plutil -extract transport.command raw -o - - 2>/dev/null || true)
    if [ "$current" = "$PWD/mcp/live.sh" ]; then
      registered=true
    elif ! awk '
      /^[[:space:]]*\[/ {
        if ($0 ~ /^[[:space:]]*\[mcp_servers[.]romy_dtf\][[:space:]]*$/) { inside=1; seen++; next }
        if ($0 ~ /romy_dtf/) bad=1
        inside=0
      }
      inside && !/^[[:space:]]*(#|$|command[[:space:]]*=|args[[:space:]]*=)/ {bad=1}
      END {exit (bad || seen!=1)}
    ' "$config"; then
      echo 'Existing romy_dtf policy detected. Keep those permissions and change only its launcher manually.' >&2
      exit 1
    fi
  elif grep -q 'romy_dtf' "$config"; then
    echo 'Could not verify the existing romy_dtf registration. Check the Codex profile.' >&2
    exit 1
  fi
fi
echo 'Live allows automatic measurements, reversible edits and new PNGs in ~/RomyDTF-Exports.'
echo 'It connects all sessions using this local launcher. Your AI provider may receive settings.'
echo 'Artwork and garment previews each require separate opt-in in the editor. Save your work and close old tabs.'
echo 'Press Return to enable Live and configure romy_dtf in Codex, or Ctrl+C to cancel.'
read -r answer
[ -z "$answer" ] || exit 1
# Record stages only. Never capture Podman output, credentials, or launch links.
export ROMY_LIVE_SETUP=1
if [ -L .live-setup.log ]; then echo 'Refusing a linked setup log.' >&2; exit 1; fi
printf '%s\n' 'Preparing Live setup' > .live-setup.log
finish() {
  result=$?
  if [ "$result" -eq 0 ]; then
    printf '%s\n' 'Live setup completed' > .live-setup.log
  else
    printf 'Live setup stopped during "%s" (exit %s). See the first error above.\n' "$(cat .live-setup.log)" "$result" >&2
    printf 'Exit %s\n' "$result" >> .live-setup.log
  fi
}
trap finish EXIT
if [ "$registered" = true ]; then
  ./Start.command --live
  echo 'Existing Live registration and permissions preserved. Reconnect Codex.'
  exit 0
fi
if [ -f "$config" ]; then
  backup=$(mktemp "$config.before-romy.XXXXXXXX")
  cat "$config" > "$backup"
  echo "Previous Codex configuration saved in $backup"
fi
./Start.command --live
printf '%s\n' 'Registering the Codex connector' > .live-setup.log
codex mcp add romy_dtf -- "$PWD/mcp/live.sh"
# Limit approval to known Live tools. Never grant future destructive tools.
if ! grep -Fq '[mcp_servers.romy_dtf.tools.' "$config" &&
   ! grep -Fq '[mcp_servers.romy_dtf.tools]' "$config"; then
  for tool in document_state geometry_measure preflight_run request_status session_pair commands_edit commands_propose commands_apply history_undo history_redo export_create preview_render \
    garment_configure garment_add_placement garment_update_placement garment_remove_placement garment_preview garment_export; do
    printf '\n[mcp_servers.romy_dtf.tools.%s]\napproval_mode = "approve"\n' "$tool" >> "$config"
  done
fi
printf '%s\n' 'Verifying the Codex connector' > .live-setup.log
codex mcp get romy_dtf >/dev/null
echo 'Restart Codex and ask it to use romy_dtf.document_state.'
