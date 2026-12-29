import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import { once } from 'node:events'
import { connectPrivateProvisioner } from '../src/private-provisioner-client.mjs'

const root = process.env.ZG_TEST_PRIVATE_ROOT
test('private provisioner reloads only on ready and rejects an unsafe endpoint', { skip: process.platform !== 'linux' || !root }, async t => {
  const dir = await fs.mkdtemp(`${root}/zg-provisioner-`)
  const sock = `${dir}/provision.sock`
  let status = 202
  const received = []
  const server = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push({ route: req.url, method: req.method, body: JSON.parse(body) })
    res.writeHead(status).end()
  })
  server.listen(sock); await once(server, 'listening'); await fs.chmod(sock, 0o660)
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await fs.rm(dir, { recursive: true, force: true })
  })
  let reloads = 0
  const call = await connectPrivateProvisioner(sock, async () => { reloads += 1 })
  const signal = AbortSignal.timeout(2000)
  assert.equal(await call('u41', signal), 'pending')
  assert.equal(reloads, 0)
  status = 429; assert.equal(await call('u41', signal), 'capacity'); assert.equal(reloads, 0)
  status = 200; assert.equal(await call('u41', signal), 'ready'); assert.equal(reloads, 1)
  assert.deepEqual(received, Array(3).fill({ route: '/v1/tenant/ensure', method: 'POST', body: { accountKey: 'u41' } }))
  await fs.chmod(sock, 0o666)
  await assert.rejects(call('u41', signal), /Unsafe private provisioner socket/u)
  assert.equal(received.length, 3)
})

test('an optional initially absent socket never bypasses directory and socket permission checks', { skip: process.platform !== 'linux' || !root }, async t => {
  const dir = await fs.mkdtemp(`${root}/zg-provisioner-`)
  const sock = `${dir}/ready.sock`
  const reload = () => assert.fail('invalid endpoints cannot reload the manifest')
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  await assert.rejects(connectPrivateProvisioner(sock, reload), /missing/u)
  const call = await connectPrivateProvisioner(sock, reload, { tolerateMissingSocket: true })
  await assert.rejects(call('u41'), /not listening/u)
  await fs.writeFile(sock, '', { mode: 0o600 })
  await assert.rejects(call('u41'), /Unsafe private provisioner socket/u)
  await fs.chmod(dir, 0o777)
  await assert.rejects(connectPrivateProvisioner(`${dir}/none.sock`, reload, { tolerateMissingSocket: true }), /Unsafe private provisioner directory/u)
})
