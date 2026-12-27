import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import test from 'node:test'
import { serveAdminViewControl } from '../dsh/admin-view-control.mjs'
import { createPrivateAdminViewIssuer } from '../src/private-admin-view-issuer.mjs'

test('private Unix socket signs and revokes only the mapped account lease', { skip: process.platform === 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zg-view-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'ctl.sock')
  const issued = []
  const revoked = []
  let didClose = false
  const provider = {
    grant() { const token = 'a'.repeat(43); issued.push(token); return token },
    async revoke(token) { revoked.push(token) },
    async close() { didClose = true },
  }
  await fs.chmod(dir, 0o755)
  await assert.rejects(serveAdminViewControl({ socketPath: file, provider }), /owner-only/u)
  await fs.chmod(dir, 0o700)
  const close = await serveAdminViewControl({ socketPath: file, provider })
  try {
    const issuer = createPrivateAdminViewIssuer([['u41', file]])
    await assert.rejects(issuer.issue({ accountKey: 'u42' }), /No private viewer control/u)
    const lease = await issuer.issue({ accountKey: 'u41' })
    assert.deepEqual(issued, [lease.token])
    await lease.revoke()
    assert.deepEqual(revoked, [lease.token])
  } finally { await close() }
  assert.equal(didClose, true)
})
