// Private control endpoint for a pre-provisioned tenant. Never mount it in the browser proxy.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once } from 'node:events'

export async function serveAdminViewControl({ socketPath, provider }) {
  const directory = await fs.lstat(path.dirname(socketPath))
  if (!directory.isDirectory() || directory.uid !== process.getuid() || directory.mode & 0o077) {
    throw new Error('Viewer control socket requires an owner-only directory')
  }
  const server = http.createServer({ requestTimeout: 3000, headersTimeout: 3000 }, async (req, res) => {
    const reply = (status, body = '') => res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }).end(body)
    if (req.method !== 'POST' || !['/issue', '/revoke'].includes(req.url)) return reply(404)
    try {
      let body = ''
      for await (const chunk of req) {
        body += chunk.toString('ascii')
        if (body.length > 43) return reply(413)
      }
      if (req.url === '/issue') {
        if (body) return reply(400)
        return reply(201, JSON.stringify({ token: provider.grant() }))
      }
      if (!/^[A-Za-z0-9_-]{43}$/u.test(body)) return reply(400)
      await provider.revoke(body)
      return reply(204)
    } catch { return reply(503) }
  })
  server.listen(socketPath)
  await once(server, 'listening')
  return async () => {
    await new Promise(resolve => server.close(resolve))
    await provider.close()
  }
}
