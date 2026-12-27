// Disposable container fixture. No credentials, mounts or endpoints from production.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { once } from 'node:events'
import { loadConfig, readInstalledDshVersion } from '../src/config.mjs'
import { DshInstance } from '../src/dsh-instance.mjs'
import { MockModelServer } from '../src/mock-model.mjs'

const key = process.argv[2]
if (!/^u(41|42)$/u.test(key ?? '')) throw new Error('Expected a smoke-test account key')
const dir = '/fixture/socket'
const socketPath = path.join(dir, 'dsh.sock')
const readyPath = path.join(dir, 'ready')
const config = loadConfig(process.env, { runtimeRoot: '/tmp/zg-tenant' })
await fs.chmod(dir, 0o700)
config.viewerHostFixture = {
  pluginPath: '/work/dsh/admin-view-host.mjs', controlSocket: path.join(dir, 'control.sock'),
}

function nativeHeaders(req) {
  const headers = { ...req.headers, host: `127.0.0.1:${instance.port}`, origin: `http://127.0.0.1:${instance.port}` }
  // Never grant owner identity at the socket relay. Forward only the credential selected by the gateway.
  if (headers['x-zhiguang-admin-view']) delete headers.cookie
  return headers
}
if (readInstalledDshVersion(config.dshInstallDir).version !== config.expectedDshVersion) throw new Error('Unexpected native DSH version')
const model = new MockModelServer()
await model.start()
const instance = new DshInstance({ config, model, account: { key, nickname: key }, gatewayOrigin: 'http://127.0.0.1:18080' })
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
try {
  await instance.ensureStarted()
  await fs.mkdir(instance.workspace, { recursive: true, mode: 0o700 })
  try { await fs.access(config.viewerHostFixture.controlSocket) } catch {
    const log = await fs.readFile(instance.logPath, 'utf8')
    const indicators = log.split('\n').filter(line => /zhiguang-admin-view-host|viewer control|authorization|plugin.*error/iu.test(line)).slice(-10)
    throw new Error(`Native viewer host not ready: ${indicators.join('\n')}`)
  }
  relay.listen(socketPath)
  await once(relay, 'listening')
  await fs.writeFile(path.join(dir, 'owner.cookie'), `${instance.cookie}\n`, { mode: 0o600, flag: 'wx' })
  await fs.writeFile(readyPath, `${key}\n`, { mode: 0o600 })
  await new Promise(resolve => { process.once('SIGTERM', resolve); process.once('SIGINT', resolve) })
} finally {
  for (const socket of upgraded) socket.destroy()
  relay.closeAllConnections()
  if (relay.listening) await new Promise(resolve => relay.close(resolve))
  await instance.stop()
  await model.close()
  await fs.rm(readyPath, { force: true })
}
