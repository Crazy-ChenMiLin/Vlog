import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyManagedEngine } from '../src/managed-engine-preflight.mjs'

const image = `sha256:${'a'.repeat(64)}`
const supported = 'linux 2 true true true true ["name=seccomp,profile=builtin","name=rootless","name=cgroupns"]'

test('preflight makes only read-only queries against the explicit engine and pinned image', async () => {
  const calls = []
  await verifyManagedEngine({ image, run: async args => { calls.push(args); return args[0] === 'info' ? supported : image } })
  assert.deepEqual(calls.map(args => args.slice(0, 2)), [['info', '--format'], ['image', 'inspect']])
  assert.equal(calls[1].at(-1), image)
})

test('missing controller support, non-rootless reports and image mismatches fail closed', async () => {
  for (const report of [supported.replace('linux 2', 'linux 1'), supported.replace('true', 'false'), supported.replace('name=rootless', 'name=not-rootless'), '']) {
    await assert.rejects(verifyManagedEngine({ image, run: async args => {
      assert.equal(args[0], 'info')
      return report
    } }), /Engine must be rootless/u)
  }
  await assert.rejects(verifyManagedEngine({ image, run: async args => args[0] === 'info' ? supported : 'wrong-image' }), /Pinned runtime image/u)
})
