import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'
import { createZhiguangAuthSimulator, makeTestAccounts } from './fixtures/mock-zhiguang-auth.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FAKE_DSH = path.join(HERE, 'fixtures', 'fake-dsh.mjs')
const GUARD = path.join(HERE, '..', 'dsh', 'account-guard.mjs')

async function login(base, identifier, password) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ identifierType: 'EMAIL', identifier, password }),
    redirect: 'manual',
  })
  const cookies = response.headers.getSetCookie()
  return {
    status: response.status,
    location: response.headers.get('location'),
    cookie: cookies.map(value => value.split(';')[0]).join('; '),
    setCookie: cookies,
  }
}

async function get(base, pathname, { cookie, headers = {}, redirect = 'manual' } = {}) {
  return fetch(`${base}${pathname}`, {
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers },
    redirect,
  })
}

function openWebSocket(base, reqPath, { cookie, origin, keepOpen = false } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, base)
    const key = randomBytes(16).toString('base64')
    const request = http.request({
      host: url.hostname,
      port: url.port,
      path: `${url.pathname}${url.search}`,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': key,
        Origin: origin ?? base,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    })
    request.on('upgrade', (response, socket, head) => {
      const chunks = [head]
      socket.on('data', chunk => chunks.push(chunk))
      socket.on('error', () => {})
      if (keepOpen) {
        const closed = new Promise(resolveClose => socket.once('close', resolveClose))
        return resolve({ status: response.statusCode, socket, closed })
      }
      setTimeout(() => {
        socket.destroy()
        resolve({ status: response.statusCode, headers: response.headers, data: Buffer.concat(chunks).toString('utf8') })
      }, 250)
    })
    request.on('response', response => {
      response.resume()
      resolve({ status: response.statusCode, headers: response.headers, data: '' })
    })
    request.on('error', error => {
      if (error.code === 'ECONNRESET' || /socket hang up/iu.test(error.message)) resolve({ status: 0, error: error.code ?? error.message, data: '' })
      else reject(error)
    })
    request.end()
  })
}

