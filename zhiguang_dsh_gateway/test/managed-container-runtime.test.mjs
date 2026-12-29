import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createLocalDockerRunner, createManagedContainerRuntime } from '../src/managed-container-runtime.mjs'
import { createProvisionerWorker } from '../src/provisioner-worker.mjs'
import { CONTAINER_POLICY_FORMAT } from '../src/managed-container-policy.mjs'

const skip = process.platform !== 'linux' || process.getuid?.() === 0
const namespace = 'zg-dyn-test'

async function fixture(t, overrides = {}) {
  const scratch = fileURLToPath(new URL('../../trash/', import.meta.url))
  await fs.mkdir(scratch, { recursive: true })
  const base = await fs.mkdtemp(path.join(scratch, 'managed-'))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const roots = Object.fromEntries(['state', 'sockets', 'secrets', 'reservations', 'code', 'spool'].map(k => [k, path.join(base, k)]))
  await Promise.all(Object.values(roots).map(dir => fs.mkdir(dir, { mode: 0o700 })))
  const calls = []
  const registered = new Set(['u1'])
  const engine = new Map()
  const plans = new Map()
  let onCreate, onPublish
  async function prepare(key) {
    for (const root of [roots.state, roots.sockets]) await fs.mkdir(path.join(root, key), { mode: 0o700 })
    await fs.writeFile(path.join(roots.secrets, `${key}.model-key`), 'fixture-private-value', { mode: 0o600 })
    plans.set(key, { key, network: `${namespace}-${key}-egress`, diskQuotaEnforced: true, egressPolicyEnforced: true,
      scopedModelBudgetEnforced: true, modelId: 'fixture-model/v1',
    })
  }
  async function run(args) {
    calls.push(args)
    assert.equal(args[0], 'container')
    if (args[1] === 'ls') {
      const name = args[args.indexOf('--filter') + 1].match(/^name=\^\/(.*)\$$/u)[1]
      return engine.has(name) ? name : ''
    }
    if (args[1] === 'create') {
      const name = args[args.indexOf('--name') + 1]
      const label = args[args.indexOf('--label') + 1].split('=')[1]
      assert.equal(engine.has(name), false)
      engine.set(name, { label, status: 'created', create: args })
      await onCreate?.()
      return 'synthetic-id'
    }
    const name = args.at(-1)
    const item = engine.get(name)
    if (args[1] === 'inspect') {
      if (args[3] !== CONTAINER_POLICY_FORMAT) return `/${name} ${item.label} ${item.status}`
      const at = flag => item.create[item.create.indexOf(flag) + 1]
      const binds = item.create.flatMap((arg, i) => {
        if (arg !== '--mount') return []
        const [, source, target, ro] = item.create[i + 1].split(',')
        return [{ Type: 'bind', Source: source.slice(7), Destination: target.slice(7), RW: !ro, Propagation: 'rprivate' }]
      })
      const report = [item.create.at(-2), at('--user'), at('--workdir'), [at('--entrypoint')], [item.create.at(-1)],
        false, item.create.includes('--read-only'), Number(at('--memory')), Number(at('--memory-swap')), Number(at('--cpus')) * 1e9,
        Number(at('--pids-limit')), null, [at('--cap-drop')], [at('--security-opt')], at('--network'), {}, false, '', 'private', null, null,
        { '/tmp': at('--tmpfs').slice(5) }, at('--restart'), binds, item.status === 'running',
      ]
      item.rewritePolicy?.(report)
      const networks = item.networkOverride ?? [at('--network')]
      return report.map(value => JSON.stringify(value)).concat(`${networks.map(value => JSON.stringify(value)).join(' ')} END`).join('\n')
    }
    if (args[1] === 'start') {
      item.status = 'running'
      for (const leaf of ['web.sock', 'view.sock', 'owner.cookie']) {
        await fs.writeFile(path.join(roots.sockets, name.slice(namespace.length + 1), leaf), '', { mode: 0o600 })
      }
      return name
    }
    assert.fail('unexpected container command')
  }
  const options = { roots, image: `sha256:${'a'.repeat(64)}`, siteOrigin: 'https://fixture.invalid', modelUrl: 'https://model.fixture.invalid',
    namespace, uid: process.getuid(), gid: process.getgid() || 1000, maxReservations: 2, startupMs: 100_000, retryMs: 10,
    run, loadApprovedPlan: async key => plans.get(key), publisher: {
      isRegistered: async key => registered.has(key),
      async publish(key, signal) {
        signal.throwIfAborted()
        await onPublish?.()
        registered.add(key)
        return 'published'
      },
    }, ...overrides,
  }
  const makeRuntime = () => createManagedContainerRuntime(options)
  return { roots, prepare, options, calls, plans, engine, makeRuntime, registered,
    setOnCreate(fn) { onCreate = fn }, setOnPublish(fn) { onPublish = fn },
  }
}

