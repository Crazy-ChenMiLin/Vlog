// Disposable container fixture. No credentials, mounts or endpoints from production.
import fs from 'node:fs/promises'
import path from 'node:path'
import { openTenantRelay } from '../src/tenant-relay.mjs'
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

if (readInstalledDshVersion(config.dshInstallDir).version !== config.expectedDshVersion) throw new Error('Unexpected native DSH version')
const model = new MockModelServer()
await model.start()
const instance = new DshInstance({ config, model, account: { key, nickname: key }, gatewayOrigin: 'http://127.0.0.1:18080' })
let closeRelay
try {
  await instance.ensureStarted()
  await fs.mkdir(instance.workspace, { recursive: true, mode: 0o700 })
  try { await fs.access(config.viewerHostFixture.controlSocket) } catch {
    const log = await fs.readFile(instance.logPath, 'utf8')
    const indicators = log.split('\n').filter(line => /zhiguang-admin-view-host|viewer control|authorization|plugin.*error/iu.test(line)).slice(-10)
    throw new Error(`Native viewer host not ready: ${indicators.join('\n')}`)
  }
  closeRelay = await openTenantRelay(instance, socketPath)
  await fs.writeFile(path.join(dir, 'owner.cookie'), `${instance.cookie}\n`, { mode: 0o600, flag: 'wx' })
  await fs.writeFile(readyPath, `${key}\n`, { mode: 0o600 })
  await new Promise(resolve => { process.once('SIGTERM', resolve); process.once('SIGINT', resolve) })
} finally {
  await closeRelay?.()
  await instance.stop()
  await model.close()
  await fs.rm(readyPath, { force: true })
}
