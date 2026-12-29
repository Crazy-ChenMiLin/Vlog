// Dedicated Linux site gateway. Existing standalone/test startup is unchanged.
import fs from 'node:fs/promises'
import path from 'node:path'
import { loadConfig } from './config.mjs'
import { DshGateway } from './gateway.mjs'
import { loadProvisionedInstances } from './provisioned-instances.mjs'
import { createTenantInventory } from './tenant-inventory.mjs'
import { createTenantAdmission } from './tenant-admission.mjs'
import { connectPrivateProvisioner } from './private-provisioner-client.mjs'

const { ZG_NATIVE_SITE_ORIGIN, ZG_NATIVE_TENANT_MANIFEST, ZHIGUANG_DSH_RUNTIME_ROOT, ZHIGUANG_AUTH_BASE_URL } = process.env
const socket = process.env.ZG_NATIVE_PROVISIONER_SOCKET
const loopbackPort = process.env.ZG_NATIVE_DYNAMIC_LOOPBACK_PORT
if (process.platform !== 'linux' || !ZG_NATIVE_SITE_ORIGIN || !ZHIGUANG_AUTH_BASE_URL
  || !path.isAbsolute(ZHIGUANG_DSH_RUNTIME_ROOT ?? '') || !path.isAbsolute(ZG_NATIVE_TENANT_MANIFEST ?? '')) {
  throw new Error('Site DSH requires Linux, a site origin, explicit auth upstream, and absolute state/manifest paths')
}
if (loopbackPort !== undefined && (!socket || !/^[1-9][0-9]{3,4}$/u.test(loopbackPort)
    || Number(loopbackPort) < 1024 || Number(loopbackPort) > 65535 || Number(loopbackPort) === 18091)) {
  throw new Error('Dynamic gateway requires an unused, non-pilot loopback port and a private provisioner path')
}
const config = loadConfig({}, {
  publicOrigin: ZG_NATIVE_SITE_ORIGIN, provisionedSite: true, mountPath: '/native-dsh', allowAccessTokenExchange: true,
  port: loopbackPort === undefined ? 18091 : Number(loopbackPort), authBaseUrl: ZHIGUANG_AUTH_BASE_URL, runtimeRoot: ZHIGUANG_DSH_RUNTIME_ROOT,
  modelMode: 'external-runtime',
  releaseRevision: /^[a-f0-9]{40}$/u.test(process.env.ZG_NATIVE_RELEASE_SHA ?? '') ? process.env.ZG_NATIVE_RELEASE_SHA : undefined,
})
await fs.mkdir(config.runtimeRoot, { recursive: true, mode: 0o700 })
const state = await fs.lstat(config.runtimeRoot)
if (!state.isDirectory() || state.uid !== process.getuid() || (state.mode & 0o077)) throw new Error('DSH gateway state must be an owner-only directory')
// An empty inventory is explicit: dark deployment only, never admit ordinary accounts.
const inventory = await createTenantInventory({ load: () => loadProvisionedInstances(ZG_NATIVE_TENANT_MANIFEST, {
  allowEmpty: process.env.ZG_NATIVE_ALLOW_EMPTY === 'true', socketRoot: process.env.ZG_NATIVE_SOCKET_ROOT || '/run/zg',
}) })
const instanceManager = inventory.instances
// A delayed/stopped management service must not disable an existing tenant.
// Directory permissions are still validated; only absence of the socket is tolerated at startup.
const tenantAdmission = socket ? createTenantAdmission({ provision: await connectPrivateProvisioner(socket, inventory.reload, { tolerateMissingSocket: true }) }) : undefined
const gateway = new DshGateway(config, {
  instanceManager, adminViewIssuer: inventory.viewer, tenantAdmission,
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
