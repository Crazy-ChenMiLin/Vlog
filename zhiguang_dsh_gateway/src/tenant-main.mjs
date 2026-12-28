// One pinned DSH runtime per dedicated Linux container; never run on the shared host.
import fs from 'node:fs/promises'
import path from 'node:path'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { loadConfig, readInstalledDshVersion } from './config.mjs'
import { DshInstance } from './dsh-instance.mjs'
import { openTenantRelay } from './tenant-relay.mjs'
import { tenantModelSelection } from './tenant-model.mjs'

const { ZG_DSH_TENANT_KEY: key, ZG_DSH_SITE_ORIGIN: origin, DSH_INSTALL_DIR, ZG_DSH_MODEL_URL, ZG_DSH_MODEL_KEY_FILE, ZG_DSH_MODEL_ID } = process.env
const tenantModel = tenantModelSelection(ZG_DSH_MODEL_ID)
if (process.platform !== 'linux' || process.getuid() === 0 || !/^u[1-9][0-9]{0,18}$/u.test(key ?? '') || !DSH_INSTALL_DIR) {
  throw new Error('Expected one pinned, non-root Linux tenant container')
}
const site = new URL(origin)
const modelUrl = new URL(ZG_DSH_MODEL_URL)
if (site.protocol !== 'https:' || site.origin !== origin || modelUrl.protocol !== 'https:' || modelUrl.username || modelUrl.password || modelUrl.search || modelUrl.hash) {
  throw new Error('Expected exact HTTPS site origin and HTTPS model endpoint')
}
if (ZG_DSH_MODEL_KEY_FILE !== '/run/secrets/model-key') throw new Error('Expected mounted tenant-specific model secret')
const secretStat = await fs.lstat(ZG_DSH_MODEL_KEY_FILE)
if (!secretStat.isFile() || (secretStat.mode & 0o077) || secretStat.size > 4096) throw new Error('Invalid private model secret mount')
const modelKey = (await fs.readFile(ZG_DSH_MODEL_KEY_FILE, 'utf8')).trim()
if (!/^[!-~]{1,4096}$/u.test(modelKey)) throw new Error('Invalid model secret')
const root = '/tenant/state'
const socketRoot = '/tenant/sockets'
for (const dir of [root, socketRoot]) {
  const stat = await fs.lstat(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error('Tenant needs owner-only dedicated mounts')
}
const config = loadConfig({}, { dshInstallDir: DSH_INSTALL_DIR, runtimeRoot: root, accountStartupTimeoutMs: 60_000 })
if (readInstalledDshVersion(config.dshInstallDir).version !== config.expectedDshVersion) throw new Error('Unexpected DSH version')
config.tenantDefaultModel = tenantModel.model
if (process.env.ZG_DSH_TENANT_BRANDING === 'true') {
  // The operator mounts the versioned package read-only. Never resolve code from a workspace.
  const brandDir = '/opt/zg-tenant-brand'
  const dir = await fs.lstat(brandDir)
  if (!dir.isDirectory() || dir.uid !== 0 || (dir.mode & 0o022)) throw new Error('Invalid operator-managed tenant branding directory')
  config.tenantBrandPlugin = path.join(brandDir, 'index.js')
  for (const name of ['index.js', 'client.js', 'package.json']) {
    const asset = await fs.lstat(path.join(brandDir, name))
    if (!asset.isFile() || asset.uid !== 0 || (asset.mode & 0o022)) throw new Error('Invalid operator-managed tenant branding asset')
  }
}
config.viewerHostFixture = {
  pluginPath: fileURLToPath(new URL('../dsh/admin-view-host.mjs', import.meta.url)),
  controlSocket: path.join(socketRoot, 'view.sock'),
}
const webSocket = path.join(socketRoot, 'web.sock')
const ownerCookie = path.join(socketRoot, 'owner.cookie')
const instance = new DshInstance({ config, account: { key, nickname: key }, gatewayOrigin: `${origin}/native-dsh`,
  model: { baseUrl: modelUrl.href.replace(/\/$/u, ''), registerAccount: () => modelKey },
})
let closeRelay
let publishedCookie = false
let stopping = false
const stopped = new Promise(resolve => {
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stopping = true; resolve() })
})
try {
  await instance.ensureStarted()
  if (stopping) process.exitCode = 1
  else {
    const viewer = await fs.lstat(config.viewerHostFixture.controlSocket)
    if (!viewer.isSocket()) throw new Error('Read-only viewer control did not start')
    closeRelay = await openTenantRelay(instance, webSocket)
    await fs.writeFile(ownerCookie, `${instance.cookie}\n`, { mode: 0o600, flag: 'wx' })
    publishedCookie = true
    console.log(`Isolated native DSH tenant ready: ${key}`)
    const exited = once(instance.child, 'exit').then(() => { if (!stopping) throw new Error('DSH tenant exited') })
    if (instance.child.exitCode !== null || instance.child.signalCode !== null) throw new Error('DSH tenant exited before readiness')
    await Promise.race([stopped, exited])
  }
} finally {
  try { await closeRelay?.() } finally { await instance.stop() }
  if (publishedCookie) await fs.rm(ownerCookie, { force: true })
}
