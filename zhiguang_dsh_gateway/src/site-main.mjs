// Dedicated Linux site gateway. Existing standalone/test startup is unchanged.
import fs from 'node:fs/promises'
import path from 'node:path'
import { loadConfig } from './config.mjs'
import { DshGateway } from './gateway.mjs'
import { loadProvisionedInstances } from './provisioned-instances.mjs'
import { createPrivateAdminViewIssuer } from './private-admin-view-issuer.mjs'

const { ZG_NATIVE_SITE_ORIGIN, ZG_NATIVE_TENANT_MANIFEST, ZHIGUANG_DSH_RUNTIME_ROOT, ZHIGUANG_AUTH_BASE_URL } = process.env
if (process.platform !== 'linux' || !ZG_NATIVE_SITE_ORIGIN || !ZHIGUANG_AUTH_BASE_URL
  || !path.isAbsolute(ZHIGUANG_DSH_RUNTIME_ROOT ?? '') || !path.isAbsolute(ZG_NATIVE_TENANT_MANIFEST ?? '')) {
  throw new Error('Site DSH requires Linux, a site origin, explicit auth upstream, and absolute state/manifest paths')
}
const config = loadConfig({}, {
  publicOrigin: ZG_NATIVE_SITE_ORIGIN, provisionedSite: true, mountPath: '/native-dsh', allowAccessTokenExchange: true,
  port: 18091, authBaseUrl: ZHIGUANG_AUTH_BASE_URL, runtimeRoot: ZHIGUANG_DSH_RUNTIME_ROOT,
  modelMode: 'external-runtime',
  releaseRevision: /^[a-f0-9]{40}$/u.test(process.env.ZG_NATIVE_RELEASE_SHA ?? '') ? process.env.ZG_NATIVE_RELEASE_SHA : undefined,
})
await fs.mkdir(config.runtimeRoot, { recursive: true, mode: 0o700 })
const state = await fs.lstat(config.runtimeRoot)
if (!state.isDirectory() || state.uid !== process.getuid() || (state.mode & 0o077)) throw new Error('DSH gateway state must be an owner-only directory')
// An empty inventory is explicit: dark deployment only, never admit ordinary accounts.
const instanceManager = await loadProvisionedInstances(ZG_NATIVE_TENANT_MANIFEST, { allowEmpty: process.env.ZG_NATIVE_ALLOW_EMPTY === 'true', socketRoot: process.env.ZG_NATIVE_SOCKET_ROOT || '/run/zg' })
const gateway = new DshGateway(config, {
  instanceManager, adminViewIssuer: createPrivateAdminViewIssuer(instanceManager.viewerEndpoints),
  model: { registerAccount() { throw new Error('Model must run in the isolated tenant') }, statsFor() { return { modelCalls: '—' } } },
})
await gateway.start()
console.log(`Provisioned DSH gateway ready on ${gateway.address}; ${instanceManager.keys().length} tenants configured`)
let closing = false
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (closing) return
  closing = true
  void gateway.close().catch(() => { process.exitCode = 1 })
})
