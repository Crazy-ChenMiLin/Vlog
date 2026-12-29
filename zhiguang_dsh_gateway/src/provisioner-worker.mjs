import fs from 'node:fs/promises'
import path from 'node:path'

const JOB = /^(u[1-9][0-9]{0,18})\.pending$/u

// Run one worker per private spool. The operator's provision callback must
// reconcile existing resources by key and publish a verified manifest entry.
export function createProvisionerWorker({ spool, ensureRuntime, isReady, retryAfterMs = 30_000, now = Date.now }) {
  if (typeof spool !== 'string' || !path.isAbsolute(spool) || path.normalize(spool) !== spool || spool === path.parse(spool).root
    || typeof ensureRuntime !== 'function' || typeof isReady !== 'function'
    || !Number.isSafeInteger(retryAfterMs) || retryAfterMs < 1 || retryAfterMs > 300_000) throw new TypeError('Invalid worker configuration')
  const retry = new Map()
  let current
  async function processNext(signal) {
    signal?.throwIfAborted()
    const stat = await fs.lstat(spool)
    const uid = process.getuid?.()
    if (!stat.isDirectory() || uid === undefined || stat.uid !== uid || (stat.mode & 0o077)) throw new Error('Unsafe provisioner spool')
    const entries = await fs.readdir(spool, { withFileTypes: true })
    const jobs = new Map(entries.filter(entry => entry.isDirectory() && JOB.test(entry.name)).map(entry => [entry.name, entry]))
    for (const name of retry.keys()) if (!jobs.has(name)) retry.delete(name)
    for (const name of [...jobs.keys()].sort()) {
      signal?.throwIfAborted()
      if ((retry.get(name) ?? 0) > now()) continue
      const accountKey = JOB.exec(name)[1]
      const marker = path.join(spool, name)
      const file = await fs.lstat(marker)
      if (!file.isDirectory() || file.uid !== uid || (file.mode & 0o077)) throw new Error('Unsafe provisioner marker')
      try {
        if (!await isReady(accountKey)) {
          signal?.throwIfAborted()
          await ensureRuntime(accountKey, signal)
        }
        signal?.throwIfAborted()
        if (!await isReady(accountKey)) throw new Error('Tenant has not been registered')
        // No recursive deletion: only remove this empty marker after verified readiness.
        await fs.rmdir(marker)
        retry.delete(name)
        return 'completed'
      } catch (error) {
        if (signal?.aborted) throw error
        retry.set(name, now() + retryAfterMs)
        return 'retry'
      }
    }
    return 'idle'
  }
  return { runOnce(signal) {
    if (!current) current = processNext(signal).finally(() => { current = undefined })
    return current
  } }
}
