import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs/promises'

export async function connectPrivateProvisioner(socketPath, reloadInventory, { tolerateMissingSocket = false } = {}) {
  if (typeof socketPath !== 'string' || !path.posix.isAbsolute(socketPath)
    || path.posix.normalize(socketPath) !== socketPath || Buffer.byteLength(socketPath) > 100
    || socketPath.includes('\0') || typeof reloadInventory !== 'function') throw new Error('Invalid private provisioner endpoint')
  async function checkSocket() {
    for (let dir = path.posix.dirname(socketPath); ; dir = path.posix.dirname(dir)) {
      const stat = await fs.lstat(dir)
      if (!stat.isDirectory() || (stat.uid !== 0 && stat.uid !== process.getuid()) || (stat.mode & 0o022)) {
        throw new Error('Unsafe private provisioner directory')
      }
      if (dir === '/') break
    }
    let socket
    try { socket = await fs.lstat(socketPath) } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
    if (!socket.isSocket() || (socket.uid !== 0 && socket.uid !== process.getuid()) || (socket.mode & 0o007)) {
      throw new Error('Unsafe private provisioner socket')
    }
    return true
  }
  if (!await checkSocket() && !tolerateMissingSocket) throw new Error('Private provisioner socket is missing')
  return async (accountKey, signal) => {
    if (!/^u[1-9][0-9]{0,18}$/u.test(accountKey)) throw new Error('Invalid tenant key')
    if (!await checkSocket()) throw new Error('Private provisioner is not listening')
    const body = JSON.stringify({ accountKey })
    const state = await new Promise((resolve, reject) => {
      const req = http.request({ socketPath, method: 'POST', path: '/v1/tenant/ensure', signal,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      }, res => {
        if (![200, 202, 403, 429].includes(res.statusCode)) {
          res.destroy()
          reject(new Error('Private provisioner returned an invalid status'))
          return
        }
        // The response is only a status: no credentials, shell output or caller-controlled data.
        res.destroy()
        resolve({ 200: 'ready', 202: 'pending', 403: 'unapproved', 429: 'capacity' }[res.statusCode])
      })
      req.once('error', reject)
      req.end(body)
    })
    if (state === 'ready') await reloadInventory()
    return state
  }
}
