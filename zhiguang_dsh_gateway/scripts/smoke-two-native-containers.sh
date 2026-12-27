#!/usr/bin/env bash
# Local disposable test only: one gateway, two real DSH containers, mock identities/model.
set -euo pipefail
image=${1:?Usage: smoke-two-native-containers.sh <local DSH image>}
prefix="zg-native-smoke-$$-$RANDOM-$RANDOM"
gateway=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
if command -v cygpath >/dev/null 2>&1; then gateway=$(cygpath -am "$gateway"); fi
containers=()
volumes=()
cleanup() {
  for name in "${containers[@]}"; do docker stop -t 3 "$name" >/dev/null 2>&1 || true; done
  for volume in "${volumes[@]}"; do docker volume rm "$volume" >/dev/null 2>&1 || true; done
}
trap cleanup EXIT
common=(--rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 100 --memory 768m --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=192m)
for key in u41 u42; do
  volume="$prefix-$key"
  docker volume create "$volume" >/dev/null
  volumes+=("$volume")
  docker run "${common[@]}" --user 0:0 --cap-add CHOWN --mount "type=volume,source=$volume,target=/socket" \
    --entrypoint node "$image" -e 'require("node:fs").chownSync("/socket",1000,1000)'
  name="$prefix-$key"
  docker run "${common[@]}" -d --name "$name" --user 1000:1000 \
    --mount "type=volume,source=$volume,target=/fixture/socket" \
    --mount "type=bind,source=$gateway,target=/work,readonly" -w /work \
    -e DSH_INSTALL_DIR=/app/node_modules/@deepseek-ai/dsh --entrypoint node "$image" \
    scripts/smoke-native-socket-instance.mjs "$key" >/dev/null
  containers+=("$name")
done
if ! docker run "${common[@]}" --user 1000:1000 \
    --mount "type=volume,source=$prefix-u41,target=/fixtures/u41,readonly" \
    --mount "type=volume,source=$prefix-u42,target=/fixtures/u42,readonly" \
    --mount "type=bind,source=$gateway,target=/work,readonly" -w /work --entrypoint node "$image" \
    scripts/smoke-native-socket-gateway.mjs; then
  for name in "${containers[@]}"; do docker logs --tail 15 "$name" >&2 || true; done
  exit 1
fi
