// Disposable smoke probe for the installed native DSH, with mock auth and model only.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'zg-native-http-'))
const child = spawn(process.execPath, [path.join(here, 'start-acceptance.mjs')], {
  env: { ...process.env, ACCEPTANCE_ROOT: root, GATEWAY_HOST: '127.0.0.1', GATEWAY_PUBLIC_ORIGIN: '' },
  stdio: ['ignore', 'ignore', 'inherit'],
})
const stopped = once(child, 'close')
try {
  let setup
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error('Acceptance gateway exited during startup')
    try { setup = JSON.parse(await fs.readFile(path.join(root, 'acceptance.json'), 'utf8')); break } catch (error) {
      if (!['ENOENT', undefined].includes(error?.code)) throw error
    }
    await delay(200)
  }
  assert.equal(setup?.isolatedAcceptanceOnly, true)
  const { localUrl, accounts, dshVersion } = setup
  const request = (route, options) => fetch(new URL(route, localUrl), { redirect: 'manual', signal: AbortSignal.timeout(65_000), ...options })
  const get = (route, cookie) => request(route, { headers: cookie ? { Cookie: cookie } : {} })
  const health = await get('/healthz')
  assert.equal(health.status, 200)
  assert.equal((await health.json()).dshVersion, dshVersion)
  const login = async ({ identifier, password, identifierType }) => {
    const response = await request('/auth/login', { method: 'POST', body: new URLSearchParams({ identifierType, identifier, password }) })
    assert.equal(response.status, 303)
    const one = response.headers.getSetCookie()[0]?.split(';')[0]
    assert.match(one, /^zg_dsh_sid=/u)
    return one
  }
  const [alice, bob, admin] = accounts
  const [a, b, m] = await Promise.all(accounts.map(login))
  for (const [account, cookie] of [[alice, a], [bob, b]]) {
    const response = await get(`/accounts/${account.key}/`, cookie)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    assert.equal(response.headers.getSetCookie().length, 0)
    assert.match(await response.text(), /<title>DeepSeek Harness<\/title>/u)
  }
  assert.equal((await get(`/accounts/${bob.key}/`, a)).status, 403)
  assert.equal((await get(`/accounts/${alice.key}/`, b)).status, 403)
  assert.equal((await get(`/admin/view/${bob.key}/`, a)).status, 403)
  assert.equal((await get(`/accounts/${bob.key}/`, m)).status, 403)
  for (const account of [alice, bob]) {
    const response = await get(`/admin/view/${account.key}/`, m)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<title>DeepSeek Harness<\/title>/u)
  }
  console.log(`Native DSH ${dshVersion}: A/B owner shell, cross-account 403, admin shell for both; mock auth/model only`)
} finally {
  const kill = setTimeout(() => child.kill('SIGKILL'), 5000).unref()
  child.kill('SIGTERM')
  try { await stopped } finally { clearTimeout(kill); await fs.rm(root, { recursive: true, force: true }) }
}
