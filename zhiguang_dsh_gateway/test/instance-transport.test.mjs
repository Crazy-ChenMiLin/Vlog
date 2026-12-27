import assert from 'node:assert/strict'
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
})
