// Local, disposable, fixed-version DSH probe; never uses a site or model token.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, readInstalledDshVersion } from '../src/config.mjs'
import { DshInstance } from '../src/dsh-instance.mjs'
import { MockModelServer } from '../src/mock-model.mjs'
import { createRuntimeManifestPublisher } from '../src/runtime-manifest-publisher.mjs'
import { openTenantRelay } from '../src/tenant-relay.mjs'

if (process.platform !== 'linux' || process.getuid() === 0 || !path.isAbsolute(process.env.DSH_INSTALL_DIR ?? '')) {
  throw new Error('Expected a non-root Linux smoke runner with an explicit DSH_INSTALL_DIR')
}
const scratch = fileURLToPath(new URL('../../trash/', import.meta.url))
await fs.mkdir(scratch, { recursive: true })
const root = await fs.mkdtemp(path.join(scratch, 'rt-'))
const key = 'u918'
const socketRoot = path.join(root, 's')
const directory = path.join(socketRoot, key)
const file = path.join(root, 'tenants.json')
const web = path.join(directory, 'web.sock')
const model = new MockModelServer()
let closeRelay, instance
try {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  await fs.writeFile(file, '[]\n', { mode: 0o600 })
  const config = loadConfig({}, { dshInstallDir: process.env.DSH_INSTALL_DIR, runtimeRoot: path.join(root, 'data'), accountStartupTimeoutMs: 60_000 })
  const { version } = readInstalledDshVersion(config.dshInstallDir)
  assert.equal(version, config.expectedDshVersion)
  config.viewerHostFixture = { pluginPath: fileURLToPath(new URL('../dsh/admin-view-host.mjs', import.meta.url)), controlSocket: path.join(directory, 'view.sock') }
  await model.start()
  instance = new DshInstance({ config, account: { key, nickname: 'Synthetic fixture' }, model, gatewayOrigin: 'http://127.0.0.1:18080' })
  await instance.ensureStarted()
  closeRelay = await openTenantRelay(instance, web)
  await fs.writeFile(path.join(directory, 'owner.cookie'), `${instance.cookie}\n`, { mode: 0o600, flag: 'wx' })
  const publisher = createRuntimeManifestPublisher({ file, socketRoot, maxTenants: 1 })
  assert.equal(await publisher.isRegistered(key), false)
  assert.equal(await publisher.publish(key), 'published')
  assert.equal(await publisher.isRegistered(key), true)
  assert.equal(await publisher.publish(key), 'registered')
  console.log(`Native DSH ${version}: Unix owner read, non-owner viewer read, lease revocation and atomic registration (synthetic only)`)
} finally {
  try { await closeRelay?.() } finally {
    try { await instance?.stop() } finally {
      try { await model.close() } finally { await fs.rm(root, { recursive: true, force: true }) }
    }
  }
}
