import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { AccountRegistry } from '../src/accounts.mjs'
import { AuthUpstreamError } from '../src/auth-client.mjs'
import { loadConfig } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'

test('an expired site access token closes an idle DSH connection without browser navigation', async t => {
  const native = http.createServer()
  const upgraded = new Set()
  native.on('upgrade', (req, socket) => {
    upgraded.add(socket)
    socket.once('close', () => upgraded.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
  })
  native.listen(0, '127.0.0.1')
  await once(native, 'listening')
  let active = true
  let refreshes = 0
  const gateway = new DshGateway(loadConfig({}, { port: 0, mountPath: '/native-dsh', adminRecheckMs: 0, allowAccessTokenExchange: true }), {
    logger: () => {}, registry: new AccountRegistry(),
    authClient: { async me() {
      if (!active) throw new AuthUpstreamError('expired fixture access token', { status: 401 })
      return { id: '41', role: 'USER' }
    }, async refresh() { refreshes++; throw new Error('site refresh token must never be retained') } },
    instanceManager: { async stopAll() {}, async ensure(account) {
      assert.equal(account.key, 'u41')
      return { key: 'u41', port: native.address().port, cookie: 'native-owner=fixture' }
    } },
  })
  t.after(async () => {
    await gateway.close()
    for (const socket of upgraded) socket.destroy()
    await new Promise(resolve => { native.close(resolve); native.closeAllConnections() })
  })
  await gateway.start()
  const exchange = await fetch(`${gateway.address}/native-dsh/auth/exchange`, { method: 'POST', headers: {
    Origin: gateway.address, Accept: 'application/json', Authorization: 'Bearer fixture-access',
  } })
  assert.equal(exchange.status, 200)
  const cookie = exchange.headers.getSetCookie()[0].split(';')[0]
  const target = `${gateway.address}/native-dsh/accounts/u41/api/remote.mux`
  const socket = await new Promise((resolve, reject) => {
    const req = http.get(target, { headers: { Origin: gateway.address, Cookie: cookie, Connection: 'Upgrade', Upgrade: 'websocket' } })
    req.once('error', reject)
    req.once('response', response => { response.resume(); reject(new Error(`Expected upgrade, got ${response.statusCode}`)) })
    req.once('upgrade', (_response, client) => resolve(client))
    req.setTimeout(3000, () => req.destroy(new Error('Upgrade timed out')))
  })
  t.after(() => socket.destroy())
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(4000) })
  active = false
  await closed
  assert.equal((await fetch(target, { headers: { Cookie: cookie } })).status, 401)
  assert.equal(refreshes, 0)
})
