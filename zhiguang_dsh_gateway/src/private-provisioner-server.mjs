import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once } from 'node:events'

const KEY = /^u[1-9][0-9]{0,18}$/u
const ROUTE = '/v1/tenant/ensure'

// Run on the provisioning side, not in the tenant or the public gateway. The
// operator-owned spool survives restart; only the worker may complete a job.
export async function openProvisionerQueue({ socketPath, spool, isReady, canEnqueue = () => true, maxPending = 8 }) {
  if (typeof isReady !== 'function' || typeof canEnqueue !== 'function' || !Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 128) {
    throw new TypeError('Invalid provisioner queue configuration')
  }
  if (typeof socketPath !== 'string' || !path.isAbsolute(socketPath) || path.normalize(socketPath) !== socketPath
    || Buffer.byteLength(socketPath) > 100 || socketPath.includes('\0')) throw new Error('Invalid provisioner socket path')
  for (const dir of [spool, path.dirname(socketPath)]) {
    if (!path.isAbsolute(dir) || path.normalize(dir) !== dir) throw new Error('Expected normalized private paths')
    const stat = await fs.lstat(dir)
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & (dir === spool ? 0o077 : 0o022))) {
      throw new Error('Unsafe provisioner directory')
    }
  }
  const socketDir = await fs.lstat(path.dirname(socketPath))
  if (socketDir.mode & 0o007) throw new Error('Provisioner socket directory must not be public')
  // Serialize disk admission including the global capacity check, not just per key.
  let tail = Promise.resolve()
  function admit(key) {
    const task = tail.then(async () => {
      if (await isReady(key)) return 200
      const jobs = (await fs.readdir(spool, { withFileTypes: true })).flatMap(entry => {
        const key = /^(u[1-9][0-9]{0,18})\.pending$/u.exec(entry.name)?.[1]
        if (!key) return []
        if (!entry.isDirectory()) throw new Error('Invalid provisioner queue entry')
        return [key]
      })
      const state = await canEnqueue(key, jobs)
      if (state === 'unapproved') return 403
      if (state !== true && state !== false) throw new Error('Invalid provisioner approval state')
      if (jobs.includes(key)) return 202
      if (state === false || jobs.length >= maxPending) return 429
      // Account key is the durable task identity. No browser data or credentials.
      // mkdir creates the marker atomically; it is also safe if the worker is watching.
      await fs.mkdir(path.join(spool, `${key}.pending`), { mode: 0o700 })
      const parent = await fs.open(spool, 'r')
      try { await parent.sync() } finally { await parent.close() }
      return 202
    })
    tail = task.catch(() => {})
    return task
  }
  const server = http.createServer({ requestTimeout: 3500, headersTimeout: 3000, maxHeaderSize: 4096 }, async (req, res) => {
    const reply = status => res.writeHead(status, { 'Cache-Control': 'no-store', Connection: 'close' }).end()
    req.setTimeout(3000, () => req.destroy())
    if (req.method !== 'POST' || req.url !== ROUTE) return reply(404)
    if (req.headers['content-type'] !== 'application/json' || req.headers['transfer-encoding']
      || !/^[1-9][0-9]?$/u.test(req.headers['content-length'] ?? '')
      || Number(req.headers['content-length']) > 64) return reply(400)
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk.toString('utf8')
        if (Buffer.byteLength(text) > 64) return reply(400)
      }
      let body
      try { body = JSON.parse(text) } catch { return reply(400) }
      if (!body || typeof body.accountKey !== 'string' || !KEY.test(body.accountKey) || Object.keys(body).length !== 1) return reply(400)
      return reply(await admit(body.accountKey))
    } catch { if (!res.destroyed && !res.headersSent) reply(503) }
  })
  server.maxConnections = 32
  server.listen(socketPath)
  await once(server, 'listening')
  // Put the socket in a private, operator-created directory; group is the gateway only.
  try { await fs.chmod(socketPath, 0o660) } catch (error) {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
    throw error
  }
  return async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
    await tail
  }
}
