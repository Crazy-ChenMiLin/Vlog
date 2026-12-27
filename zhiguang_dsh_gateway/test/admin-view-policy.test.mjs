import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import { createRequire } from 'node:module'
import { ADMIN_VIEW_KIND, createAdminViewPolicy } from '../dsh/admin-view-policy.mjs'

const principal = Object.freeze({ kind: ADMIN_VIEW_KIND, viewId: 'fixture' })
const resource = Object.freeze({ kind: 'session', id: 'session-a' })
const base = { listSessionIds: () => [resource.id], listWorkspaceIds: () => ['workspace-a'] }

test('admin-view candidate grants only admitted instance-local read actions', () => {
  const policy = createAdminViewPolicy({ ...base, isAdmitted: p => p === principal })
  assert.deepEqual(policy.bindings({ ...principal }), [])
  assert.deepEqual(policy.bindings({ kind: 'owner' }), [])
  const allActions = policy.bindings(principal).flatMap(binding => binding.role.actions)
  assert.ok(allActions.includes('session/page'))
  for (const name of ['session/prompt', 'session/create', 'session/control', 'workspace/delete', 'workspace/archiveSession']) {
    assert.ok(!allActions.includes(name))
  }
})

test('pinned DSH RemoteAccess denies writes and revokes a non-owner viewer', { skip: !process.env.DSH_INSTALL_DIR }, async () => {
  const requireDsh = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const { RemoteAccessService } = await import(requireDsh.resolve('@deepseek-ai/dsh-api-remote-access'))
  const { Context } = await import(requireDsh.resolve('@deepseek-ai/cordis'))
  const ctx = new Context()
  const service = new RemoteAccessService(ctx)
  let active = true
  const dispose = service.registerPolicy(ADMIN_VIEW_KIND, createAdminViewPolicy({ ...base, isAdmitted: p => p === principal && active }))
  const check = (action, resources = [resource], identity = principal) => service.decide({ principal: identity, action, resources })
  try {
    assert.equal(check('session/page').kind, 'allow')
    assert.equal(check('session/prompt').kind, 'deny')
    assert.equal(check('session/page', [resource, { ...resource, id: 'not-in-this-instance' }]).kind, 'deny')
    assert.equal(check('session/page', [resource], { ...principal }).kind, 'deny')
    active = false
    service.invalidate(principal)
    assert.equal(check('session/page').kind, 'deny')
  } finally { dispose() }
})
