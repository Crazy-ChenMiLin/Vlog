#!/usr/bin/env bash
# Exercises the deployment launcher with an unreachable synthetic model, never an existing tenant.
set -euo pipefail
image=${1:?Usage: smoke-deployable-tenant.sh <local pinned DSH image>}
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
name="zg-tenant-launch-$$-$RANDOM-$RANDOM"
common=(--pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 100 --memory 768m --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=192m)
volume="$name-state"
brand_args=()
if [[ ${ZG_DSH_SMOKE_BRANDING:-false} == true ]]; then
  brand_dir=$(cd -- "$root/../dsh-zhiguang-ui" && pwd -P)
  brand_volume="$name-brand"
  brand_args=(-e ZG_DSH_TENANT_BRANDING=true --mount "type=volume,source=$brand_volume,target=/opt/zg-tenant-brand,readonly")
fi
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  if [[ -n ${brand_volume:-} ]]; then docker volume rm "$brand_volume" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
if [[ -n ${brand_volume:-} ]]; then
  docker volume create "$brand_volume" >/dev/null
  docker run --rm "${common[@]}" --user 0:0 --mount "type=bind,source=$brand_dir,target=/fixture,readonly" \
    --mount "type=volume,source=$brand_volume,target=/brand" --entrypoint sh "$image" \
    -ec 'umask 022; cp -R /fixture/. /brand/'
fi
docker volume create "$volume" >/dev/null
docker run --rm "${common[@]}" --user 0:0 --cap-add CHOWN \
  --mount "type=volume,source=$volume,target=/state" --entrypoint sh "$image" \
  -c 'chmod 0700 /state && chown 1000:1000 /state'
