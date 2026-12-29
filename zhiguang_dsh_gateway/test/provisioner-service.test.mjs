import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { connectPrivateProvisioner } from '../src/private-provisioner-client.mjs'
import { acquireProvisionerLock, openProvisionerService } from '../src/provisioner-service.mjs'

const skip = process.platform !== 'linux' || process.getuid?.() === 0
const lockModule = new URL('../src/provisioner-service.mjs', import.meta.url).href

async function fixture(t) {
  const scratch = fileURLToPath(new URL('../../trash/', import.meta.url))
  await fs.mkdir(scratch, { recursive: true })
  const dir = await fs.mkdtemp(path.join(scratch, 'pvs-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const spool = path.join(dir, 'spool')
  await fs.mkdir(spool, { mode: 0o700 })
  return { lockFile: path.join(dir, 'identity.lock'), spool, socketPath: path.join(dir, 'ensure.sock') }
}

test('a separate process cannot acquire the lock, and abrupt exit releases the inode lock', { skip, timeout: 5000 }, async t => {
  const { lockFile } = await fixture(t)
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { acquireProvisionerLock } from ${JSON.stringify(lockModule)};
    const release = await acquireProvisionerLock(process.argv[1]);
    console.log('locked');
    setInterval(() => {}, 5000);
  `, lockFile], { stdio: ['ignore', 'pipe', 'ignore'] })
  const exit = once(child, 'exit')
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await exit })
  const output = await Promise.race([once(child.stdout, 'data').then(([buffer]) => buffer.toString()), exit.then(() => '')])
  assert.equal(output.trim(), 'locked')
  await assert.rejects(acquireProvisionerLock(lockFile), /single-writer/u)
  const old = await fs.lstat(lockFile)
  child.kill('SIGKILL')
  await exit
  const release = await acquireProvisionerLock(lockFile)
  try { assert.equal((await fs.lstat(lockFile)).ino, old.ino) } finally { await release() }
})

test('a restarted service resumes an interrupted tenant and reports capacity and readiness over Unix', { skip, timeout: 5000 }, async t => {
  const paths = await fixture(t)
  const ready = new Set(['u1'])
  let running, loads = 0
  let resume = false
  let began
  const started = new Promise(resolve => { began = resolve })
  const runtime = {
    isReady: async key => ready.has(key),
    canEnqueue: async (_key, pending) => pending.length === 0,
    async ensureRuntime(key, signal) {
      assert.equal(key, 'u41')
      began()
      if (!resume) await delay(30_000, undefined, { signal })
      else ready.add(key)
    },
  }
  t.after(async () => { await running?.close() })
  const options = { ...paths, runtime, pollMs: 10 }
  const provision = async key => (await connectPrivateProvisioner(paths.socketPath, async () => { loads++ }))(key, AbortSignal.timeout(1000))
  running = await openProvisionerService(options)
  await assert.rejects(openProvisionerService(options), /single-writer/u)
  assert.equal(await provision('u1'), 'ready')
  assert.equal(await provision('u41'), 'pending')
  await started
  assert.equal(await provision('u42'), 'capacity')
  assert.equal(await provision('u41'), 'pending')
  await running.close()
  assert.deepEqual(await fs.readdir(paths.spool), ['u41.pending'])
  resume = true
  running = await openProvisionerService(options)
  for (let n = 0; n < 40 && !ready.has('u41'); n++) await delay(10)
  assert.equal(await provision('u41'), 'ready')
  assert.equal(loads, 2)
  assert.deepEqual(await fs.readdir(paths.spool), [])
})

test('restart can reclaim a stale socket, but refuses symlinks and ordinary files', { skip, timeout: 5000 }, async t => {
  const paths = await fixture(t)
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import net from 'node:net';
    import fs from 'node:fs/promises';
    const sock = process.argv[1];
    net.createServer().listen(sock, async () => { await fs.chmod(sock, 0o660); console.log('listening'); });
  `, paths.socketPath], { stdio: ['ignore', 'pipe', 'ignore'] })
  const exit = once(child, 'exit')
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await exit })
  const output = await Promise.race([once(child.stdout, 'data').then(([buffer]) => buffer.toString()), exit.then(() => '')])
  assert.equal(output.trim(), 'listening')
  const options = { ...paths, runtime: { isReady: () => false, canEnqueue: () => false, ensureRuntime: () => assert.fail('no job') } }
  await assert.rejects(openProvisionerService(options), /already has a listener/u)
  child.kill('SIGKILL')
  await exit
  const service = await openProvisionerService(options)
  await service.close()
  await fs.writeFile(paths.socketPath, 'fixture sentinel', { mode: 0o600 })
  await assert.rejects(openProvisionerService(options), /Unsafe existing/u)
  assert.equal(await fs.readFile(paths.socketPath, 'utf8'), 'fixture sentinel')
})

test('the isolated management entrypoint rejects unapproved accounts without invoking an engine', { skip, timeout: 5000 }, async t => {
  const { lockFile, spool } = await fixture(t)
  const dir = path.dirname(lockFile)
  const privateDir = async name => {
    const here = path.join(dir, name)
    await fs.mkdir(here, { mode: 0o700 })
    return here
  }
  const roots = Object.fromEntries(await Promise.all(['state', 'sockets', 'secrets', 'reservations', 'code'].map(async key => [key, await privateDir(key)])))
  const socketPath = path.join(await privateDir('queue'), 'ensure.sock')
  const manifest = path.join(await privateDir('inventory'), 'tenants.json')
  await fs.writeFile(manifest, '[]\n', { mode: 0o600 })
  const plans = await privateDir('plans')
  await fs.writeFile(path.join(plans, 'u42.json'), 'invalid JSON', { mode: 0o600 })
  const config = path.join(dir, 'private.json')
  await fs.writeFile(config, JSON.stringify({ manifest, socketPath, spool, plans, roots, maxTenants: 3,
    maxReservations: 1, maxPending: 2, startupMs: 100_000,
    engine: { executable: '/nonexistent/synthetic-engine', socket: path.join(dir, 'not-opened.sock') },
    image: `sha256:${'a'.repeat(64)}`, uid: process.getuid(), gid: 1000, namespace: 'zg-dyn-fixture',
    siteOrigin: 'https://fixture.invalid', modelUrl: 'https://fixture-model.invalid',
  }), { mode: 0o600 })
  const launch = fileURLToPath(new URL('../src/provisioner-main.mjs', import.meta.url))
  const child = spawn(process.execPath, [launch, config], { stdio: ['ignore', 'pipe', 'ignore'], env: {} })
  const exit = once(child, 'exit')
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await exit })
  const output = await Promise.race([once(child.stdout, 'data').then(([buffer]) => buffer.toString()), exit.then(() => '')])
  assert.match(output, /listening/u)
  const provision = await connectPrivateProvisioner(socketPath, () => assert.fail('must not reload'))
  assert.equal(await provision('u41', AbortSignal.timeout(1000)), 'unapproved')
  await assert.rejects(provision('u42', AbortSignal.timeout(1000)), /invalid status/u)
  await fs.chmod(plans, 0o755)
  await assert.rejects(provision('u41', AbortSignal.timeout(1000)), /invalid status/u)
  assert.deepEqual(await fs.readdir(spool), [])
  child.kill('SIGTERM')
  assert.deepEqual(await exit, [0, null])
  await assert.rejects(fs.lstat(socketPath), { code: 'ENOENT' })
})
