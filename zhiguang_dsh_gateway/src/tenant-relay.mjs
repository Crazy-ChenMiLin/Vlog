import http from 'node:http'
import { once } from 'node:events'

export async function openTenantRelay(instance, socketPath) {
  function nativeHeaders(req) {
    const headers = { ...req.headers, host: `127.0.0.1:${instance.port}`, origin: `http://127.0.0.1:${instance.port}` }
    // Drop ambient cookies. Only the private gateway's explicit owner credential can be promoted.
    const owner = headers['x-zhiguang-tenant-owner']
    delete headers.cookie
    delete headers['x-zhiguang-tenant-owner']
    if (!headers['x-zhiguang-admin-view'] && typeof owner === 'string' && owner && owner === instance.cookie) {
      headers.cookie = owner
    }
    return headers
  }
  const relay = http.createServer((req, res) => {
    const headers = nativeHeaders(req)
    const upstream = http.request({ host: '127.0.0.1', port: instance.port, path: req.url, method: req.method, headers }, reply => {
      const { 'set-cookie': _, ...safe } = reply.headers
      res.writeHead(reply.statusCode, safe)
      reply.pipe(res)
    })
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
    req.pipe(upstream)
  })
  const upgraded = new Set()
  relay.on('upgrade', (req, client, head) => {
    if (req.url !== '/api/remote.mux' || req.headers.upgrade?.toLowerCase() !== 'websocket') return client.destroy()
    const headers = nativeHeaders(req)
    const request = http.request({ host: '127.0.0.1', port: instance.port, path: req.url, headers })
    upgraded.add(client)
    client.once('close', () => { upgraded.delete(client); request.destroy() })
    client.on('error', () => client.destroy())
    request.setTimeout(5000, () => request.destroy())
    request.on('error', () => client.destroy())
    request.on('response', reply => { reply.resume(); client.destroy() })
    request.on('upgrade', (reply, upstream, first) => {
      if (client.destroyed) return upstream.destroy()
      const handshake = ['HTTP/1.1 101 Switching Protocols']
      for (const name of ['upgrade', 'connection', 'sec-websocket-accept', 'sec-websocket-protocol', 'sec-websocket-extensions']) {
        if (reply.headers[name] !== undefined) handshake.push(`${name}: ${reply.headers[name]}`)
      }
      client.write(handshake.join('\r\n') + '\r\n\r\n')
      if (first.length) client.write(first)
      if (head.length) upstream.write(head)
      client.once('close', () => upstream.destroy())
      upstream.once('close', () => client.destroy())
      upstream.on('error', () => upstream.destroy())
      client.pipe(upstream).pipe(client)
    })
    request.end()
  })
  relay.listen(socketPath)
  await once(relay, 'listening')
  return async () => {
    for (const socket of upgraded) socket.destroy()
    relay.closeAllConnections()
    await new Promise(resolve => relay.close(resolve))
  }
}
