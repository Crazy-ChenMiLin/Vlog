import http from 'node:http'
import { instanceTransport } from './instance-transport.mjs'

// endpoints is a trusted, pre-provisioned account-to-Socket map, never a browser value.
export function createPrivateAdminViewIssuer(endpoints) {
  const sockets = new Map([...endpoints].map(([key, socketPath]) => {
    if (!/^u[1-9][0-9]{0,18}$/u.test(key)) throw new Error('Invalid viewer account key')
    return [key, instanceTransport({ socketPath }).target.socketPath]
  }))
  function call(socketPath, path, body, expected) {
    return new Promise((resolve, reject) => {
      const request = http.request({ socketPath, path, method: 'POST', headers: { 'Content-Length': Buffer.byteLength(body) }, signal: AbortSignal.timeout(3000) }, response => {
        if (response.statusCode !== expected) { response.destroy(); reject(new Error('Viewer control refused request')); return }
        let data = ''
        response.setEncoding('utf8')
        response.on('data', chunk => {
          data += chunk
          if (data.length > 256) {
            response.destroy()
            reject(new Error('Viewer control response exceeds limit'))
          }
        })
        response.on('error', reject)
        response.on('aborted', () => reject(new Error('Viewer control response interrupted')))
        response.on('end', () => resolve(data))
      })
      request.on('error', reject)
      request.end(body)
    })
  }
  return { async issue({ accountKey }) {
    const socket = sockets.get(accountKey)
    if (!socket) throw new Error('No private viewer control for target account')
    const { token } = JSON.parse(await call(socket, '/issue', '', 201))
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(token)) throw new Error('Invalid private viewer lease')
    return { token, revoke: async () => { await call(socket, '/revoke', token, 204) } }
  } }
}
