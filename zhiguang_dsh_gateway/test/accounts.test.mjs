import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { AccountRegistry } from '../src/accounts.mjs'

test('restart restores known accounts for admin discovery but never persisted privilege', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'zg-native-account-index-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = path.join(root, 'accounts-index.json')
  const registry = new AccountRegistry({ file })
  registry.touch({ id: '9007199254740993', nickname: 'Alice', role: 'USER' })
  registry.touch({ id: '9007199254740994', nickname: 'Administrator', role: 'ADMIN', accessToken: 'not-an-index-field' })
  const previous = JSON.parse(await fs.readFile(file, 'utf8'))
  assert.equal(previous.length, 2)
  assert.ok(previous.every(row => !('role' in row) && !('accessToken' in row)))
  assert.equal((await fs.stat(file)).mode & 0o077, 0)
  const restarted = new AccountRegistry({ file })
  assert.deepEqual(restarted.list().map(row => row.userId), ['9007199254740993', '9007199254740994'])
  assert.ok(restarted.list().every(row => row.role === 'USER'))
  assert.equal(restarted.touch({ id: '9007199254740994', nickname: 'Administrator', role: 'ADMIN' }).role, 'ADMIN')
  await fs.writeFile(file, JSON.stringify([{ ...previous[0], key: 'u1002' }]))
  assert.throws(() => new AccountRegistry({ file }), /Invalid account index entry/u)
})
