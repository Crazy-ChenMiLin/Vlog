import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { openTenantRelay } from '../src/tenant-relay.mjs'
import { loadProvisionedInstances } from '../src/provisioned-instances.mjs'

test('private relay delegates owner cookie rotation to DSH and drops all viewer cookies', { skip: process.platform !== 'linux' }, async t => {
  const upstream = http.createServer((req, res) => res.end(JSON.stringify({ cookie: req.headers.cookie, ownerHeader: req.headers['x-zhiguang-tenant-owner'] })))
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const dir = await fs.mkdtemp('/tmp/zg-relay-')
  const socketPath = `${dir}/web.sock`
  const closeRelay = await openTenantRelay({ port: upstream.address().port, cookie: 'native=initial' }, socketPath)
  t.after(async () => {
    await closeRelay()
    await new Promise(resolve => upstream.close(resolve))
    await fs.rm(dir, { recursive: true, force: true })
  })
  const request = headers => new Promise((resolve, reject) => {
    http.get({ socketPath, path: '/', headers, signal: AbortSignal.timeout(2000) }, res => {
      let body = ''; res.setEncoding('utf8'); res.on('data', chunk => { body += chunk }); res.on('end', () => resolve(JSON.parse(body))); res.on('error', reject)
    }).on('error', reject)
  })
  assert.deepEqual(await request({ Cookie: 'native=rotated' }), { cookie: 'native=rotated' })
  assert.deepEqual(await request({ Cookie: 'native=rotated', 'X-Zhiguang-Admin-View': '' }), {})
  assert.deepEqual(await request({ 'X-Zhiguang-Tenant-Owner': 'native=rotated' }), {})
})

test('site startup rejects unsafe default owner cookie metadata before serving', { skip: process.platform !== 'linux' || !process.env.ZG_TEST_PRIVATE_ROOT }, async t => {
  const root = await fs.mkdtemp(`${process.env.ZG_TEST_PRIVATE_ROOT}/zg-owner-`)
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  // Run inside a disposable private Linux fixture filesystem.
  const dock = await fs.realpath(root)
  const dir = `${dock}/u41`; await fs.mkdir(dir, { mode: 0o700 })
  const file = `${dock}/manifest`; const ownerCookieFile = `${dir}/owner.cookie`
  const socketPath = `${dir}/web.sock`; const controlSocket = `${dir}/view.sock`
  const servers = []
  t.after(async () => { for (const server of servers) await new Promise(resolve => server.close(resolve)) })
  for (const socket of [socketPath, controlSocket]) {
    const server = http.createServer(); servers.push(server); server.listen(socket); await once(server, 'listening'); await fs.chmod(socket, 0o600)
  }
  await fs.writeFile(file, JSON.stringify([{ key: 'u41', socketPath, controlSocket, ownerCookieFile }]), { mode: 0o600 })
  await fs.writeFile(ownerCookieFile, 'fixture=private', { mode: 0o644 })
  await assert.rejects(loadProvisionedInstances(file, { socketRoot: dock }), /bounded, owner-only/u)
  await fs.chmod(ownerCookieFile, 0o600)
  const instances = await loadProvisionedInstances(file, { socketRoot: dock })
  assert.deepEqual(instances.keys(), ['u41'])
})
