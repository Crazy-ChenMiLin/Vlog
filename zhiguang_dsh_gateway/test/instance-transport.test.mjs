import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import test from 'node:test'
import { loadConfig } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'
import { instanceTransport } from '../src/instance-transport.mjs'

test('instance transport accepts trusted private socket paths or explicit loopback ports only', () => {
  assert.deepEqual(instanceTransport({ socketPath: '/tmp/dsh/a.sock' }).target, { socketPath: '/tmp/dsh/a.sock' })
  assert.deepEqual(instanceTransport({ port: 1234 }).target, { host: '127.0.0.1', port: 1234 })
  for (const socketPath of ['a.sock', '/tmp/a/../b.sock', '/tmp/\0bad', null]) {
    assert.throws(() => instanceTransport({ socketPath, port: 1234 }), /Invalid private DSH socket path/u)
  }
})

test('a gateway can route each authorized account to a different Unix socket', { skip: process.platform === 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zg-socket-'))
  const instances = new Map()
  const servers = []
  const authenticated = new Map()
  const hits = []
  const upgrades = []
  const gateway = new DshGateway(loadConfig({}, { port: 0, runtimeRoot: dir }), {
    logger: () => {},
    authClient: { login: async ({ identifier }) => ({ user: authenticated.get(identifier), tokens: {} }) },
    instanceManager: { ensure: async account => instances.get(account.key), stopAll: async () => {} },
  })
  t.after(async () => {
    await gateway.close()
    await Promise.all(servers.map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections() })))
    await fs.rm(dir, { recursive: true, force: true })
  })
  for (const id of [41, 42]) {
    const cookie = `fixture_owner=${id}`
    const socketPath = path.join(dir, `${id}.sock`)
    const backend = http.createServer((request, response) => {
      hits.push(id)
      if (request.headers.cookie !== cookie || request.headers.host !== 'localhost') {
        response.writeHead(401).end()
        return
      }
      response.end(`account ${id}`)
    })
    backend.on('upgrade', (request, socket) => {
      upgrades.push(id)
      if (request.headers.cookie !== cookie || request.headers.host !== 'localhost') return socket.destroy()
      const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      socket.end(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    })
    servers.push(backend)
    backend.listen(socketPath)
    await once(backend, 'listening')
    authenticated.set(`${id}@example.test`, { id: String(id), role: 'USER' })
    instances.set(`u${id}`, { key: `u${id}`, cookie, socketPath })
  }
  await gateway.start()
  const login = async id => {
    const response = await fetch(gateway.address + '/auth/login', { method: 'POST', redirect: 'manual',
      body: new URLSearchParams({ identifierType: 'EMAIL', identifier: `${id}@example.test`, password: 'fixture' }) })
    assert.equal(response.status, 303)
    return response.headers.getSetCookie()[0].split(';')[0]
  }
  const get = (id, cookie) => fetch(`${gateway.address}/accounts/u${id}/`, { headers: { Cookie: cookie } })
  const [a, b] = await Promise.all([login(41), login(42)])
  assert.equal(await (await get(41, a)).text(), 'account 41')
  assert.equal(await (await get(42, b)).text(), 'account 42')
  assert.equal((await get(42, a)).status, 403)
  assert.equal((await get(41, b)).status, 403)
  assert.deepEqual(hits, [41, 42])
  const upgrade = (id, cookie) => new Promise((resolve, reject) => {
    const request = http.request(`${gateway.address}/accounts/u${id}/api/remote.mux`, { headers: {
      Cookie: cookie, Origin: gateway.address, Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
    } })
    request.once('upgrade', (response, socket) => { socket.destroy(); resolve(response.statusCode) })
    request.once('response', response => { response.resume(); resolve(response.statusCode) })
    request.once('error', error => error.code === 'ECONNRESET' ? resolve(0) : reject(error))
    request.setTimeout(3000, () => request.destroy(new Error('Unix upstream upgrade timed out')))
    request.end()
  })
  assert.equal(await upgrade(41, a), 101)
  assert.equal(await upgrade(42, b), 101)
  assert.notEqual(await upgrade(42, a), 101)
  assert.notEqual(await upgrade(41, b), 101)
  assert.deepEqual(upgrades, [41, 42])
})
