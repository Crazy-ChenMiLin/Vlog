import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { loadProvisionedInstances } from '../src/provisioned-instances.mjs'

test('Linux tenant manifest binds distinct sockets and never loads owner credentials for viewers', { skip: process.platform !== 'linux' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'native-manifest-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const manifest = path.join(dir, 'tenants.json')
  const credential = path.join(dir, 'owner')
  const a = { key: 'u41', socketPath: '/run/zg/u41/web.sock', controlSocket: '/run/zg/u41/view.sock', ownerCookieFile: credential }
  const b = { key: 'u42', socketPath: '/run/zg/u42/web.sock', controlSocket: '/run/zg/u42/view.sock', ownerCookieFile: path.join(dir, 'other') }
  await fs.writeFile(manifest, JSON.stringify([a, b]), { mode: 0o600 })
  const instances = await loadProvisionedInstances(manifest)
  assert.deepEqual(instances.viewerEndpoints, [['u41', a.controlSocket], ['u42', b.controlSocket]])
  assert.deepEqual(await instances.ensure({ key: a.key }, { viewer: true }), { key: a.key, socketPath: a.socketPath })
  await assert.rejects(instances.ensure({ key: 'u43' }), /not been provisioned/u)
  await assert.rejects(instances.ensure({ key: a.key }), { code: 'ENOENT' })
  await fs.writeFile(credential, 'native=fixture\n', { mode: 0o600 })
  assert.equal((await instances.ensure({ key: a.key })).cookie, 'native=fixture')
  await fs.chmod(credential, 0o644)
  await assert.rejects(instances.ensure({ key: a.key }), /owner-only/u)
  await fs.symlink(manifest, path.join(dir, 'linked'))
  await assert.rejects(loadProvisionedInstances(path.join(dir, 'linked')), { code: 'ELOOP' })
  await fs.writeFile(manifest, JSON.stringify([a, { ...b, socketPath: a.controlSocket }]))
  await assert.rejects(loadProvisionedInstances(manifest), /sockets must be distinct/u)
  await fs.writeFile(manifest, JSON.stringify([a, { ...b, ownerCookieFile: a.ownerCookieFile }]))
  await assert.rejects(loadProvisionedInstances(manifest), /credential files must be distinct/u)
  await fs.writeFile(manifest, '[]')
  await assert.rejects(loadProvisionedInstances(manifest), /Invalid DSH tenant manifest/u)
  assert.deepEqual((await loadProvisionedInstances(manifest, { allowEmpty: true })).keys(), [])
})
