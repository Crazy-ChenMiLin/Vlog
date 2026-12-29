// Local-only end-to-end test: two real pinned DSH processes, synthetic identities
// and model. Does not run Docker, access the public site or start a browser.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, readInstalledDshVersion } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'
import { DshInstance } from '../src/dsh-instance.mjs'
import { MockModelServer } from '../src/mock-model.mjs'
import { loadProvisionedInstances } from '../src/provisioned-instances.mjs'
import { createTenantInventory } from '../src/tenant-inventory.mjs'
import { createTenantAdmission } from '../src/tenant-admission.mjs'
import { createRuntimeManifestPublisher } from '../src/runtime-manifest-publisher.mjs'
import { connectPrivateProvisioner } from '../src/private-provisioner-client.mjs'
import { openProvisionerService } from '../src/provisioner-service.mjs'
import { openTenantRelay } from '../src/tenant-relay.mjs'
import { proxyRequest } from '../test/fixtures/loopback-proxy-request.mjs'

if (process.platform !== 'linux' || process.getuid() === 0 || !path.isAbsolute(process.env.DSH_INSTALL_DIR ?? '')) {
  throw new Error('Expected non-root Linux and an explicit pinned DSH installation')
}
const scratch = fileURLToPath(new URL('../../trash/', import.meta.url))
await fs.mkdir(scratch, { recursive: true })
const root = await fs.mkdtemp(path.join(scratch, 'e2-'))
const socketRoot = path.join(root, 's')
const file = path.join(root, 'tenants.json')
const spool = path.join(root, 'p')
const queue = path.join(root, 'q')
const socketPath = path.join(queue, 'ensure.sock')
const origin = 'https://dynamic-fixture.invalid'
const model = new MockModelServer()
const runtimes = []
let service, gateway, unblock
const gate = new Promise(resolve => { unblock = resolve })
const opts = { allowEmpty: true, socketRoot }

async function launch(key) {
  const directory = path.join(socketRoot, key)
  const controlSocket = path.join(directory, 'view.sock')
  const web = path.join(directory, 'web.sock')
  await fs.mkdir(directory, { mode: 0o700 })
  const config = loadConfig({}, { dshInstallDir: process.env.DSH_INSTALL_DIR, runtimeRoot: path.join(root, `data-${key}`), accountStartupTimeoutMs: 60_000 })
  assert.equal(readInstalledDshVersion(config.dshInstallDir).version, config.expectedDshVersion)
  config.viewerHostFixture = { pluginPath: fileURLToPath(new URL('../dsh/admin-view-host.mjs', import.meta.url)), controlSocket }
  const instance = new DshInstance({ config, account: { key, nickname: `Synthetic ${key}` }, model, gatewayOrigin: `${origin}/native-dsh` })
  const running = { instance }
  runtimes.push(running)
  await instance.ensureStarted()
  running.closeRelay = await openTenantRelay(instance, web)
  await fs.writeFile(path.join(directory, 'owner.cookie'), `${instance.cookie}\n`, { mode: 0o600, flag: 'wx' })
}

