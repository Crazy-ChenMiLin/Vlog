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
if (readInstalledDshVersion(config.dshInstallDir).version !== config.expectedDshVersion) throw new Error('Unexpected native DSH version')
const model = new MockModelServer()
await model.start()
const instance = new DshInstance({ config, model, account: { key, nickname: key }, gatewayOrigin: 'http://127.0.0.1:18080' })
const relay = http.createServer((req, res) => {
  const headers = { ...req.headers, host: `127.0.0.1:${instance.port}`, origin: `http://127.0.0.1:${instance.port}`, cookie: instance.cookie }
  const upstream = http.request({ host: '127.0.0.1', port: instance.port, path: req.url, method: req.method, headers }, reply => {
    const { 'set-cookie': _, ...safe } = reply.headers
    res.writeHead(reply.statusCode, safe)
    reply.pipe(res)
  })
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
  req.pipe(upstream)
})
try {
  await instance.ensureStarted()
  relay.listen(socketPath)
  await once(relay, 'listening')
  await fs.writeFile(readyPath, `${key}\n`, { mode: 0o600 })
  await new Promise(resolve => { process.once('SIGTERM', resolve); process.once('SIGINT', resolve) })
} finally {
  relay.closeAllConnections()
  if (relay.listening) await new Promise(resolve => relay.close(resolve))
  await instance.stop()
  await model.close()
  await fs.rm(readyPath, { force: true })
}
