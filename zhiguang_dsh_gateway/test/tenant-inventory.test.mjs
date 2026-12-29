import assert from 'node:assert/strict'
import test from 'node:test'
import { createTenantInventory } from '../src/tenant-inventory.mjs'

function snapshot(bindings) {
  const entries = new Map(bindings)
  return { keys: () => [...entries.keys()], has: k => entries.has(k),
    viewerEndpoints: [...entries], bindingFor: k => entries.get(k),
    sameBinding(k, next) { return next.bindingFor(k) === entries.get(k) },
    async ensure({ key }) { return entries.get(key) },
  }
}
const first = [['u1', 'one']]

test('reload publishes owner routing and viewer endpoints together without changing established bindings', async () => {
  let source = snapshot(first)
  const inventory = await createTenantInventory({ load: async () => source,
    createViewerIssuer: endpoints => ({ issue: ({ accountKey }) => new Map(endpoints).get(accountKey) }),
  })
  assert.equal(inventory.instances.has('u2'), false)
  source = snapshot([...first, ['u2', 'two']])
  const pending = inventory.reload()
  assert.equal(inventory.reload(), pending)
  assert.equal(inventory.instances.has('u2'), false)
  assert.equal(await pending, 2)
  assert.equal(await inventory.instances.ensure({ key: 'u2' }), 'two')
  assert.equal(await inventory.viewer.issue({ accountKey: 'u2' }), 'two')
  source = snapshot([['u1', 'replaced']])
  await assert.rejects(inventory.reload(), /Live tenant bindings/u)
  assert.equal(await inventory.instances.ensure({ key: 'u1' }), 'one')
  assert.equal(await inventory.viewer.issue({ accountKey: 'u2' }), 'two')
})

test('invalid inventory preserves previously validated routes', async () => {
  let reject = false
  const inventory = await createTenantInventory({ load: async () => {
    if (reject) throw new Error('invalid manifest')
    return snapshot(first)
  }, createViewerIssuer: () => ({}) })
  reject = true
  await assert.rejects(inventory.reload(), /invalid manifest/u)
  assert.deepEqual(inventory.instances.keys(), ['u1'])
})