start_tenant() {
docker run -d "${common[@]}" --name "$name" --user 1000:1000 \
  --mount "type=volume,source=$volume,target=/tenant/state" \
  --tmpfs /tenant/sockets:rw,noexec,nosuid,nodev,uid=1000,gid=1000,mode=0700,size=4m \
  --tmpfs /run/secrets:rw,noexec,nosuid,nodev,uid=1000,gid=1000,mode=0700,size=1m \
  --mount "type=bind,source=$root,target=/work,readonly" -w /work "${brand_args[@]}" \
  -e DSH_INSTALL_DIR=/app/node_modules/@deepseek-ai/dsh -e ZG_DSH_TENANT_KEY=u41 \
  -e ZG_DSH_SITE_ORIGIN=https://fixture.invalid -e ZG_DSH_MODEL_URL=https://model.fixture.invalid \
  -e ZG_DSH_MODEL_KEY_FILE=/run/secrets/model-key -e ZG_DSH_MODEL_ID=fixture-model/v1 --entrypoint sh "$image" \
  -c 'umask 077; printf fixture-key >/run/secrets/model-key && exec node src/tenant-main.mjs' >/dev/null
}
check_tenant() {
if ! docker exec -i "$name" node --input-type=module - "$1" <<'NODE'; then
import fs from 'node:fs/promises'
import http from 'node:http'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
const socketPath = '/tenant/sockets/web.sock'
let cookie
for (let i = 0; i < 120 && !cookie; i++) {
  try { cookie = (await fs.readFile('/tenant/sockets/owner.cookie', 'utf8')).trim() }
  catch (err) { if (err.code !== 'ENOENT') throw err; await delay(250) }
}
assert.ok(cookie, 'tenant failed to publish owner credential')
assert.ok((await fs.lstat('/tenant/sockets/view.sock')).isSocket())
const runtime = '/tenant/state/accounts/u41'
const dump = execFileSync(process.execPath, ['--expose-internals', process.env.DSH_INSTALL_DIR + '/lib/bin.js',
  '--profile', 'web', '--patch', runtime + '/dsh-overlay.yml', '--dump-config'], {
  cwd: runtime + '/process-cwd', env: { ...process.env, HOME: runtime + '/home', DSH_HOME: runtime + '/dsh-home' },
  encoding: 'utf8', timeout: 15000,
})
const defaultRow = dump.match(/^[ \t]*-[ \t]+id:[ \t]+agent-default-model[ \t]*\r?\n(?:(?!^[ \t]*-[ \t]+id:)[\s\S])*/mu)?.[0]
assert.ok(defaultRow, 'pinned DSH must compose the default model row')
// --dump-config reserializes the parsed tree. Compare scalar values exactly, not YAML quoting style.
const scalar = (field) => {
  const raw = defaultRow.match(new RegExp(`^[ \\t]+${field}:[ \\t]+([^\\r\\n]+)$`, 'mu'))?.[1]?.trim()
  if (raw?.startsWith('"') && raw.endsWith('"')) return JSON.parse(raw)
  if (raw?.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replaceAll("''", "'")
  return raw
}
assert.equal(scalar('provider'), 'deepseek-official')
assert.equal(scalar('model'), 'fixture-model/v1')
console.log('Pinned DSH composed the exact tenant provider and model values')
const page = await new Promise((resolve, reject) => {
  http.get({ socketPath, path: '/', headers: { Cookie: cookie }, signal: AbortSignal.timeout(5000) }, res => {
    res.setEncoding('utf8'); let body = ''
    res.on('data', part => { body += part }); res.on('end', () => resolve({ status: res.statusCode, body }))
    res.on('error', reject)
  }).on('error', reject)
})
assert.equal(page.status, 200)
assert.match(page.body, /<title>DeepSeek Harness<\/title>/u)
assert.equal(page.body.includes('@local/zhiguang-user-ui'), process.env.ZG_DSH_TENANT_BRANDING === 'true',
  'the pinned browser shell must advertise the brand module only when enabled')
const rpc = async (method, args) => {
  const body = JSON.stringify({ type: 'client-request', rpcId: 'tenant-restart-fixture', method, payload: { args } })
  const result = await new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: '/api/' + method, method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      assert.equal(res.statusCode, 200)
      res.setEncoding('utf8'); let data = ''
      res.on('data', chunk => { data += chunk }); res.on('end', () => resolve(JSON.parse(data).result))
      res.on('error', reject)
    })
    req.on('error', reject); req.end(body)
  })
  assert.equal(result.ok, true, JSON.stringify(result.error))
  return result.value
}
const catalog = await rpc('models/catalog', {})
assert.equal(catalog.default.provider, 'deepseek-official')
assert.equal(catalog.default.model, 'fixture-model/v1')
assert.ok(catalog.groups.find(group => group.id === catalog.default.provider)?.models.some(model => model.id === catalog.default.model),
  'the browser model catalog must include the configured default')
console.log('Native browser model catalog contains the configured tenant default')
const state = '/tenant/state'
const idFile = state + '/fixture-session-id'
if (process.argv[2] === 'seed') {
  const directory = state + '/accounts/u41/documents/deepseek-harness/default-workspace'
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  const { workspace } = await rpc('workspace/create', { request: { path: directory } })
  const { sessionId } = await rpc('session/create', { request: { workspaceId: workspace.workspaceId } })
  await rpc('session/prompt', { request: { requestId: 'restart-fixture', sessionId, mode: 'queue',
    content: [{ type: 'text', text: 'native persistence fixture message' }] } })
  await fs.writeFile(idFile, sessionId, { mode: 0o600, flag: 'wx' })
  let stored = false
  for (let i = 0; i < 40 && !stored; i++) {
    const page = await rpc('session/page', { request: { address: { kind: 'session', sessionId } } })
    stored = JSON.stringify(page).includes('native persistence fixture message')
    if (!stored) await delay(250)
  }
  assert.ok(stored, 'the original runtime must store the fixture message before restart')
} else {
  const sessionId = (await fs.readFile(idFile, 'utf8')).trim()
  const page = await rpc('session/page', { request: { address: { kind: 'session', sessionId } } })
  assert.match(JSON.stringify(page), /native persistence fixture message/u)
  console.log('Recreated native DSH tenant restored its session and message from its original volume')
}
NODE
  docker logs --tail 15 "$name" >&2 || true
  exit 1
fi
}
start_tenant
check_tenant seed
docker stop -t 10 "$name" >/dev/null
docker rm "$name" >/dev/null
start_tenant
check_tenant verify