test('the durable worker provisions only a non-root hardened runtime without touching a registered pilot', { skip }, async t => {
  const f = await fixture(t)
  await f.prepare('u41')
  const runtime = f.makeRuntime()
  assert.equal(await runtime.ensureRuntime('u1'), 'registered')
  assert.deepEqual(f.calls, [])
  await fs.mkdir(path.join(f.roots.spool, 'u41.pending'), { mode: 0o700 })
  const worker = createProvisionerWorker({ spool: f.roots.spool, ...runtime })
  assert.equal(await worker.runOnce(), 'completed')
  assert.equal(await runtime.isReady('u41'), true)
  assert.deepEqual(await fs.readdir(f.roots.spool), [])
  assert.deepEqual(await fs.readdir(f.roots.reservations), ['u41'])
  const create = f.calls.find(line => line[1] === 'create')
  for (const [flag, value] of Object.entries({ '--user': `${f.options.uid}:${f.options.gid}`, '--network': 'zg-dyn-test-u41-egress',
    '--pull': 'never', '--memory': '805306368', '--memory-swap': '805306368', '--cpus': '1', '--pids-limit': '100', '--cap-drop': 'ALL',
    '--security-opt': 'no-new-privileges:true', '--restart': 'no',
  })) assert.equal(create[create.indexOf(flag) + 1], value)
  assert.equal(create.includes('--read-only'), true)
  assert.equal(create.includes('--privileged') || create.includes('-p') || create.includes('--publish'), false)
  const mounts = create.flatMap((arg, i) => arg === '--mount' ? [create[i + 1]] : [])
  assert.deepEqual(mounts, [
    `type=bind,source=${f.roots.code},target=/opt/zg-native-dsh,readonly`,
    `type=bind,source=${f.roots.state}/u41,target=/tenant/state`,
    `type=bind,source=${f.roots.sockets}/u41,target=/tenant/sockets`,
    `type=bind,source=${f.roots.secrets}/u41.model-key,target=/run/secrets/model-key,readonly`,
  ])
  assert.equal(create.at(-2), f.options.image)
  assert.equal(JSON.stringify(f.calls).includes('fixture-private-value'), false)
})

test('an interrupted create retains capacity and a new worker does not create again', { skip }, async t => {
  const f = await fixture(t, { maxReservations: 1 })
  await f.prepare('u41')
  await f.prepare('u42')
  const controller = new AbortController()
  f.setOnCreate(() => controller.abort())
  const first = f.makeRuntime()
  await assert.rejects(first.ensureRuntime('u41', controller.signal), { name: 'AbortError' })
  const resumed = f.makeRuntime()
  assert.equal(await resumed.isReady('u41'), false)
  await assert.rejects(resumed.ensureRuntime('u42'), /capacity/u)
  assert.equal(await resumed.ensureRuntime('u41'), 'published')
  assert.equal(f.calls.filter(line => line[1] === 'create').length, 1)
  assert.equal(f.calls.filter(line => line[1] === 'start').length, 1)
})

test('core quotas and paths fail closed before the management engine is invoked', { skip }, async t => {
  const f = await fixture(t)
  for (const key of ['u41', 'u42', 'u43']) await f.prepare(key)
  f.plans.get('u41').diskQuotaEnforced = false
  f.plans.get('u42').network = 'bridge'
  await fs.chmod(path.join(f.roots.secrets, 'u43.model-key'), 0o644)
  const runtime = f.makeRuntime()
  await assert.rejects(runtime.ensureRuntime('u41'), /quota/u)
  await assert.rejects(runtime.ensureRuntime('u42'), /egress/u)
  await assert.rejects(runtime.ensureRuntime('u43'), /secret mount/u)
  await assert.rejects(runtime.ensureRuntime('../u41'), /key/u)
  assert.throws(() => createManagedContainerRuntime({ ...f.options, uid: 0 }), /configuration/u)
  assert.throws(() => createManagedContainerRuntime({ ...f.options, roots: { ...f.roots, state: f.roots.code } }), /separate/u)
  assert.deepEqual(f.calls, [])
  assert.deepEqual(await fs.readdir(f.roots.reservations), [])
})

