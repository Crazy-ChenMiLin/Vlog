import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createProvisionerWorker } from '../src/provisioner-worker.mjs'

async function fixture(t) {
  const spool = await fs.mkdtemp(path.join(os.tmpdir(), 'zg-worker-'))
  t.after(() => fs.rm(spool, { recursive: true, force: true }))
  await fs.mkdir(path.join(spool, 'u41.pending'), { mode: 0o700 })
  return spool
}

test('readiness, not the create callback alone, completes durable work', { skip: process.platform !== 'linux' }, async t => {
  const spool = await fixture(t)
  let time = 0, ready = false, attempts = 0
  await fs.writeFile(path.join(spool, 'u42.pending'), 'not a marker')
  const worker = createProvisionerWorker({ spool, now: () => time, retryAfterMs: 20,
    isReady: async () => ready,
    ensureRuntime: async key => { assert.equal(key, 'u41'); attempts++ },
  })
  const first = worker.runOnce()
  assert.equal(worker.runOnce(), first)
  assert.equal(await first, 'retry')
  assert.ok((await fs.stat(path.join(spool, 'u41.pending'))).isDirectory())
  assert.equal(await worker.runOnce(), 'idle')
  assert.equal(attempts, 1)
  time = 21; ready = true
  assert.equal(await worker.runOnce(), 'completed')
  assert.equal(attempts, 1, 'registered runtime is reused')
  assert.deepEqual(await fs.readdir(spool), ['u42.pending'])
})

test('worker preserves the pending marker across interruption and reconciles on restart', { skip: process.platform !== 'linux' }, async t => {
  const spool = await fixture(t)
  const controller = new AbortController()
  let ready = false
  const worker = createProvisionerWorker({ spool, isReady: async () => ready, async ensureRuntime() {
    ready = true
    controller.abort()
  } })
  await assert.rejects(worker.runOnce(controller.signal), { name: 'AbortError' })
  assert.deepEqual(await fs.readdir(spool), ['u41.pending'])
  const resumed = createProvisionerWorker({ spool, isReady: async () => ready, ensureRuntime: () => assert.fail('do not create twice') })
  assert.equal(await resumed.runOnce(), 'completed')
  assert.deepEqual(await fs.readdir(spool), [])
})
