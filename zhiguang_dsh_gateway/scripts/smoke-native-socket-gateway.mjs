// Disposable test driver for two actual DSH containers. Test-only identities.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { proxyRequest } from '../test/fixtures/loopback-proxy-request.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const keys = ['u41', 'u42']
const compose = process.env.ZG_NATIVE_COMPOSE_SMOKE === '1'
const baseUrl = 'http://127.0.0.1:18091'
for (const key of keys) {
  const marker = `/fixtures/${key}/${compose ? 'owner.cookie' : 'ready'}`
  let ready = false
  for (let i = 0; i < 100 && !ready; i++) {
    try { if (compose) { await fs.access(marker); ready = true } else ready = (await fs.readFile(marker, 'utf8')).trim() === key } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (!ready) await delay(250)
  }
  assert.equal(ready, true, `fixture container ${key} not ready`)
}
const origin = 'https://zhiguang.fixture.test'
const prefix = '/native-dsh'
const root = await fs.mkdtemp('/tmp/zg-gateway-')
const manifest = `${root}/accounts.json`
await fs.writeFile(manifest, JSON.stringify(keys.map(key => ({
  key, ownerCookieFile: `/fixtures/${key}/owner.cookie`,
  socketPath: `/fixtures/${key}/${compose ? 'web.sock' : 'dsh.sock'}`, controlSocket: `/fixtures/${key}/${compose ? 'view.sock' : 'control.sock'}`,
}))), { mode: 0o600 })
const auth = http.createServer((req, res) => {
  const id = req.headers.authorization?.match(/^Bearer fixture-(4[12]|90)$/u)?.[1]
  if (req.method !== 'GET' || req.url !== '/api/v1/auth/me' || !id) return res.writeHead(401).end()
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id, role: id === '90' ? 'ADMIN' : 'USER' }))
})
auth.listen(0, '127.0.0.1')
await once(auth, 'listening')
const gateway = spawn(process.execPath, [fileURLToPath(new URL('../src/site-main.mjs', import.meta.url))], {
  env: { PATH: process.env.PATH, ZG_NATIVE_SITE_ORIGIN: origin, ZG_NATIVE_TENANT_MANIFEST: manifest, ZG_NATIVE_SOCKET_ROOT: '/fixtures',
    ZHIGUANG_DSH_RUNTIME_ROOT: root, ZHIGUANG_AUTH_BASE_URL: `http://127.0.0.1:${auth.address().port}` },
  stdio: ['ignore', 'inherit', 'inherit'],
})
const exited = once(gateway, 'exit')
gateway.once('error', error => { console.error(error.message) })
try {
  for (let attempt = 0; ; attempt++) {
    const health = await fetch(`${baseUrl}${prefix}/healthz`, { signal: AbortSignal.timeout(500) }).catch(() => undefined)
    if (health?.ok && (await health.json()).modelMode === 'external-runtime') break
    if (attempt >= 40 || gateway.exitCode !== null) throw new Error('Production site launcher did not become ready')
    await delay(250)
  }
  const request = (route, options) => proxyRequest(baseUrl + prefix + route, origin, { signal: AbortSignal.timeout(10_000), ...options })
  const login = async id => {
    const res = await request('/auth/exchange', { method: 'POST', headers: { Origin: origin, Accept: 'application/json', Authorization: `Bearer fixture-${id}` } })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { location: id === 90 ? '/admin' : `/accounts/u${id}/` })
    assert.match(res.headers.getSetCookie()[0], /; Secure$/u)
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
  const upgrade = (key, cookie) => new Promise((resolve, reject) => {
    const challenge = randomBytes(16).toString('base64')
    const req = http.get(`${baseUrl}${prefix}/accounts/${key}/api/remote.mux`, { headers: {
      Cookie: cookie, Host: new URL(origin).host, 'X-Forwarded-Proto': 'https', Origin: origin, Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': challenge,
    } })
    req.setTimeout(7000, () => req.destroy(new Error('native WebSocket handshake timed out')))
    req.on('upgrade', (res, socket) => {
      socket.destroy()
      const expected = createHash('sha1').update(`${challenge}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      if (res.headers['sec-websocket-accept'] !== expected || res.headers['set-cookie']) return reject(new Error('Invalid native WebSocket handshake'))
      resolve(res.statusCode)
    })
    req.on('response', res => { res.resume(); resolve(res.statusCode) })
    req.on('error', err => err.code === 'ECONNRESET' ? resolve(0) : reject(err))
  })
  assert.equal(await upgrade('u41', a), 101)
  assert.equal(await upgrade('u42', b), 101)
  assert.notEqual(await upgrade('u42', a), 101)
  assert.notEqual(await upgrade('u41', b), 101)
  const admin = await login(90)
  const rpc = async (mount, cookie, method, input) => {
    const response = await request(`${mount}/api/${method}`, { method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'viewer-smoke', method, payload: { args: input } }),
    })
    assert.match(response.headers.get('content-type') ?? '', /application\/json/u)
    const envelope = await response.json()
    assert.equal(envelope.rpcId, 'viewer-smoke')
    return envelope.result
  }
  const sessions = new Map()
  for (const [key, cookie] of [['u41', a], ['u42', b]]) {
    const mount = `/accounts/${key}`
    const init = compose ? await rpc(mount, cookie, 'workspace/initializeDefault', {})
      : await rpc(mount, cookie, 'workspace/create', { request: {
        path: `/tmp/zg-tenant/accounts/${key}/documents/deepseek-harness/default-workspace`,
      } })
    assert.equal(init.ok, true, JSON.stringify(init.error))
    const ws = init.value?.workspace
    assert.equal(typeof ws?.workspaceId, 'string')
    const create = await rpc(mount, cookie, 'session/create', { request: { workspaceId: ws.workspaceId } })
    assert.equal(create.ok, true, JSON.stringify(create.error))
    assert.equal(typeof create.value.sessionId, 'string')
    const sessionId = create.value.sessionId
    const marker = `native-tenant-fixture-${key}`
    const prompt = await rpc(mount, cookie, 'session/prompt', { request: {
      requestId: `smoke-${key}`, sessionId, mode: 'queue', content: [{ type: 'text', text: marker }],
    } })
    assert.equal(prompt.ok, true, JSON.stringify(prompt.error))
    sessions.set(key, { sessionId, marker })
  }
  assert.notEqual(sessions.get(keys[0]).sessionId, sessions.get(keys[1]).sessionId)
  for (const key of keys) {
    // Present a real owner credential through an untrusted public header: viewer must remain non-owner.
    const forged = (await fs.readFile(`/fixtures/${key}/owner.cookie`, 'utf8')).trim()
    const viewer = await request(`/admin/view/${key}/`, { headers: {
      Cookie: `${admin}; ${forged}`, 'X-Zhiguang-Tenant-Owner': forged,
    } })
    assert.equal(viewer.status, 200)
    assert.equal(viewer.headers.getSetCookie().length, 0)
    const html = await viewer.text()
    assert.match(html, /<title>DeepSeek Harness<\/title>/u)
    const access = html.match(/globalThis\["__DSH_REMOTE_ACCESS__"\]\s*=\s*(\{[^<]+\})\s*<\/script>/u)?.[1]
    assert.ok(access, 'native viewer page must carry the DSH access snapshot')
    const baseline = JSON.parse(access)
    assert.equal(baseline.type, 'baseline')
    assert.equal(baseline.owner, false)
    const actions = baseline.grants.flatMap(grant => grant.actions)
    assert.ok(actions.includes('workspace/follow'))
    assert.ok(actions.includes('session/list'))
    for (const write of ['session/create', 'session/prompt', 'workspace/create', 'workspace/delete']) {
      assert.ok(!actions.includes(write), `unexpected viewer action: ${write}`)
    }
    const mount = `/admin/view/${key}`
    const { sessionId, marker } = sessions.get(key)
    const list = await rpc(mount, admin, 'session/list', { _request: {} })
    assert.equal(list.ok, true, JSON.stringify(list.error))
    const expectedReply = compose ? marker : `账号 ${key} 的隔离模型已收到：${marker}`
    let page
    for (let attempt = 0; attempt < 60; attempt++) {
      page = await rpc(mount, admin, 'session/page', { request: { address: { kind: 'session', sessionId } } })
      assert.equal(page.ok, true, JSON.stringify(page.error))
      if (JSON.stringify(page.value).includes(expectedReply)) break
      await delay(250)
    }
    assert.ok(JSON.stringify(page.value).includes(expectedReply), 'viewer can replay the persisted session history')
    const other = sessions.get(keys.find(account => account !== key))
    const denied = await rpc(mount, admin, 'session/page', { request: { address: { kind: 'session', sessionId: other.sessionId } } })
    assert.equal(denied.error?.code, 'remote-access/denied')
    const blockedPrompt = await rpc(mount, admin, 'session/prompt', { request: {
      requestId: `blocked-${key}`, sessionId, mode: 'queue', content: [{ type: 'text', text: 'fixture-read-only-check' }],
    } })
    assert.equal(blockedPrompt.error?.code, 'remote-access/denied')
    const create = await rpc(mount, admin, 'session/create', { request: {} })
    assert.equal(create.ok, false)
    assert.equal(create.error.code, 'remote-access/denied')
  }
  assert.equal((await request('/admin/view/u42/', { headers: { Cookie: a } })).status, 403)
  console.log('Native DSH containers: HTTP, owner WebSocket handshake, separate non-owner admin page with private leases; cross-account requests denied')
} finally {
  if (gateway.exitCode === null && gateway.signalCode === null) gateway.kill('SIGTERM')
  await Promise.race([exited, delay(5000, undefined, { ref: false })])
  if (gateway.exitCode === null && gateway.signalCode === null) gateway.kill('SIGKILL')
  auth.closeAllConnections()
  await new Promise(resolve => auth.close(resolve))
}
