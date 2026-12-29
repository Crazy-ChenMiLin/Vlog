import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createRuntimeManifestPublisher } from '../src/runtime-manifest-publisher.mjs'
import { loadProvisionedInstances } from '../src/provisioned-instances.mjs'

async function fixture(t, maxTenants = 4) {
  // The production manifest validator rejects /tmp as a world-writable ancestor.
  const tempRoot = fileURLToPath(new URL('../../trash/', import.meta.url))
  await fs.mkdir(tempRoot, { recursive: true })
  const base = await fs.mkdtemp(path.resolve(tempRoot, 'p-'))
  const socketRoot = path.join(base, 's')
  await fs.mkdir(socketRoot, { mode: 0o700 })
  const file = path.join(base, 'tenants.json')
  const servers = []
  t.after(async () => {
    await Promise.all(servers.map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections() })))
    await fs.rm(base, { recursive: true, force: true })
  })
  async function listen(socket, onRequest) {
    const server = http.createServer(onRequest)
    servers.push(server)
    server.listen(socket)
    await once(server, 'listening')
    await fs.chmod(socket, 0o600)
  }
  async function runtime(key, options = {}) {
    const dir = path.join(socketRoot, key)
    const row = { key, socketPath: path.join(dir, 'web.sock'), controlSocket: path.join(dir, 'view.sock'), ownerCookieFile: path.join(dir, 'owner.cookie') }
    await fs.mkdir(dir, { mode: 0o700 })
    const cookie = `native=${key}-synthetic`
    await fs.writeFile(row.ownerCookieFile, `${cookie}\n`, { mode: 0o600 })
    const calls = []
    let active = false
    const lease = 'L'.repeat(43)
    await listen(row.controlSocket, async (req, res) => {
      if (req.method !== 'POST') return res.writeHead(404).end()
      if (req.url === '/issue') {
        calls.push('issue')
        active = true
        return res.writeHead(201).end(JSON.stringify({ token: lease }))
      }
      let body = ''
      for await (const chunk of req) body += chunk.toString()
      if (req.url === '/revoke' && active && body === lease) {
        calls.push('revoke')
        active = false
        return res.writeHead(options.refuseRevoke ? 500 : 204).end()
      }
      res.writeHead(404).end()
    })
    await listen(row.socketPath, async (req, res) => {
      const owner = req.headers.cookie === cookie && !req.headers['x-zhiguang-admin-view']
      const viewer = active && req.headers['x-zhiguang-admin-view'] === lease && !req.headers.cookie
      if (req.url === '/' && req.method === 'GET' && viewer) {
        calls.push('viewer-page')
        const snapshot = { type: 'baseline', owner: false, grants: [{ actions: ['session/list', ...(options.writeGrant ? ['session/create'] : [])] }] }
        return res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<script>globalThis["__DSH_REMOTE_ACCESS__"] = ${JSON.stringify(snapshot)}</script>`)
      }
      if (req.url === '/api/session/list' && req.method === 'POST' && (owner || viewer)) {
        let body = ''
        for await (const chunk of req) body += chunk.toString()
        const msg = JSON.parse(body)
        calls.push(owner ? 'owner-list' : 'viewer-list')
        if (viewer) await options.beforeViewerList?.()
        if (res.destroyed) return
        if (msg.method !== 'session/list' || !msg.payload?.args?._request) return res.writeHead(400).end()
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ rpcId: msg.rpcId,
          result: { ok: !(viewer && options.refuseViewerList), value: [] },
        }))
      }
      calls.push('unexpected')
      res.writeHead(401).end()
    })
    return { row, calls }
  }
  const initialize = rows => fs.writeFile(file, JSON.stringify(rows), { mode: 0o600 })
  const read = async () => JSON.parse(await fs.readFile(file, 'utf8'))
  return { file, socketRoot, runtime, initialize, read, publisher: createRuntimeManifestPublisher({ file, socketRoot, maxTenants }) }
}

test('publishes only after read-only checks, atomically appending without restarting pilot sockets', { skip: process.platform !== 'linux' }, async t => {
  const f = await fixture(t)
  const pilot = await f.runtime('u1')
  const first = await f.runtime('u41')
  const second = await f.runtime('u42')
  await f.initialize([pilot.row])
  const original = await fs.open(f.file, 'r')
  try {
    assert.deepEqual(await Promise.all([f.publisher.publish('u41'), f.publisher.publish('u42'), f.publisher.publish('u41')]),
      ['published', 'published', 'registered'])
    assert.deepEqual(JSON.parse(await original.readFile('utf8')), [pilot.row], 'a held-open old inode never sees a partial new inventory')
  } finally { await original.close() }
  assert.deepEqual(await f.read(), [pilot.row, first.row, second.row])
  assert.equal((await fs.stat(f.file)).mode & 0o777, 0o600)
  const instances = await loadProvisionedInstances(f.file, { socketRoot: f.socketRoot })
  assert.deepEqual(instances.keys(), ['u1', 'u41', 'u42'])
  assert.equal(await f.publisher.isRegistered('u42'), true)
  assert.deepEqual(pilot.calls, [])
  for (const runtime of [first, second]) assert.deepEqual(runtime.calls, ['owner-list', 'issue', 'viewer-page', 'viewer-list', 'revoke'])
})

test('fails closed for viewer write grants, unreadable listings, or failed revocation', { skip: process.platform !== 'linux' }, async t => {
  const f = await fixture(t)
  await f.initialize([])
  for (const [key, options, expected] of [
    ['u41', { writeGrant: true }, ['owner-list', 'issue', 'viewer-page', 'revoke']],
    ['u42', { refuseViewerList: true }, ['owner-list', 'issue', 'viewer-page', 'viewer-list', 'revoke']],
    ['u43', { refuseRevoke: true }, ['owner-list', 'issue', 'viewer-page', 'viewer-list', 'revoke']],
  ]) {
    const runtime = await f.runtime(key, options)
    await assert.rejects(f.publisher.publish(key), /readiness/u)
    assert.deepEqual(runtime.calls, expected)
    assert.deepEqual(await f.read(), [])
  }
})

test('capacity and invalid manifest inputs do not trigger the tenant probe', { skip: process.platform !== 'linux' }, async t => {
  const f = await fixture(t, 1)
  const pilot = await f.runtime('u1')
  const candidate = await f.runtime('u41')
  await f.initialize([pilot.row])
  await assert.rejects(f.publisher.publish('u41'), /capacity/u)
  assert.deepEqual(await f.read(), [pilot.row])
  await fs.chmod(f.file, 0o644)
  await assert.rejects(f.publisher.publish('u41'), /owner-only/u)
  assert.deepEqual(candidate.calls, [])
})

test('cancellation during the viewer read revokes the lease and never publishes', { skip: process.platform !== 'linux' }, async t => {
  const f = await fixture(t)
  await f.initialize([])
  const controller = new AbortController()
  const runtime = await f.runtime('u41', { beforeViewerList: () => controller.abort() })
  await assert.rejects(f.publisher.publish('u41', controller.signal), /readiness/u)
  assert.deepEqual(runtime.calls, ['owner-list', 'issue', 'viewer-page', 'viewer-list', 'revoke'])
  assert.deepEqual(await f.read(), [])
})

test('a host-side probe publishes only paths in the gateway mount namespace', { skip: process.platform !== 'linux' }, async t => {
  const f = await fixture(t)
  const mounted = '/run/zg'
  const publisher = createRuntimeManifestPublisher({ file: f.file, socketRoot: f.socketRoot, gatewaySocketRoot: mounted, maxTenants: 4 })
  const first = await f.runtime('u41')
  const next = await f.runtime('u42')
  const visible = ({ key }) => ({ key, socketPath: `/run/zg/${key}/web.sock`, controlSocket: `/run/zg/${key}/view.sock`, ownerCookieFile: `/run/zg/${key}/owner.cookie` })
  await f.initialize([visible(first.row)])
  assert.equal(await publisher.isRegistered('u41'), true)
  assert.equal(await publisher.publish('u42'), 'published')
  assert.deepEqual(await f.read(), [visible(first.row), visible(next.row)])
  assert.deepEqual(first.calls, [])
  assert.deepEqual(next.calls, ['owner-list', 'issue', 'viewer-page', 'viewer-list', 'revoke'])
  await f.initialize([{ ...visible(first.row), ownerCookieFile: '/external/u41/owner.cookie' }])
  await assert.rejects(publisher.isRegistered('u41'), /outside the shared tenant socket tree/u)
})
