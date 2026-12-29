import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { checkTrustedDirectory, MAX_MANIFEST_BYTES, readTenantManifest, validateTenantManifest } from './provisioned-instances.mjs'
import { verifyTenantRuntime } from './runtime-readiness.mjs'

const KEY = /^u[1-9][0-9]{0,18}$/u

// Single supervisor-owned writer per manifest. The queue and gateway only read
// it; the gateway bind-mounts its parent directory read-only (not the file).
// Run as the gateway UID, and use an operator-created dedicated manifest dir.
export function createRuntimeManifestPublisher({ file, socketRoot, gatewaySocketRoot = socketRoot, maxTenants, probeTimeoutMs }) {
  for (const p of [file, socketRoot, gatewaySocketRoot]) {
    if (typeof p !== 'string' || !path.isAbsolute(p) || path.normalize(p) !== p || p === '/' || p.endsWith('/') || p.includes('\0')) {
      throw new TypeError('Expected canonical absolute manifest and socket paths')
    }
  }
  for (const root of [socketRoot, gatewaySocketRoot]) {
    if (Buffer.byteLength(path.join(root, 'u1234567890123456789', 'view.sock')) > 100) throw new TypeError('Tenant socket root is too long')
  }
  if (!Number.isSafeInteger(maxTenants) || maxTenants < 1 || maxTenants > 128) throw new TypeError('Expected explicit tenant manifest capacity')
  const directory = path.dirname(file)
  const opts = { allowEmpty: true, socketRoot }
  let tail = Promise.resolve()
  function localize(rows) {
    if (gatewaySocketRoot === socketRoot || !Array.isArray(rows)) return rows
    return rows.map(row => {
      if (typeof row?.key !== 'string' || !KEY.test(row.key)) throw new Error('Invalid dynamic tenant binding')
      // Dynamic inventories use only paths mapped by the shared socket tree.
      // Never reinterpret legacy external cookie directories or arbitrary paths.
      const translate = p => {
        if (typeof p !== 'string' || path.normalize(p) !== p || path.dirname(p) !== path.join(gatewaySocketRoot, row.key)) {
          throw new Error('Dynamic binding is outside the shared tenant socket tree')
        }
        return path.join(socketRoot, row.key, path.basename(p))
      }
      return { key: row.key, socketPath: translate(row.socketPath), controlSocket: translate(row.controlSocket), ownerCookieFile: translate(row.ownerCookieFile) }
    })
  }

  async function load() {
    for (let dir = directory; ; dir = path.dirname(dir)) {
      const stat = await checkTrustedDirectory(dir)
      if (dir === directory && (stat.uid !== process.getuid() || (stat.mode & 0o077))) throw new Error('Unsafe tenant publication directory')
      if (dir === '/') break
    }
    const rows = await readTenantManifest(file)
    return { rows, instances: await validateTenantManifest(localize(rows), opts) }
  }

  async function append(key, signal) {
    signal?.throwIfAborted()
    const { rows, instances: current } = await load()
    const dir = path.join(gatewaySocketRoot, key)
    const binding = { key, socketPath: path.join(dir, 'web.sock'), controlSocket: path.join(dir, 'view.sock'), ownerCookieFile: path.join(dir, 'owner.cookie') }
    if (current.has(key)) {
      const active = rows.find(row => row.key === key)
      if (!Object.keys(binding).every(name => active[name] === binding[name])) throw new Error('Existing tenant binding cannot be changed')
      return 'registered'
    }
    if (rows.length >= maxTenants) throw new Error('Tenant manifest capacity reached')
    const next = [...rows, binding]
    const payload = `${JSON.stringify(next)}\n`
    if (Buffer.byteLength(payload) > MAX_MANIFEST_BYTES) throw new Error('Tenant manifest exceeds size limit')
    const candidate = await validateTenantManifest(localize(next), opts)
    await verifyTenantRuntime(candidate, key, { signal, timeoutMs: probeTimeoutMs })

    const dirHandle = await fs.open(directory, 'r')
    const tmp = path.join(directory, `.${path.basename(file)}.${randomUUID()}.tmp`)
    let created = false
    try {
      const handle = await fs.open(tmp, 'wx', 0o600)
      created = true
      try { await handle.writeFile(payload); await handle.sync() } finally { await handle.close() }
      signal?.throwIfAborted()
      await fs.rename(tmp, file)
      created = false
      await dirHandle.sync()
      return 'published'
    } finally {
      try { if (created) await fs.unlink(tmp) } finally { await dirHandle.close() }
    }
  }

  return {
    async isRegistered(key) {
      if (typeof key !== 'string' || !KEY.test(key)) throw new TypeError('Invalid tenant key')
      return (await load()).instances.has(key)
    },
    async publish(key, signal) {
      if (typeof key !== 'string' || !KEY.test(key)) throw new TypeError('Invalid tenant key')
      const task = tail.then(() => append(key, signal))
      tail = task.catch(() => {})
      return task
    },
  }
}
