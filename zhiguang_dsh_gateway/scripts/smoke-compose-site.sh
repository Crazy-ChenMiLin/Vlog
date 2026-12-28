#!/usr/bin/env bash
# Closed Compose acceptance; no production ports, credentials, or Docker socket mounts.
set -euo pipefail
image=${1:?Usage: smoke-compose-site.sh <local pinned DSH image>}
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
id="zg-compose-smoke-$$-$RANDOM"
scratch=$(mktemp -d "/tmp/$id.XXXXXXXX")
chmod 0755 "$scratch"
export ZG_DSH_IMAGE="$image" ZG_DSH_UID=1000 ZG_DSH_GID=1000 ZG_DSH_CODE_DIR="$root"
export ZG_DSH_SITE_ORIGIN=https://fixture.invalid ZG_NATIVE_SITE_ORIGIN=https://fixture.invalid
export ZG_DSH_MODEL_URL=https://model.fixture.invalid ZG_DSH_MODEL_ID=auto/deepseek-v4.1-flash ZG_DSH_TENANT_EGRESS_NETWORK="$id-egress"
projects=()
cleanup() {
  for key in "${projects[@]}"; do docker compose --env-file "$scratch/$key.env" -p "$id-$key" -f "$root/deploy/compose.tenant.yaml" down >/dev/null 2>&1 || true; done
  docker network rm "$id-egress" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create --internal "$id-egress" >/dev/null
mkdir -p "$scratch/sockets/u41" "$scratch/sockets/u42"
docker run --rm --pull never --network none --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add FOWNER \
  --mount "type=bind,source=$scratch/sockets,target=/sockets" --entrypoint sh "$image" \
  -c 'chmod 0755 /sockets && chown 0:0 /sockets'
for key in u41 u42; do
  mkdir -p "$scratch/$key/state" "$scratch/sockets/$key"
  printf 'fixture-key-%s\n' "$key" > "$scratch/$key/model-key"
  docker run --rm --pull never --network none --cap-drop ALL --cap-add CHOWN \
    --mount "type=bind,source=$scratch/$key,target=/data" \
    --mount "type=bind,source=$scratch/sockets/$key,target=/socket" \
    --entrypoint sh "$image" -c 'chmod 0700 /data/state /socket; chmod 0600 /data/model-key; chown 1000:1000 /data/state /data/model-key /socket'
  printf '%s\n' "ZG_DSH_TENANT_KEY=$key" "ZG_DSH_TENANT_STATE_DIR=$scratch/$key/state" \
    "ZG_DSH_TENANT_SOCKET_DIR=$scratch/sockets/$key" "ZG_DSH_TENANT_MODEL_KEY_FILE=$scratch/$key/model-key" > "$scratch/$key.env"
  projects+=("$key")
  docker compose --env-file "$scratch/$key.env" -p "$id-$key" -f "$root/deploy/compose.tenant.yaml" up -d
done
# Run the actual site entrypoint in another namespace with synthetic auth, sharing only private sockets.
docker run --rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user 1000:1000 --tmpfs /tmp --mount "type=bind,source=$root,target=/work,readonly" \
  --mount "type=bind,source=$scratch/sockets,target=/fixtures,readonly" -w /work \
  -e ZG_NATIVE_COMPOSE_SMOKE=1 --entrypoint node "$image" scripts/smoke-native-socket-gateway.mjs
