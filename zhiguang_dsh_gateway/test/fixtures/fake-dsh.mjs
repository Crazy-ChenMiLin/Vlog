#!/usr/bin/env node
// Minimal stand-in for the real DSH Web profile used by gateway unit/integration tests.
// Real acceptance runs use the installed @deepseek-ai/dsh 0.3.0-rc.5 instead.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

const args = process.argv.slice(2)
const valueOf = flag => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}
const host = valueOf('--host') ?? '127.0.0.1'
const port = Number(valueOf('--port') ?? '0')
const publicUrl = valueOf('--public-url') ?? `http://${host}:${port}/`
const overlayPath = valueOf('--patch')
let workspaceRoot = ''
if (overlayPath && fs.existsSync(overlayPath)) {
  const overlay = fs.readFileSync(overlayPath, 'utf8')
  const match = overlay.match(/workspaceRoot:\s*("(?:[^"\\]|\\.)*")/u)
  if (match) workspaceRoot = JSON.parse(match[1])
}
const launchToken = randomBytes(24).toString('base64url')
const sessionCookieName = `fake_dsh_${createHash('sha256').update(publicUrl).digest('hex').slice(0, 12)}`
const sessionCookieValue = randomBytes(24).toString('base64url')
const apiKeyFingerprint = createHash('sha256').update(process.env.DEEPSEEK_API_KEY ?? '').digest('hex').slice(0, 12)

function authorized(req) {
  return (req.headers.cookie ?? '').split(';').map(x => x.trim()).includes(`${sessionCookieName}=${sessionCookieValue}`)
}

const openSockets = new Set()
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://fake-dsh.local')
  if (url.pathname === '/' && url.searchParams.has('token')) {
    if (url.searchParams.get('token') !== launchToken) {
      res.writeHead(401, { 'Content-Type': 'text/plain' })
      res.end('bad token')
      return
    }
    res.writeHead(303, {
      Location: './',
      'Set-Cookie': `${sessionCookieName}=${sessionCookieValue}; Path=/; HttpOnly`,
    })
    res.end()
    return
  }
  if (url.pathname === '/fixture-viewer-lease') {
    const ok = req.headers['x-zhiguang-admin-view'] === 'a'.repeat(43) && !req.headers.cookie
    res.writeHead(ok ? 200 : 401).end()
    return
  }
  if (!authorized(req)) {
    res.writeHead(401, { 'Content-Type': 'text/plain' })
    res.end('unauthorized')
    return
  }
  if (url.pathname === '/') {
    const html = `<!doctype html><html><head><base href="./"><title>DeepSeek Harness</title></head><body><div id="fake-dsh" data-dsh-home="${process.env.DSH_HOME}" data-workspace="${workspaceRoot}" data-key-fingerprint="${apiKeyFingerprint}">fake dsh</div></body></html>`
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
    return
  }
  if (url.pathname === '/echo') {
    const payload = {
      dshHome: process.env.DSH_HOME,
      home: process.env.HOME,
      workspace: workspaceRoot,
      keyFingerprint: apiKeyFingerprint,
      cookieSeen: authorized(req),
      authorizationHeaderPresent: Boolean(req.headers.authorization),
      host: req.headers.host,
      origin: req.headers.origin,
      path: req.url,
    }
    const body = JSON.stringify(payload)
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': 'upstream_cookie_should_not_escape=1; Path=/',
      'Cache-Control': 'public, max-age=60',
      'CDN-Cache-Control': 'public, max-age=60',
    })
    res.end(body)
    return
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('not found')
})

server.on('upgrade', (req, socket) => {
  openSockets.add(socket)
  socket.once('close', () => openSockets.delete(socket))
  const url = new URL(req.url ?? '/', 'http://fake-dsh.local')
  if (url.pathname !== '/api/remote.mux' || !authorized(req)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    socket.destroy()
    return
  }
  const key = req.headers['sec-websocket-key']
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    socket.destroy()
    return
  }
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  const message = Buffer.from(JSON.stringify({ dshHome: process.env.DSH_HOME, host: req.headers.host, origin: req.headers.origin }))
  const frame = Buffer.concat([Buffer.from([0x81, message.length]), message])
  socket.write(frame)
  socket.on('error', () => {})
})

server.listen(port, host, () => {
  const actual = server.address().port
  const urlRoot = publicUrl.replace(/\/?$/u, '/')
  console.log(`dsh web: ${urlRoot}?token=${launchToken}`)
  console.log(`fake dsh listening on ${host}:${actual}`)
})

const stop = () => {
  for (const socket of openSockets) socket.destroy()
  server.closeAllConnections?.()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 500).unref()
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
