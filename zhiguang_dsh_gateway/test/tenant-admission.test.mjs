import assert from 'node:assert/strict'
import test from 'node:test'
import { createTenantAdmission } from '../src/tenant-admission.mjs'

test('same verified account converges on one job and another account cannot consume its slot', async () => {
  let settle
  const calls = []
  const admission = createTenantAdmission({ maxInFlight: 1, provision(key) {
    calls.push(key)
    return new Promise(resolve => { settle = resolve })
  } })
  const original = admission.admit('u1')
  assert.equal(admission.admit('u1'), original)
  assert.equal(await admission.admit('u2'), 'busy')
  assert.deepEqual(calls, ['u1'])
  settle('ready')
  assert.equal(await original, 'ready')
  assert.throws(() => admission.admit('../../owner'), /Invalid tenant account key/u)
})

test('a timed-out worker does not release its slot or become ready by accident', async () => {
  let settle
  let signal
  const admission = createTenantAdmission({ maxInFlight: 1, timeoutMs: 10, provision(_key, s) {
    signal = s
    return new Promise(resolve => { settle = resolve })
  } })
  assert.equal(await admission.admit('u1'), 'pending')
  assert.equal(signal.aborted, true)
  assert.equal(await admission.admit('u2'), 'busy')
  settle('ready')
})

test('a transport error releases its slot for a later request', async () => {
  const admission = createTenantAdmission({ maxInFlight: 1, async provision(key) {
    if (key === 'u1') throw new Error('fixture failure')
    return 'capacity'
  } })
  await assert.rejects(admission.admit('u1'), /fixture failure/u)
  assert.equal(await admission.admit('u2'), 'capacity')
})
