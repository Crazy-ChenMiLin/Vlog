import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply, inject, name } from '../dsh/account-guard.mjs'

function makeContext() {
  let preExecute
  const pluginManager = {
    listBundles: async () => ['kept'],
    setBundleEnabled: async () => 'mutated',
    installBundle: async () => 'installed',
    removeBundle: async () => 'removed',
    updateBundle: async () => 'updated',
    setPluginEnabled: async () => 'mutated',
    setVersionExemption: async () => 'mutated',
  }
  const registry = {
    create: async (workspacePath, title) => ({ path: workspacePath, title }),
  }
  const ctx = {
    on(event, handler) {
      if (event === 'tools/pre-execute') preExecute = handler
    },
    get(service) {
      return service === 'pluginManager' ? pluginManager : undefined
    },
    workspaceRegistry: registry,
  }
  return {
    ctx,
    pluginManager,
    registry,
    preExecute: async exec => preExecute(exec, async () => ({ kind: 'allow' })),
  }
}

test('guard exports a valid DSH host plugin shape', () => {
  assert.equal(name, 'zhiguang-account-guard')
  assert.deepEqual([...inject].sort(), ['pluginManager', 'tools', 'workspaceRegistry'])
})

test('guard does not pre-create the default workspace path', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'zg-guard-'))
  try {
    const root = path.join(tmp, 'documents', 'deepseek-harness', 'default-workspace')
    const { ctx } = makeContext()
    apply(ctx, { workspaceRoot: root })
    assert.equal(fs.existsSync(root), false)
    assert.equal(fs.existsSync(path.dirname(root)), false)
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})

test('guard denies host tools, enforces workspace paths, and locks plugin mutations', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'zg-guard-'))
  try {
    const documents = path.join(tmp, 'documents')
    const root = path.join(documents, 'deepseek-harness', 'default-workspace')
    await fsp.mkdir(root, { recursive: true })
    await fsp.writeFile(path.join(root, 'inside.txt'), 'inside', 'utf8')
    const outside = path.join(tmp, 'outside.txt')
    await fsp.writeFile(outside, 'outside', 'utf8')
    await fsp.symlink(outside, path.join(root, 'link-outside.txt'))

    const { ctx, preExecute, pluginManager, registry } = makeContext()
    apply(ctx, { workspaceRoot: root })

    for (const tool of ['bash', 'apply_patch', 'web_fetch', 'web_search', 'plugin_manager', 'cordis_inspect', 'workflow']) {
      const decision = await preExecute({ name: tool, arguments: {} })
      assert.equal(decision.kind, 'deny', tool)
    }
    assert.equal((await preExecute({ name: 'read', arguments: { file_path: 'inside.txt' } })).kind, 'allow')
    assert.equal((await preExecute({ name: 'read', arguments: { file_path: path.join(root, 'inside.txt') } })).kind, 'allow')
    for (const call of [
      { name: 'read', arguments: { file_path: outside } },
      { name: 'read', arguments: { file_path: '/etc/passwd' } },
      { name: 'read', arguments: { file_path: path.join(root, 'link-outside.txt') } },
      { name: 'write', arguments: { file_path: '../outside.txt', content: 'x' } },
      { name: 'edit', arguments: { file_path: outside, old_string: 'a', new_string: 'b' } },
      { name: 'read_image', arguments: { file_path: outside } },
      { name: 'glob', arguments: { pattern: '*', path: tmp } },
      { name: 'grep', arguments: { pattern: 'x', path: outside } },
    ]) {
      const decision = await preExecute(call)
      assert.equal(decision.kind, 'deny', JSON.stringify(call))
      assert.match(decision.reason, /工作区边界/u)
    }
    assert.equal((await preExecute({ name: 'glob', arguments: { pattern: '*.txt' } })).kind, 'allow')
    assert.equal((await preExecute({ name: 'grep', arguments: { pattern: 'inside' } })).kind, 'allow')

    const allowedWorkspace = await registry.create(path.join(root, 'nested'), 'nested')
    assert.equal(allowedWorkspace.path, path.join(root, 'nested'))
    await assert.rejects(() => registry.create(outside, 'outside'), /WORKSPACE_DENIED/u)
    await assert.rejects(() => registry.create('/etc', 'etc'), /WORKSPACE_DENIED/u)

    for (const method of ['setVersionExemption', 'setPluginEnabled', 'setBundleEnabled', 'installBundle', 'removeBundle', 'updateBundle']) {
      await assert.rejects(() => pluginManager[method]('x'), /PLUGIN_MANAGER_DENIED/u)
    }
    assert.deepEqual(await pluginManager.listBundles(), ['kept'])
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})
