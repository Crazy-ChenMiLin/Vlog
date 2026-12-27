import assert from 'node:assert/strict'
import test from 'node:test'
import { loadConfig } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'
import { AccountRegistry } from '../src/accounts.mjs'

test('same-origin exchange returns a relative JSON destination and an HttpOnly session', async t => {
  const gateway = new DshGateway(loadConfig({}, { port: 0, allowAccessTokenExchange: true }), {
    logger: () => {},
    registry: new AccountRegistry(),
    authClient: { async me(token) { assert.equal(token, 'fixture-token'); return { id: '41', role: 'USER' } } },
    instanceManager: { async stopAll() {}, ensure() { throw new Error('Exchange does not start DSH') } },
  })
  t.after(() => gateway.close())
  await gateway.start()
  const response = await fetch(`${gateway.address}/auth/exchange`, { method: 'POST', redirect: 'error', headers: {
    Origin: gateway.address, Accept: 'application/json', Authorization: 'Bearer fixture-token',
  } })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('location'), null)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.match(response.headers.getSetCookie()[0], /^zg_dsh_sid=.*; HttpOnly;/u)
  assert.deepEqual(await response.json(), { location: '/accounts/u41/' })
})