test('admission counts the union of reservations and pending jobs and needs an approved plan', { skip }, async t => {
  const f = await fixture(t)
  await f.prepare('u41')
  await f.prepare('u42')
  await f.prepare('u44')
  const runtime = f.makeRuntime()
  assert.equal(await runtime.canEnqueue('u41', []), true)
  assert.equal(await runtime.canEnqueue('u43', []), 'unapproved')
  await runtime.ensureRuntime('u41')
  assert.equal(await runtime.canEnqueue('u42', ['u41']), true)
  assert.equal(await runtime.canEnqueue('u43', ['u42']), 'unapproved')
  assert.equal(await runtime.canEnqueue('u44', ['u42']), false)
})

test('foreign containers and stale artifacts are not started or removed', { skip }, async t => {
  const f = await fixture(t)
  await f.prepare('u41')
  await f.prepare('u42')
  f.engine.set(`${namespace}-u41`, { label: 'unrelated', status: 'running' })
  const leftover = path.join(f.roots.sockets, 'u42', 'owner.cookie')
  await fs.writeFile(leftover, 'fixture-artifact')
  const runtime = f.makeRuntime()
  await assert.rejects(runtime.ensureRuntime('u41'), /approved runtime spec/u)
  await assert.rejects(runtime.ensureRuntime('u42'), /Unexpected files/u)
  assert.equal(await fs.readFile(leftover, 'utf8'), 'fixture-artifact')
  assert.equal(f.calls.every(call => ['ls', 'inspect'].includes(call[1])), true)
  assert.equal(await runtime.isReady('u42'), false)
})

test('a matching label does not excuse an altered memory setting, mount, or attached network', { skip }, async t => {
  const f = await fixture(t)
  await f.prepare('u41')
  const entry = () => f.engine.get(`${namespace}-u41`)
  f.setOnCreate(() => { entry().rewritePolicy = report => { report[7] = 0 } })
  const runtime = f.makeRuntime()
  await assert.rejects(runtime.ensureRuntime('u41'), /approved tenant policy/u)
  entry().rewritePolicy = report => { report[23][3].RW = true }
  await assert.rejects(runtime.ensureRuntime('u41'), /approved tenant policy/u)
  entry().rewritePolicy = undefined
  entry().networkOverride = [`${namespace}-u41-egress`, 'bridge']
  await assert.rejects(runtime.ensureRuntime('u41'), /approved tenant policy/u)
  assert.equal(f.calls.some(call => call[1] === 'start'), false)
  assert.equal(await runtime.isReady('u41'), false)
  assert.deepEqual(await fs.readdir(f.roots.reservations), ['u41'])
})

test('a failed readiness publication never reports ready and retries the same container', { skip }, async t => {
  const f = await fixture(t)
  await f.prepare('u41')
  f.setOnPublish(() => { throw new Error('fixture probe failed') })
  const runtime = f.makeRuntime()
  const first = runtime.ensureRuntime('u41')
  assert.strictEqual(runtime.ensureRuntime('u41'), first)
  await assert.rejects(runtime.ensureRuntime('u42'), /startup is active/u)
  await assert.rejects(first, /fixture probe failed/u)
  assert.equal(await runtime.isReady('u41'), false)
  f.setOnPublish(undefined)
  assert.equal(await runtime.ensureRuntime('u41'), 'published')
  assert.equal(f.calls.filter(line => line[1] === 'start').length, 1)
})

test('the engine runner uses explicit Unix routing and does not inherit authentication or engine settings', { skip }, async t => {
  const f = await fixture(t)
  const socket = path.join(f.roots.sockets, 'engine.sock')
  const endpoint = net.createServer()
  endpoint.listen(socket)
  await once(endpoint, 'listening')
  t.after(() => new Promise(resolve => endpoint.close(resolve)))
  const wrapper = path.join(f.roots.code, 'synthetic-engine')
  await fs.writeFile(wrapper, '#!/bin/sh\nprintf "%s\\n" "$@"\nprintf "env:%s:%s:%s\\n" "${DOCKER_HOST-unset}" "${GITHUB_TOKEN-unset}" "$HOME"\n', { mode: 0o700 })
  const run = createLocalDockerRunner({ executable: wrapper, socket })
  assert.deepEqual((await run(['container', 'ls'])).split('\n'), [
    '--host', `unix://${socket}`, 'container', 'ls', 'env:unset:unset:/nonexistent',
  ])
  await fs.chmod(socket, 0o666)
  await assert.rejects(run(['container', 'ls']), /Management container command failed/u)
})
