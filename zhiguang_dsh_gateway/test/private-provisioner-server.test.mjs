import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import test from 'node:test'
import { openProvisionerQueue } from '../src/private-provisioner-server.mjs'
import { connectPrivateProvisioner } from '../src/private-provisioner-client.mjs'

const root = process.env.ZG_TEST_PRIVATE_ROOT
test('private admission persists across restart, deduplicates and respects the queue capacity', { skip: process.platform !== 'linux' || !root }, async t => {
  const dir = await fs.mkdtemp(`${root}/queue-`)
  const sock = `${dir}/ensure.sock`
  const spool = `${dir}/spool`
  await fs.mkdir(spool, { mode: 0o700 })
  const ready = new Set()
  let stop
  t.after(async () => { await stop?.(); await fs.rm(dir, { recursive: true, force: true }) })
  const start = async () => { stop = await openProvisionerQueue({ socketPath: sock, spool, isReady: key => ready.has(key), maxPending: 1 }) }
  await start()
  let reloads = 0
  const provision = async key => (await connectPrivateProvisioner(sock, async () => { reloads++ }))(key, AbortSignal.timeout(2000))
  assert.deepEqual(await Promise.all([provision('u41'), provision('u41')]), ['pending', 'pending'])
  assert.equal(await provision('u42'), 'capacity')
  assert.deepEqual(await fs.readdir(spool), ['u41.pending'])
  const bad = await new Promise((resolve, reject) => {
    const body = '{"accountKey":"u41","token":"fake"}'
    const req = http.request({ socketPath: sock, path: '/v1/tenant/ensure', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
      res.resume(); resolve(res.statusCode)
    }); req.on('error', reject); req.end(body)
  })
  assert.equal(bad, 400)
  await stop(); stop = undefined
  await start()
  assert.equal(await provision('u41'), 'pending')
  assert.equal(await provision('u42'), 'capacity')
  ready.add('u41'); await fs.rmdir(`${spool}/u41.pending`)
  assert.equal(await provision('u41'), 'ready')
  assert.equal(reloads, 1)
  assert.equal(await provision('u42'), 'pending')
})
