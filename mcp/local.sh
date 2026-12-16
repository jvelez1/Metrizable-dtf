# Check the same local-only Podman machine as the Finder launcher.
export PATH="/opt/homebrew/bin:/opt/podman/bin:/usr/local/bin:$PATH"
unset CONTAINER_HOST CONTAINER_CONNECTION
uri=$(podman system connection list --format '{{.Name}} {{.URI}}' 2>/dev/null | awk '$1=="podman-machine-default"{print $2}')
case "$uri" in
  ssh://*@127.0.0.1:*/run/user/*/podman/podman.sock) ;;
  *) echo 'A local rootless podman-machine-default is required.' >&2; exit 1 ;;
esac
