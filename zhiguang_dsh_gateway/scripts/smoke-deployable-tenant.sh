#!/usr/bin/env bash
# Exercises the deployment launcher with an unreachable synthetic model, never an existing tenant.
set -euo pipefail
image=${1:?Usage: smoke-deployable-tenant.sh <local pinned DSH image>}
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
name="zg-tenant-launch-$$-$RANDOM-$RANDOM"
common=(--pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 100 --memory 768m --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=192m)
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d "${common[@]}" --name "$name" --user 1000:1000 \
  --tmpfs /tenant:rw,noexec,nosuid,nodev,uid=1000,gid=1000,mode=0700,size=128m \
  --tmpfs /run/secrets:rw,noexec,nosuid,nodev,uid=1000,gid=1000,mode=0700,size=1m \
  --mount "type=bind,source=$root,target=/work,readonly" -w /work \
  -e DSH_INSTALL_DIR=/app/node_modules/@deepseek-ai/dsh -e ZG_DSH_TENANT_KEY=u41 \
  -e ZG_DSH_SITE_ORIGIN=https://fixture.invalid -e ZG_DSH_MODEL_URL=https://model.fixture.invalid \
  -e ZG_DSH_MODEL_KEY_FILE=/run/secrets/model-key --entrypoint sh "$image" \
  -c 'umask 077; mkdir /tenant/state /tenant/sockets && printf fixture-key >/run/secrets/model-key && exec node src/tenant-main.mjs' >/dev/null
if ! docker exec -i "$name" node --input-type=module - <<'NODE'; then
import fs from 'node:fs/promises'
import http from 'node:http'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const socketPath = '/tenant/sockets/web.sock'
let cookie
for (let i = 0; i < 120 && !cookie; i++) {
  try { cookie = (await fs.readFile('/tenant/sockets/owner.cookie', 'utf8')).trim() }
  catch (err) { if (err.code !== 'ENOENT') throw err; await delay(250) }
}
assert.ok(cookie, 'tenant failed to publish owner credential')
assert.ok((await fs.lstat('/tenant/sockets/view.sock')).isSocket())
const page = await new Promise((resolve, reject) => {
  http.get({ socketPath, path: '/', headers: { Cookie: cookie }, signal: AbortSignal.timeout(5000) }, res => {
    res.setEncoding('utf8'); let body = ''
    res.on('data', part => { body += part }); res.on('end', () => resolve({ status: res.statusCode, body }))
    res.on('error', reject)
  }).on('error', reject)
})
assert.equal(page.status, 200)
assert.match(page.body, /<title>DeepSeek Harness<\/title>/u)
console.log('Production tenant launcher served the pinned native UI on its private socket; no external model calls')
NODE
  docker logs --tail 15 "$name" >&2 || true
  exit 1
fi
