import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { constants } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { checkTrustedDirectory } from './provisioned-instances.mjs'
import { openProvisionerQueue } from './private-provisioner-server.mjs'
import { createProvisionerWorker } from './provisioner-worker.mjs'

function absolute(value) {
  return typeof value === 'string' && value !== '/' && path.isAbsolute(value) && path.normalize(value) === value
    && !value.endsWith('/') && !value.includes('\0')
}

async function safeDirectory(dir, ownerMask) {
  for (let current = dir; ; current = path.dirname(current)) {
    const stat = await checkTrustedDirectory(current)
    if (current === dir && (stat.uid !== process.getuid() || (stat.mode & ownerMask))) throw new Error('Unsafe provisioner service directory')
    if (current === '/') return
  }
}

export async function acquireProvisionerLock(lockFile) {
  if (process.platform !== 'linux' || !(process.getuid() > 0) || !absolute(lockFile)) throw new Error('Expected a non-root Linux service with a private lock file')
  await safeDirectory(path.dirname(lockFile), 0o077)
  const handle = await fs.open(lockFile, constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK | constants.O_RDWR, 0o600)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.nlink !== 1) {
      throw new Error('Unsafe provisioner service lock')
    }
    // util-linux flock acquires on inherited fd 3. The parent's open file
    // description then keeps the kernel lock, even after the helper exits.
    await new Promise((resolve, reject) => {
      const child = spawn('/usr/bin/flock', ['--nonblock', '3'], { stdio: ['ignore', 'ignore', 'ignore', handle.fd] })
      const timer = setTimeout(() => child.kill('SIGKILL'), 1500).unref()
      child.once('error', () => { clearTimeout(timer); reject(new Error('Could not start provisioner lock helper')) })
      child.once('close', code => {
        clearTimeout(timer)
        if (code !== 0) reject(new Error('Could not acquire provisioner single-writer lock'))
        else resolve()
      })
    })
    return async () => { await handle.close() }
  } catch (error) { await handle.close(); throw error }
}

async function removeStaleSocket(socketPath) {
  let existing
  try { existing = await fs.lstat(socketPath) } catch (error) { if (error.code === 'ENOENT') return; throw error }
  if (!existing.isSocket() || existing.uid !== process.getuid() || (existing.mode & 0o007)) throw new Error('Unsafe existing provisioner socket')
  const stale = await new Promise((resolve, reject) => {
    const check = net.connect({ path: socketPath, signal: AbortSignal.timeout(1000) })
    check.once('connect', () => { check.destroy(); resolve(false) })
    check.once('error', error => { if (error.code === 'ECONNREFUSED') resolve(true); else reject(new Error('Could not verify stale provisioner socket')) })
  })
  if (!stale) throw new Error('Provisioner socket already has a listener')
  const latest = await fs.lstat(socketPath)
  if (latest.ino !== existing.ino || latest.dev !== existing.dev) throw new Error('Provisioner socket changed during startup')
  await fs.unlink(socketPath)
}

// Private management process only. Keep the kernel lock until both the HTTP
// listener and current worker turn have drained. The lock inode is never removed.
export async function openProvisionerService({ lockFile, socketPath, spool, runtime, maxPending, retryAfterMs, pollMs = 250 }) {
  if (!absolute(socketPath) || Buffer.byteLength(socketPath) > 100 || !absolute(spool) || lockFile === socketPath
      || typeof runtime?.canEnqueue !== 'function' || !Number.isSafeInteger(pollMs) || pollMs < 10 || pollMs > 5000) {
    throw new TypeError('Invalid provisioner service config')
  }
  const release = await acquireProvisionerLock(lockFile)
  try {
    await safeDirectory(path.dirname(socketPath), 0o027)
    await safeDirectory(spool, 0o077)
    const worker = createProvisionerWorker({ spool, isReady: runtime.isReady, ensureRuntime: runtime.ensureRuntime, retryAfterMs })
    await removeStaleSocket(socketPath)
    const stopQueue = await openProvisionerQueue({ socketPath, spool, isReady: runtime.isReady, canEnqueue: runtime.canEnqueue, maxPending })
    const controller = new AbortController()
    const { signal } = controller
    let queueClosing
    const stopAccepting = () => queueClosing ??= stopQueue()
    const done = (async () => {
      try {
        while (!signal.aborted) {
          const result = await worker.runOnce(signal)
          if (result !== 'completed') await delay(pollMs, undefined, { signal })
        }
      } catch (error) { if (!signal.aborted) throw error }
      finally {
        try { await stopAccepting() } finally { await release() }
      }
    })()
    // Callers may observe the failure via done/close; avoid an unhandled
    // rejection if the loop fails before their next turn attaches a handler.
    void done.catch(() => {})
    return { done, close() {
      if (!signal.aborted) {
        controller.abort()
        void stopAccepting().catch(() => {})
      }
      return done
    } }
  } catch (error) { await release(); throw error }
}
