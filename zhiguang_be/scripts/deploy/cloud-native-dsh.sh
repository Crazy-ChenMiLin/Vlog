#!/usr/bin/env bash
# Publish only the independent native DSH gateway. Existing tenant and proxy state is not edited.
set -euo pipefail
: "${CLOUD_HOST:?}" "${CLOUD_USER:?}" "${CLOUD_SSH_KEY:?}" "${CLOUD_SITE_DOMAIN:?}" "${GITHUB_SHA:?}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ && "$CLOUD_SITE_DOMAIN" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]]
[[ "${CLOUD_PORT:-20131}" =~ ^[0-9]{1,5}$ ]]
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]]
key=$(mktemp)
trap 'rm -f -- "$key"' EXIT
chmod 600 "$key"
printf '%s\n' "$CLOUD_SSH_KEY" | tr -d '\r' > "$key"
ssh-keygen -y -f "$key" >/dev/null
remote=$(cat <<'REMOTE'
set -euo pipefail
sha=$1
site=$2
root=/opt/zhiguang-native-dsh
name=zg-native-site-gateway-gateway-1
project=zg-native-site-gateway
[[ -d "$root" && ! -L "$root" ]]
exec 9>"$root/gateway-release.lock"
flock -n 9
old_code=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/opt/zg-native-dsh"}}{{.Source}}{{end}}{{end}}' "$name")
[[ "$old_code" == "$root/code" || "$old_code" =~ ^/opt/zhiguang-native-dsh/releases/[0-9a-f]{40}\.[A-Za-z0-9]+$ ]]
read -r uid gid < <(docker inspect --format '{{.Config.User}}' "$name" | tr ':' ' ')
[[ "$uid" =~ ^[1-9][0-9]*$ && "$gid" =~ ^[0-9]+$ ]]
image=$(docker inspect --format '{{.Config.Image}}' "$name")
[[ -f "$old_code/deploy/compose.gateway.yaml" && -f "$root/manifest.json" ]]
install -d -m0755 "$root/releases"
release=$(mktemp -d "$root/releases/$sha.XXXXXXXX")
chmod 0755 "$release"
tar -xf - -C "$release"
old_sha=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$name" | awk -F= '$1=="ZG_NATIVE_RELEASE_SHA" {print $2}')
old_empty=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$name" | awk -F= '$1=="ZG_NATIVE_ALLOW_EMPTY" {print $2}')
[[ -z "$old_sha" || "$old_sha" =~ ^[0-9a-f]{40}$ ]]
[[ "$old_empty" == true || "$old_empty" == false ]]
export ZG_DSH_IMAGE="$image" ZG_DSH_UID="$uid" ZG_DSH_GID="$gid" ZG_DSH_GATEWAY_STATE_DIR="$root/state"
old_origin=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$name" | awk -F= '$1=="ZG_NATIVE_SITE_ORIGIN" {print $2}')
old_auth=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$name" | awk -F= '$1=="ZHIGUANG_AUTH_BASE_URL" {sub(/^[^=]*=/, ""); print}')
[[ "$old_origin" == "https://$site" && -n "$old_auth" ]]
export ZG_DSH_MANIFEST_FILE="$root/manifest.json" ZG_DSH_SOCKET_ROOT="$root/sockets" ZG_NATIVE_SITE_ORIGIN="$old_origin"
export ZHIGUANG_AUTH_BASE_URL="$old_auth" ZG_NATIVE_ALLOW_EMPTY="$old_empty"
apply() {
  export ZG_DSH_CODE_DIR="$1" ZG_NATIVE_RELEASE_SHA="$2"
  docker compose -p "$project" -f "$1/deploy/compose.gateway.yaml" config -q &&
    docker compose -p "$project" -f "$1/deploy/compose.gateway.yaml" up --no-build --wait --wait-timeout 45 -d
}
verify() {
  for endpoint in http://127.0.0.1:18091/native-dsh/healthz "https://$site/native-dsh/healthz"; do
    curl -fsS --max-time 10 -H 'Cache-Control: no-cache' "$endpoint?release=$sha" |
      node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const j=JSON.parse(s);if(j.ok!==true||j.service!=="zhiguang-dsh-gateway"||j.releaseRevision!==process.argv[1])process.exitCode=1})' "$sha" || return 1
  done
}
if ! apply "$release" "$sha" || ! verify; then
  echo 'Native DSH release failed; restoring the previous gateway' >&2
  apply "$old_code" "$old_sha" || echo 'ERROR: previous gateway could not be restored' >&2
  exit 1
fi
printf 'Native DSH gateway release %s verified on loopback and production HTTPS\n' "$sha"
REMOTE
)
printf -v command 'bash -c %q -- %q %q' "$remote" "$GITHUB_SHA" "$CLOUD_SITE_DOMAIN"
git archive "$GITHUB_SHA:zhiguang_dsh_gateway" src dsh deploy/compose.gateway.yaml |
  ssh -i "$key" -p "${CLOUD_PORT:-20131}" -o BatchMode=yes -o ConnectTimeout=20 \
    -o StrictHostKeyChecking=accept-new "$CLOUD_USER@$CLOUD_HOST" "$command"
