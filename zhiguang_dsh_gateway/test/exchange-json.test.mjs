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

test('site mount confines cookies, links and redirects to its dedicated prefix', async t => {
  const gateway = new DshGateway(loadConfig({}, { port: 0, mountPath: '/native-dsh', allowAccessTokenExchange: true }), {
    logger: () => {}, registry: new AccountRegistry(),
    authClient: { async me() { return { id: '41', role: 'USER' } } },
    instanceManager: { async stopAll() {} },
  })
  t.after(() => gateway.close())
  await gateway.start()
  const call = (route, init = {}) => fetch(gateway.address + route, { redirect: 'manual', ...init })
  assert.equal((await call('/auth/exchange', { method: 'POST' })).status, 404)
  assert.equal((await call('/native-dsh-other/login')).status, 404)
  assert.equal((await call('/native-dsh/accounts/u41/', { headers: { Accept: 'text/html' } })).headers.get('location'), '/native-dsh/login')
  assert.match(await (await call('/native-dsh/login')).text(), /action="\/native-dsh\/auth\/login"/u)
  const response = await call('/native-dsh/auth/exchange', { method: 'POST', headers: {
    Origin: gateway.address, Accept: 'application/json', Authorization: 'Bearer fixture-token',
  } })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { location: '/accounts/u41/' })
  const cookie = response.headers.getSetCookie()[0]
  assert.match(cookie, /; Path=\/native-dsh\/;/u)
  const next = await call('/native-dsh/accounts/u41', { headers: { Cookie: cookie.split(';')[0] } })
  assert.equal(next.status, 308)
  assert.equal(next.headers.get('location'), '/native-dsh/accounts/u41/')
  const endSite = origin => call('/native-dsh/auth/end-site-session', { method: 'POST', headers: {
    Origin: origin, Cookie: cookie.split(';')[0],
  } })
  assert.equal((await endSite('https://outside.example.test')).status, 403)
  assert.equal((await call('/native-dsh/accounts/u41', { headers: { Cookie: cookie.split(';')[0] } })).status, 308)
  const ended = await endSite(gateway.address)
  assert.equal(ended.status, 204)
  assert.match(ended.headers.getSetCookie()[0], /Path=\/native-dsh\/;[^,]*Max-Age=0/u)
  assert.equal((await call('/native-dsh/accounts/u41', { headers: { Cookie: cookie.split(';')[0] } })).status, 401)
})
