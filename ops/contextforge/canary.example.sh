#!/usr/bin/env sh
# Run from this directory after the trial gateway is deployed. The caller passes
# the non-admin token on stdin (not in argv). Replace URLs and tool names.
set -eu
: "${MCP_CANARY_URL:?Set the approved HTTPS virtual server URL}"
: "${MCP_CANARY_TOOL:?Set an approved read-only tool name}"
: "${MCP_CANARY_CA_FILE:?Set the absolute path to the trusted pilot CA or pinned certificate}"
case $MCP_CANARY_CA_FILE in /*) ;; *) echo 'Use an absolute path for the trusted certificate.' >&2; exit 2 ;; esac
[ -f "$MCP_CANARY_CA_FILE" ] && [ -r "$MCP_CANARY_CA_FILE" ] || { echo 'Trusted certificate file is unavailable.' >&2; exit 2; }
[ "$#" -gt 0 ] || { echo 'Pass the complete approved set as tool-name arguments.' >&2; exit 2; }
[ -f ./sdk-canary.py ] || { echo 'Run from the ContextForge deployment directory.' >&2; exit 2; }
# Positional parameters contain only tool names, never the bearer.
set -- "$@" --
while [ "$1" != -- ]; do
  tool=$1; shift
  set -- "$@" --expect "$tool"
done
shift
# Resolve the exact pinned image from the production Compose configuration.
image=$(docker compose -f compose.yaml config --images)
arguments=${MCP_CANARY_ARGUMENTS:-'{}'}
exec docker run --rm -i --pull never --mount "type=bind,source=$(pwd)/sdk-canary.py,target=/tmp/sdk-canary.py,readonly" \
  --mount "type=bind,source=$MCP_CANARY_CA_FILE,target=/tmp/canary-ca.pem,readonly" \
  --entrypoint python3 "$image" /tmp/sdk-canary.py "$MCP_CANARY_URL" --token-stdin --ca-file /tmp/canary-ca.pem \
  --require-auth-challenge --tool "$MCP_CANARY_TOOL" --arguments "$arguments" "$@"
