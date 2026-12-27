import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'
import { AccountRegistry } from '../src/accounts.mjs'
import { proxyRequest } from './fixtures/loopback-proxy-request.mjs'

const publicOrigin = 'https://site.example.test:8443'
const settings = { port: 0, provisionedSite: true, publicOrigin, mountPath: '/native-dsh', allowAccessTokenExchange: true, modelMode: 'external-runtime' }

test('site gateway refuses to start without isolation or with preview configuration', () => {
  assert.throws(() => new DshGateway(loadConfig({}, settings)), /must inject isolated instances/u)
  assert.throws(() => loadConfig({}, { ...settings, allowFixtureAdminOwnerView: true }), /isolated tenant routing/u)
  assert.throws(() => loadConfig({}, { ...settings, publicOrigin: 'http://site.example.test' }), /exact HTTPS/u)
  assert.throws(() => loadConfig({}, { ...settings, modelMode: 'mock' }), /startup mode/u)
})

test('site gateway exchanges only issued tenant admissions and does not host a password form', async t => {
  const instanceManager = { has: key => key === 'u41' || key === 'u43', keys: () => ['u41', 'u43'],
    statusFor: () => ({ status: 'idle' }), get: () => undefined, async stopAll() {} }
  const registry = new AccountRegistry()
  const gateway = new DshGateway(loadConfig({}, settings), {
    registry, logger() {}, instanceManager, adminViewIssuer: { issue() { throw Error('fixture must not open a lease') } },
    model: { registerAccount() { throw Error('fixture must not start a model') }, statsFor: () => ({ modelCalls: '—' }) },
    authClient: { async me(id) { return { id, role: id === '99' ? 'ADMIN' : 'USER' } } },
  })
  t.after(() => gateway.close())
  await gateway.start()
  const call = (route, init) => proxyRequest(gateway.address + '/native-dsh' + route, publicOrigin, init)
  const exchange = (token, origin = publicOrigin) => call('/auth/exchange', { method: 'POST', headers: {
    Origin: origin, Accept: 'application/json', Authorization: `Bearer ${token}`,
  } })
  assert.equal((await call('/login', { headers: { 'X-Forwarded-Proto': 'http' } })).status, 403)
  assert.equal((await call('/login', { headers: { Host: 'other.example.test' } })).status, 403)
  assert.equal((await call('/login')).headers.get('location'), '/my-agent')
  assert.equal((await call('/auth/login', { method: 'POST' })).status, 404)
  assert.equal((await exchange('41', gateway.address)).status, 403)
  const unknown = await exchange('42')
  assert.equal(unknown.status, 403)
  assert.equal(unknown.headers.get('set-cookie'), null)
  assert.deepEqual(registry.list(), [], 'Unadmitted accounts do not enter the persistent inventory')
  assert.equal((await exchange('not-an-id')).status, 502)
  assert.deepEqual(registry.list(), [])
  const owner = await exchange('41')
  assert.equal(owner.status, 200)
  const ownerCookie = owner.headers.getSetCookie()[0]
  assert.match(ownerCookie, /; Secure$/u)
  assert.equal((await call('/accounts/u43/', { headers: { Cookie: ownerCookie.split(';')[0] } })).status, 403)
  const admin = await exchange('99')
  const inventory = await call('/admin', { headers: { Cookie: admin.headers.getSetCookie()[0].split(';')[0] } })
  assert.equal(inventory.status, 200)
  const html = await inventory.text()
  assert.match(html, /\/native-dsh\/admin\/view\/u43\//u)
  assert.doesNotMatch(html, /\/native-dsh\/admin\/view\/u42\//u)
})