test('gateway enforces server-side account isolation, admin view and live roles', async t => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'zg-gateway-'))
  const accounts = makeTestAccounts()
  const extra = { identifierType: 'EMAIL', identifier: 'extra@example.test', password: 'fixture-only', user: { id: 1004, role: 'USER', nickname: 'Extra' } }
  accounts.push(extra)
  const sim = createZhiguangAuthSimulator({ accounts })
  await sim.start()
  const config = loadConfig({}, {
    host: '127.0.0.1',
    port: 0,
    publicOrigin: '',
    authBaseUrl: sim.url,
    runtimeRoot: tmp,
    dshNode: process.execPath,
    dshCli: FAKE_DSH,
    expectedDshVersion: '0.3.0-rc.5',
    guardPluginPath: GUARD,
    sessionTtlMs: 60_000,
    adminRecheckMs: 0,
    accountStartupTimeoutMs: 10_000,
    authTimeoutMs: 3000,
    modelMode: 'mock',
    allowFixtureAdminOwnerView: true,
  })
  const gateway = new DshGateway(config, { logger: () => {} })
  await gateway.start()
  t.after(async () => {
    await gateway.close()
    await sim.close()
    await fsp.rm(tmp, { recursive: true, force: true })
  })
  const base = gateway.address
  const [alice, bob, admin] = accounts

  const health = await get(base, '/healthz')
  assert.equal(health.status, 200)
  const healthBody = await health.json()
  assert.equal(healthBody.dshVersion, '0.3.0-rc.5')
  assert.equal(healthBody.dshVersionVerified, true)

  const aLogin = await login(base, alice.identifier, alice.password)
  const bLogin = await login(base, bob.identifier, bob.password)
  const adminLogin = await login(base, admin.identifier, admin.password)
  assert.equal(aLogin.status, 303)
  assert.equal(aLogin.location, '/accounts/u1001/')
  assert.equal(bLogin.location, '/accounts/u1002/')
  assert.equal(adminLogin.location, '/admin')
  assert.match(aLogin.cookie, /^zg_dsh_sid=/u)
  assert.match(adminLogin.setCookie[0], /HttpOnly/u)
  assert.match(adminLogin.setCookie[0], /SameSite=Lax/u)
  assert.equal((await get(base, '/admin', { cookie: adminLogin.cookie })).status, 200)
  for (const key of ['u1001', 'u1002', 'u9001']) assert.equal(gateway.instanceManager.get(key), undefined)
  assert.equal((await get(base, '/accounts/u1002/', { cookie: aLogin.cookie })).status, 403)
  assert.equal(gateway.instanceManager.get('u1002'), undefined)

  const badLogin = await login(base, alice.identifier, 'wrong-password')
  assert.equal(badLogin.status, 401)
  assert.equal(badLogin.setCookie.length, 0)

  const aIndex = await get(base, '/accounts/u1001/', { cookie: aLogin.cookie })
  assert.equal(aIndex.status, 200)
  const aHtml = await aIndex.text()
  assert.match(aHtml, /DeepSeek Harness/u)
  assert.match(aHtml, /u1001\/dsh-home/u)
  assert.equal(aIndex.headers.getSetCookie().length, 0)

  const aEchoRes = await get(base, '/accounts/u1001/echo', { cookie: aLogin.cookie, headers: { Authorization: 'Bearer test-only' } })
  assert.equal(aEchoRes.status, 200)
  assert.equal(aEchoRes.headers.getSetCookie().length, 0, 'upstream DSH cookies must not reach the browser')
  assert.equal(aEchoRes.headers.get('cache-control'), 'private, no-store')
  assert.equal(aEchoRes.headers.get('cdn-cache-control'), null)
  const aEcho = await aEchoRes.json()
  assert.equal(aEcho.authorizationHeaderPresent, false)
  const bEcho = await (await get(base, '/accounts/u1002/echo', { cookie: bLogin.cookie })).json()
  assert.match(aEcho.dshHome, /accounts\/u1001\/dsh-home$/u)
  assert.match(bEcho.dshHome, /accounts\/u1002\/dsh-home$/u)
  assert.notEqual(aEcho.dshHome, bEcho.dshHome)
  assert.match(aEcho.workspace, /accounts\/u1001\/documents\/deepseek-harness\/default-workspace$/u)
  assert.match(bEcho.workspace, /accounts\/u1002\/documents\/deepseek-harness\/default-workspace$/u)
  assert.notEqual(aEcho.workspace, bEcho.workspace)
  assert.notEqual(aEcho.keyFingerprint, bEcho.keyFingerprint)
  assert.equal(aEcho.cookieSeen, true)
  assert.equal(aEcho.host, `127.0.0.1:${gateway.instanceManager.get('u1001').port}`)
  assert.equal(aEcho.origin, `http://${aEcho.host}`)

  // Cross-account boundaries.
  assert.equal((await get(base, '/accounts/u1002/echo', { cookie: aLogin.cookie })).status, 403)
  assert.equal((await get(base, '/accounts/u1001/echo', { cookie: bLogin.cookie })).status, 403)
  assert.equal((await get(base, '/accounts/u1002/', { cookie: aLogin.cookie })).status, 403)
  assert.equal((await get(base, '/admin', { cookie: aLogin.cookie })).status, 403)
  assert.equal((await get(base, '/admin/view/u1002/', { cookie: aLogin.cookie })).status, 403)
  assert.equal((await get(base, '/api/remote.mux', { cookie: aLogin.cookie })).status, 404)
  assert.equal((await get(base, '/accounts/u1001', { cookie: aLogin.cookie })).status, 308)
  assert.equal((await get(base, '/accounts/u1001', { cookie: aLogin.cookie })).headers.get('location'), '/accounts/u1001/')

  // Unauthenticated and forged client-side identity inputs.
  assert.equal((await get(base, '/accounts/u1001/echo')).status, 401)
  const noAuthIndex = await get(base, '/accounts/u1001/', { headers: { Accept: 'text/html' } })
  assert.equal(noAuthIndex.status, 303)
  assert.equal(noAuthIndex.headers.get('location'), '/login')
  assert.equal((await get(base, '/accounts/u1001/echo', { cookie: 'zg_dsh_sid=forged' })).status, 401)
  const forged = await get(base, '/accounts/u1001/echo?accountId=u1002', {
    cookie: aLogin.cookie,
    headers: {
      'X-User-Id': '1002',
      'X-Account-Id': 'u1002',
      'X-Forwarded-User': 'admin',
      'X-Forwarded-Host': 'evil.example',
    },
  })
  assert.equal(forged.status, 200)
  assert.equal((await forged.json()).dshHome, aEcho.dshHome)
  const crossOrigin = await fetch(`${base}/accounts/u1001/echo`, {
    method: 'POST',
    headers: { Cookie: aLogin.cookie, Origin: 'https://evil.example' },
  })
  assert.equal(crossOrigin.status, 403)

  // Admin is authorized by its server-side role and can view every account.
  const adminPage = await get(base, '/admin', { cookie: adminLogin.cookie })
  assert.equal(adminPage.status, 200)
  const adminHtml = await adminPage.text()
  assert.match(adminHtml, /验收用户A/u)
  assert.match(adminHtml, /验收用户B/u)
  assert.match(adminHtml, /验收管理员/u)
  const adminViewA = await get(base, '/admin/view/u1001/echo', { cookie: adminLogin.cookie })
  assert.equal(adminViewA.status, 200)
  assert.match((await adminViewA.json()).dshHome, /accounts\/u1001\/dsh-home$/u)
  const adminViewB = await get(base, '/admin/view/u1002/echo', { cookie: adminLogin.cookie })
  assert.equal(adminViewB.status, 200)
  assert.match((await adminViewB.json()).dshHome, /accounts\/u1002\/dsh-home$/u)
  assert.equal((await get(base, '/admin/view/u1001', { cookie: adminLogin.cookie })).status, 308)
  assert.equal((await get(base, '/accounts/u1001/echo', { cookie: adminLogin.cookie })).status, 403)
  assert.equal((await get(base, '/accounts/u9001/echo', { cookie: adminLogin.cookie })).status, 200)
  assert.equal((await get(base, '/admin/view/u1001/echo', { cookie: aLogin.cookie })).status, 403)

  // WebSocket upgrade uses the injected DSH cookie and same server-side authorization.
  const wsA = await openWebSocket(base, '/accounts/u1001/api/remote.mux', { cookie: aLogin.cookie })
  assert.equal(wsA.status, 101)
  assert.match(wsA.data, /accounts\/u1001\/dsh-home/u)
  const wsCross = await openWebSocket(base, '/accounts/u1002/api/remote.mux', { cookie: aLogin.cookie })
  assert.notEqual(wsCross.status, 101)
  const wsAdmin = await openWebSocket(base, '/admin/view/u1002/api/remote.mux', { cookie: adminLogin.cookie })
  assert.equal(wsAdmin.status, 101)
  assert.match(wsAdmin.data, /accounts\/u1002\/dsh-home/u)

  // A demotion also closes an already-open privileged socket without another browser request.
  const demotedSocket = await openWebSocket(base, '/admin/view/u1002/api/remote.mux', { cookie: adminLogin.cookie, keepOpen: true })
  assert.equal(demotedSocket.status, 101)
  t.after(() => demotedSocket.socket.destroy())
  sim.setRole(admin.user.id, 'USER')
  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('Demoted admin retained an idle privileged socket')), 3500)
    demotedSocket.closed.then(() => { clearTimeout(deadline); resolve() })
  })
  assert.equal((await get(base, '/admin', { cookie: adminLogin.cookie })).status, 303)
  sim.setRole(admin.user.id, 'ADMIN')
  const reloginAdmin = await login(base, admin.identifier, admin.password)
  assert.equal(reloginAdmin.location, '/admin')
  assert.equal((await get(base, '/admin', { cookie: reloginAdmin.cookie })).status, 200)

  // Concurrent admin calls share the role recheck and rotating token refresh.
  const actualMe = gateway.auth.me.bind(gateway.auth)
  const actualRefresh = gateway.auth.refresh.bind(gateway.auth)
  const { AuthUpstreamError } = await import('../src/auth-client.mjs')
  let firstCheck = true
  let checks = 0
  let refreshes = 0
  let finishRefresh
  const pauseRefresh = new Promise(resolve => { finishRefresh = resolve })
  gateway.auth.me = async token => {
    checks++
    if (firstCheck) {
      firstCheck = false
      throw new AuthUpstreamError('expired fixture token', { status: 401 })
    }
    return actualMe(token)
  }
  gateway.auth.refresh = async token => {
    refreshes++
    await pauseRefresh
    return actualRefresh(token)
  }
  try {
    const pending = ['/admin', '/admin/view/u1002/echo'].map(route => get(base, route, { cookie: reloginAdmin.cookie }))
    setTimeout(finishRefresh, 75)
    assert.deepEqual((await Promise.all(pending)).map(response => response.status), [200, 200])
    assert.equal(refreshes, 1)
    assert.equal(checks, 2)
  } finally {
    gateway.auth.me = actualMe
    gateway.auth.refresh = actualRefresh
  }

  // An upstream identity mismatch must invalidate, not rebind, the current session.
  const originalMe = gateway.auth.me.bind(gateway.auth)
  gateway.auth.me = async token => ({ ...await originalMe(token), id: '1001', role: 'ADMIN' })
  try {
    assert.equal((await get(base, '/admin', { cookie: reloginAdmin.cookie })).status, 303)
    assert.equal((await get(base, '/accounts/u1001/echo', { cookie: reloginAdmin.cookie })).status, 401)
    assert.equal(gateway.registry.get('u1001').role, 'USER')
  } finally {
    gateway.auth.me = originalMe
  }

  // Logout is CSRF-protected and invalidates the gateway session.
  const adminFresh = await login(base, admin.identifier, admin.password)
  const live = await openWebSocket(base, '/admin/view/u1002/api/remote.mux', { cookie: adminFresh.cookie, keepOpen: true })
  assert.equal(live.status, 101)
  t.after(() => live.socket.destroy())
  const page = await (await get(base, '/admin', { cookie: adminFresh.cookie })).text()
  const csrf = page.match(/name="csrf" value="([^"]+)"/u)?.[1]
  assert.ok(csrf)
  const noCsrf = await fetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: adminFresh.cookie },
    body: new URLSearchParams({ csrf: 'wrong' }),
    redirect: 'manual',
  })
  assert.equal(noCsrf.status, 403)
  const logout = await fetch(`${base}/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: adminFresh.cookie },
    body: new URLSearchParams({ csrf }),
    redirect: 'manual',
  })
  assert.equal(logout.status, 303)
  assert.match(logout.headers.getSetCookie()[0], /Max-Age=0/u)
  assert.equal((await get(base, '/admin', { cookie: adminFresh.cookie })).status, 303)
  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('Gateway left an upgraded socket open after logout')), 1000)
    live.closed.then(() => { clearTimeout(deadline); resolve() })
  })

  // A fourth identity cannot start another process; existing workspaces still work.
  const extraLogin = await login(base, extra.identifier, extra.password)
  assert.equal(extraLogin.location, '/accounts/u1004/')
  const full = await get(base, '/accounts/u1004/', { cookie: extraLogin.cookie })
  assert.equal(full.status, 503)
  assert.deepEqual(await full.json(), { error: 'instance_capacity' })
  assert.equal(gateway.instanceManager.get('u1004'), undefined)
  assert.equal((await get(base, '/accounts/u1001/echo', { cookie: aLogin.cookie })).status, 200)

  // The normal entrypoint never grants cross-account access with an owner credential.
  gateway.config.allowFixtureAdminOwnerView = loadConfig({}).allowFixtureAdminOwnerView
  const lockedAdmin = await login(base, admin.identifier, admin.password)
  assert.equal((await get(base, '/admin', { cookie: lockedAdmin.cookie })).status, 200)
  assert.equal((await get(base, '/admin/view/u1001/', { cookie: lockedAdmin.cookie })).status, 403)
  assert.notEqual((await openWebSocket(base, '/admin/view/u1001/api/remote.mux', { cookie: lockedAdmin.cookie })).status, 101)
  assert.equal((await get(base, '/accounts/u1001/echo', { cookie: aLogin.cookie })).status, 200)

  // A supplied issuer grants only the target viewer credential, never an owner cookie.
  const granted = []
  let released = 0
  gateway.adminViewIssuer = { issue: async input => {
    granted.push(input)
    return { token: 'a'.repeat(43), revoke: async () => { released++ } }
  } }
  assert.equal((await get(base, '/accounts/u1001/fixture-viewer-lease', { cookie: aLogin.cookie, headers: { 'X-Zhiguang-Admin-View': 'a'.repeat(43) } })).status, 401)
  assert.equal((await get(base, '/admin/view/u1001/fixture-viewer-lease', { cookie: aLogin.cookie })).status, 403)
  const view = await get(base, '/admin/view/u1001/fixture-viewer-lease', { cookie: lockedAdmin.cookie })
  assert.equal(view.status, 200)
  await view.text()
  assert.deepEqual(granted, [{ accountKey: 'u1001', adminUserId: '9001' }])
  assert.equal(released, 1)
  gateway.adminViewIssuer.issue = async () => { throw new Error('fixture issuer unavailable') }
  assert.equal((await get(base, '/admin/view/u1001/echo', { cookie: lockedAdmin.cookie })).status, 503)

  // Same-origin SSO derives identity from /me, not from browser input.
  const upstreamLogin = await fetch(`${sim.url}/api/v1/auth/login`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifierType: 'EMAIL', identifier: alice.identifier, password: alice.password }) })
  const bearer = (await upstreamLogin.json()).token.accessToken
  const exchange = origin => fetch(`${base}/auth/exchange`, { method: 'POST', redirect: 'manual', headers: { Origin: origin, Authorization: `Bearer ${bearer}` } })
  assert.equal((await exchange(base)).status, 404)
  gateway.config.allowAccessTokenExchange = true
  assert.equal((await exchange('https://elsewhere.example.test')).status, 403)
  const sso = await exchange(base)
  assert.equal(sso.status, 303)
  assert.equal(sso.headers.get('location'), '/accounts/u1001/')
  const exchangedCookie = sso.headers.getSetCookie()[0].split(';')[0]
  assert.equal((await get(base, '/accounts/u1001/echo', { cookie: exchangedCookie })).status, 200)
  assert.equal((await get(base, '/accounts/u1002/echo', { cookie: exchangedCookie })).status, 403)
  assert.equal((await get(base, '/admin', { cookie: exchangedCookie })).status, 403)

  // Distinct per-account DSH homes, workspaces, keys, and model registrations.
  const instanceA = gateway.instanceManager.get('u1001')
  const instanceB = gateway.instanceManager.get('u1002')
  assert.notEqual(instanceA.apiKey, instanceB.apiKey)
  assert.notEqual(instanceA.port, instanceB.port)
  assert.equal(instanceA.key, 'u1001')
  assert.equal(instanceB.key, 'u1002')
  assert.equal(gateway.model.statsFor('u1001').authFailures, 0)
})
