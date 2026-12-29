import fs from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { instanceTransport } from './instance-transport.mjs'

async function readPrivate(file, limit, { metadataOnly = false } = {}) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.size > limit) {
      throw new Error('Provisioned DSH requires a bounded, owner-only regular configuration file')
    }
    if (metadataOnly) return
    const buffer = Buffer.alloc(limit + 1)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead > limit) throw new Error('Provisioned DSH file exceeds size limit')
    return buffer.toString('utf8', 0, bytesRead)
  } finally { await handle.close() }
}

export async function checkTrustedDirectory(dir) {
  const stat = await fs.lstat(dir)
  if (!stat.isDirectory() || (stat.uid !== 0 && stat.uid !== process.getuid()) || (stat.mode & 0o022)) {
    throw new Error('Unsafe DSH directory ownership or permissions')
  }
  return stat
}

export const MAX_MANIFEST_BYTES = 64 * 1024
export async function readTenantManifest(file) {
  return JSON.parse(await readPrivate(file, MAX_MANIFEST_BYTES))
}

// A separate trusted provisioner owns tenants. This gateway never starts Docker or shares workspace mounts.
export async function loadProvisionedInstances(file, options) {
  return validateTenantManifest(await readTenantManifest(file), options)
}

export async function validateTenantManifest(rows, { allowEmpty = false, socketRoot } = {}) {
  if (socketRoot) {
    if (!path.posix.isAbsolute(socketRoot) || path.posix.normalize(socketRoot) !== socketRoot || socketRoot === '/') throw new Error('Invalid socket root')
    for (let dir = socketRoot; ; dir = path.posix.dirname(dir)) {
      await checkTrustedDirectory(dir)
      if (dir === '/') break
    }
  }
  if (!Array.isArray(rows) || (!allowEmpty && rows.length === 0) || rows.length > 128) throw new Error('Invalid DSH tenant manifest')
  const entries = new Map()
  const usedSockets = new Set()
  const usedOwnerFiles = new Set()
  for (const row of rows) {
    const { key, socketPath, controlSocket, ownerCookieFile } = row ?? {}
    if (typeof key !== 'string' || !/^u[1-9][0-9]{0,18}$/u.test(key) || entries.has(key)
      || typeof ownerCookieFile !== 'string' || !path.posix.isAbsolute(ownerCookieFile)
      || path.posix.normalize(ownerCookieFile) !== ownerCookieFile || ownerCookieFile.includes('\0')) throw new Error('Invalid DSH tenant entry')
    if (usedOwnerFiles.has(ownerCookieFile)) throw new Error('DSH tenant credential files must be distinct')
    usedOwnerFiles.add(ownerCookieFile)
    for (const socket of [socketPath, controlSocket]) {
      instanceTransport({ socketPath: socket })
      if (typeof socket !== 'string' || usedSockets.has(socket)) throw new Error('DSH tenant sockets must be distinct')
      usedSockets.add(socket)
    }
    if (socketRoot) {
      const dir = path.posix.join(socketRoot, key)
      await checkTrustedDirectory(dir)
      for (const socket of [socketPath, controlSocket]) {
        if (path.posix.dirname(socket) !== dir) throw new Error('DSH socket is outside its dedicated account directory')
        const stat = await fs.lstat(socket)
        if (!stat.isSocket() || stat.uid !== process.getuid() || (stat.mode & 0o022)) throw new Error('Unsafe DSH socket ownership or permissions')
      }
      // Existing manifests may keep private owner cookies in a separate operator-managed directory.
      // The file is still opened without following the final symlink and must be gateway-owned 0600.
      if (ownerCookieFile !== path.posix.join(dir, 'owner.cookie')) {
        for (let parent = path.posix.dirname(ownerCookieFile); ; parent = path.posix.dirname(parent)) {
          await checkTrustedDirectory(parent)
          if (parent === '/') break
        }
      }
      // Validate both default and custom credentials during startup. Ensure repeats the
      // same descriptor checks on every owner request, including after rotation.
      await readPrivate(ownerCookieFile, 8192, { metadataOnly: true })
    }
    entries.set(key, { key, socketPath, controlSocket, ownerCookieFile })
  }
  return {
    viewerEndpoints: [...entries.values()].map(row => [row.key, row.controlSocket]),
    // Internal comparison only: never expose paths through HTTP or logs.
    sameBinding(key, other) {
      const before = entries.get(key)
      const next = other?.bindingFor(key)
      return Boolean(before && next && before.socketPath === next.socketPath
        && before.controlSocket === next.controlSocket && before.ownerCookieFile === next.ownerCookieFile)
    },
    bindingFor(key) { return entries.get(key) },
    has(key) { return entries.has(key) },
    keys() { return [...entries.keys()] },
    get() { return undefined }, // No host filesystem access for tenant inventory.
    statusFor(key) { return { status: entries.has(key) ? 'running' : 'idle', error: '' } },
    async ensure(account, { viewer = false } = {}) {
      const entry = entries.get(account.key)
      if (!entry) throw new Error('DSH account has not been provisioned')
      if (viewer) return { key: entry.key, socketPath: entry.socketPath }
      const cookie = (await readPrivate(entry.ownerCookieFile, 8192)).trim()
      if (!/^[!-~]+(?:; [!-~]+)*$/u.test(cookie) || !cookie.includes('=')) throw new Error('Invalid tenant owner cookie')
      return { key: entry.key, socketPath: entry.socketPath, cookie }
    },
    async stopAll() {},
  }
}
