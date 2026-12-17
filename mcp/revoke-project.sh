#!/bin/sh
# Owner-only emergency stop, even with no editor tab or MCP client open.
set -eu
[ "$#" -eq 0 ] || exit 2
key=$(cat "$HOME/Library/Application Support/RomyDTF/launch-key")
case "$key" in *[!0-9a-f]*) exit 1 ;; esac
[ "${#key}" = 64 ] || exit 1
printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -q --noproxy '*' -fsS -K - \
  --max-time 10 -X POST -o /dev/null http://127.0.0.1:3847/api/project/revoke
echo 'Project access revoked.'