try {
  await Promise.all([socketRoot, spool, queue].map(dir => fs.mkdir(dir, { mode: 0o700 })))
  await fs.writeFile(file, '[]\n', { mode: 0o600 })
  await model.start()
  const publisher = createRuntimeManifestPublisher({ file, socketRoot, maxTenants: 2 })
  await launch('u41') // Stand-in for a pre-existing pilot without touching production.
  await publisher.publish('u41')
  const inventory = await createTenantInventory({ load: () => loadProvisionedInstances(file, opts) })
  const provision = await connectPrivateProvisioner(socketPath, inventory.reload, { tolerateMissingSocket: true })
  const config = loadConfig({}, { port: 0, provisionedSite: true, publicOrigin: origin, mountPath: '/native-dsh', allowAccessTokenExchange: true, modelMode: 'external-runtime' })
  gateway = new DshGateway(config, {
    instanceManager: inventory.instances, adminViewIssuer: inventory.viewer, tenantAdmission: createTenantAdmission({ provision }),
    model: { registerAccount() { throw new Error('Gateway is not a runtime') }, statsFor: () => ({ modelCalls: '—' }) },
    logger() {}, authClient: { async me(credential) {
      const id = /^fixture-(41|42|43|44|99)$/u.exec(credential)?.[1]
      if (!id) throw Object.assign(new Error('Synthetic unknown identity'), { status: 401 })
      return { id, role: id === '99' ? 'ADMIN' : 'USER' }
    } },
  })
  await gateway.start()
  const request = (route, init) => proxyRequest(`${gateway.address}/native-dsh${route}`, origin, { ...init, signal: AbortSignal.timeout(12_000) })
  const exchange = id => request('/auth/exchange', { method: 'POST', headers: { Origin: origin, Accept: 'application/json', Authorization: `Bearer fixture-${id}` } })
  async function login(id, route) {
    const reply = await exchange(id)
    assert.equal(reply.status, 200)
    assert.deepEqual(await reply.json(), { location: route })
    const cookie = reply.headers.getSetCookie()[0]
    assert.ok(cookie?.startsWith('zg_dsh_sid=') && cookie.includes('; Secure'))
    return cookie.split(';')[0]
  }
  const get = (route, cookie) => request(route, { headers: { Cookie: cookie } })
  const pilot = await login(41, '/accounts/u41/')
  const admin = await login(99, '/admin')
  assert.equal((await exchange(42)).status, 503, 'new admissions cannot proceed before the private service starts')
  assert.equal((await get('/accounts/u41/', pilot)).status, 200)
  assert.equal((await get('/admin/view/u42/', admin)).status, 404)

  let publishNew
  const registered = new Promise((resolve, reject) => { publishNew = { resolve, reject } })
  void registered.catch(() => {})
  service = await openProvisionerService({ lockFile: path.join(root, '.lock'), socketPath, spool, maxPending: 1, pollMs: 10,
    runtime: { isReady: publisher.isRegistered, canEnqueue: key => key === 'u43' ? 'unapproved' : true, async ensureRuntime(key, signal) {
      try {
        await gate
        signal.throwIfAborted()
        await launch(key)
        await publisher.publish(key, signal)
        publishNew.resolve()
      } catch (error) { publishNew.reject(error); throw error }
    } },
  })
  const pending = await exchange(42)
  assert.equal(pending.status, 202)
  assert.deepEqual(await pending.json(), { error: 'tenant_provisioning' })
  assert.equal(pending.headers.get('set-cookie'), null)
  const fallback = await exchange(43)
  assert.equal(fallback.status, 403)
  assert.deepEqual(await fallback.json(), { error: 'account_not_provisioned' })
  assert.equal(fallback.headers.get('set-cookie'), null)
  const capacity = await exchange(44)
  assert.equal(capacity.status, 503)
  assert.deepEqual(await capacity.json(), { error: 'tenant_provisioning_capacity' })
  assert.deepEqual(await fs.readdir(spool), ['u42.pending'])
  unblock()
  const deadline = AbortSignal.timeout(105_000)
  await new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Synthetic runtime registration timed out'))
    deadline.addEventListener('abort', abort, { once: true })
    void registered.then(resolve, reject).finally(() => deadline.removeEventListener('abort', abort))
  })
  assert.equal(inventory.instances.has('u42'), false, 'append must be validated on reload before access')
  const newcomer = await login(42, '/accounts/u42/')
  assert.equal(inventory.instances.has('u42'), true)
  assert.match(await (await get('/accounts/u42/', newcomer)).text(), /<title>DeepSeek Harness<\/title>/u)
  assert.equal((await get('/accounts/u42/', pilot)).status, 403)
  assert.equal((await get('/accounts/u41/', newcomer)).status, 403)
  assert.equal((await get('/accounts/u42/', admin)).status, 403)
  assert.equal((await get('/admin/view/u42/', newcomer)).status, 403)
  const viewer = '/admin/view/u42'
  const view = await get(`${viewer}/`, admin)
  assert.equal(view.status, 200)
  const baseline = (await view.text()).match(/globalThis\["__DSH_REMOTE_ACCESS__"\]\s*=\s*(\{[^<]+\})\s*<\/script>/u)?.[1]
  assert.equal(JSON.parse(baseline).owner, false)
  const rpc = async (method, args) => {
    const res = await request(`${viewer}/api/${method}`, { method: 'POST', headers: { Origin: origin, Cookie: admin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'local-dynamic-check', method, payload: { args } }),
    })
    assert.equal(res.status, 200)
    return (await res.json()).result
  }
  const before = await rpc('session/list', { _request: {} })
  assert.equal(before.ok, true)
  const create = await rpc('session/create', { request: {} })
  assert.equal(create.ok, false)
  assert.equal(create.error?.code, 'remote-access/denied')
  assert.deepEqual(await rpc('session/list', { _request: {} }), before)

  await service.close(); service = undefined
  assert.equal((await get('/accounts/u41/', pilot)).status, 200, 'first gateway session survived runtime publication and provisioner shutdown')
  assert.equal((await get('/accounts/u42/', newcomer)).status, 200)
  console.log('Synthetic dynamic site: 202 to owner route without gateway restart, both account directions denied, administrator read/write boundary, original session survived')
} finally {
  unblock()
  const first = await Promise.allSettled([service?.close(), gateway?.close()])
  const relays = await Promise.allSettled(runtimes.map(run => run.closeRelay?.()))
  const stopped = await Promise.allSettled(runtimes.map(run => run.instance.stop()))
  try { await model.close() } finally { await fs.rm(root, { recursive: true, force: true }) }
  if ([...first, ...relays, ...stopped].some(result => result.status === 'rejected')) throw new Error('Synthetic dynamic test cleanup failed')
}
