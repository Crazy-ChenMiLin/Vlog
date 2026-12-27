// Disposable test driver for two actual DSH containers. Test-only identities.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { DshGateway } from '../src/gateway.mjs'
import { loadConfig } from '../src/config.mjs'

const keys = ['u41', 'u42']
const hits = []
for (const key of keys) {
  const marker = `/fixtures/${key}/ready`
  let ready = false
  for (let i = 0; i < 100 && !ready; i++) {
    try { ready = (await fs.readFile(marker, 'utf8')).trim() === key } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (!ready) await delay(250)
  }
  assert.equal(ready, true, `fixture container ${key} not ready`)
}
const gateway = new DshGateway(loadConfig({}, { port: 0, runtimeRoot: '/tmp/zg-gateway' }), {
  logger: () => {},
  authClient: { login: async ({ identifier, password }) => {
    if (!/^4[12]@fixture\.test$/u.test(identifier) || password !== 'fixture-only') throw new Error('Invalid fixture identity')
    return { user: { id: identifier.slice(0, 2), role: 'USER' }, tokens: {} }
  } },
  instanceManager: {
    ensure: async account => {
      assert.ok(keys.includes(account.key))
      hits.push(account.key)
      return { key: account.key, socketPath: `/fixtures/${account.key}/dsh.sock`, cookie: 'fixture_gateway=1' }
    },
    stopAll: async () => {},
  },
})
try {
  await gateway.start()
  const request = (route, options) => fetch(gateway.address + route, { signal: AbortSignal.timeout(10_000), redirect: 'manual', ...options })
  const login = async (id) => {
    const res = await request('/auth/login', { method: 'POST', body: new URLSearchParams({ identifierType: 'EMAIL', identifier: `${id}@fixture.test`, password: 'fixture-only' }) })
    assert.equal(res.status, 303)
    return res.headers.getSetCookie()[0].split(';')[0]
  }
  const get = (key, cookie) => request(`/accounts/${key}/`, { headers: { Cookie: cookie } })
  const [a, b] = await Promise.all([login(41), login(42)])
  for (const [key, cookie] of [['u41', a], ['u42', b]]) {
    const res = await get(key, cookie)
    assert.equal(res.status, 200)
    assert.equal(res.headers.getSetCookie().length, 0)
    assert.match(await res.text(), /<title>DeepSeek Harness<\/title>/u)
  }
  assert.equal((await get('u42', a)).status, 403)
  assert.equal((await get('u41', b)).status, 403)
  assert.deepEqual(hits, keys)
  console.log('Two native DSH Web containers reached over separate private sockets; cross-account requests never routed')
} finally { await gateway.close() }
