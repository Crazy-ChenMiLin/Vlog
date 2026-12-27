import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import { createRequire } from 'node:module'
import { ADMIN_VIEW_KIND, createAdminViewPolicy } from '../dsh/admin-view-policy.mjs'
import { registerAdminViewProvider } from '../dsh/admin-view-provider.mjs'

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

test('native DSH admits an instance-specific non-owner lease and drops it after revocation', { skip: !process.env.DSH_INSTALL_DIR }, async () => {
  const requireDsh = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const { RemoteAccessService } = await import(requireDsh.resolve('@deepseek-ai/dsh-api-remote-access'))
  const { Context } = await import(requireDsh.resolve('@deepseek-ai/cordis'))
  const { ConnectionAuthentication, Peer } = await import(requireDsh.resolve('@deepseek-ai/dsh-client-connection'))
  const makeInstance = () => {
    const ctx = new Context()
    const remoteAccess = new RemoteAccessService(ctx)
    const authentication = new ConnectionAuthentication(ctx)
    const issuer = registerAdminViewProvider({ remoteAccess, connection: { authentication, createPeer: options => new Peer(ctx, options) } }, base)
    return { issuer, authentication, remoteAccess }
  }
  const a = makeInstance()
  const b = makeInstance()
  try {
    const token = a.issuer.grant()
    const request = { headers: new Headers({ 'X-Zhiguang-Admin-View': token }) }
    assert.equal(b.authentication.authenticate(request).rejection, 401)
    const { peer } = a.authentication.authenticate(request)
    assert.equal(peer.principal.kind, ADMIN_VIEW_KIND)
    assert.equal(peer.interactions, 'none')
    const decide = action => a.remoteAccess.decide({ principal: peer.principal, action, resources: [resource] })
    assert.equal(decide('session/page').kind, 'allow')
    assert.equal(decide('session/prompt').kind, 'deny')
    await a.issuer.revoke(token)
    assert.equal(peer.signal.aborted, true)
    assert.equal(a.authentication.authenticate(request).rejection, 401)
    assert.equal(decide('session/page').kind, 'deny')
  } finally { await Promise.all([a.issuer.close(), b.issuer.close()]) }
})
