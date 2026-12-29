import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { checkTrustedDirectory } from './provisioned-instances.mjs'
import { tenantModelSelection } from './tenant-model.mjs'
import { CONTAINER_POLICY_FORMAT, MAX_MEMORY, MAX_NANO_CPUS, MAX_PIDS, TEMP_DIR_OPTIONS, verifyContainerPolicy } from './managed-container-policy.mjs'

const KEY = /^u[1-9][0-9]{0,18}$/u
const OWNER_LABEL = 'xyz.chenmilin.zhiguang.dynamic-spec'
const inspectFormat = `{{.Name}} {{index .Config.Labels "${OWNER_LABEL}"}} {{.State.Status}}`
const exec = promisify(execFile)

const isAbsolute = p => typeof p === 'string' && path.posix.isAbsolute(p) && path.posix.normalize(p) === p && p !== '/'
  && !p.endsWith('/') && !/[\0,"\r\n]/u.test(p)

function requireHttps(value, originOnly = false) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 2048 || /\s/u.test(value)) throw new TypeError('Expected approved HTTPS URL')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (originOnly && value !== url.origin)) {
    throw new TypeError('Expected approved HTTPS URL')
  }
}

async function trustedTree(dir, { privateUid } = {}) {
  for (let cursor = dir; ; cursor = path.dirname(cursor)) {
    const stat = await checkTrustedDirectory(cursor)
    if (cursor === dir && privateUid !== undefined && (stat.uid !== privateUid || (stat.mode & 0o077))) throw new Error('Unsafe managed tenant directory')
    if (cursor === '/') return
  }
}

// Run only on an already authorized management host. Explicit Unix endpoint,
// no shell, no ambient Docker context/Host, no credentials or stderr in logs.
export function createLocalDockerRunner({ executable, socket }) {
  const uid = process.getuid?.()
  if (process.platform !== 'linux' || !(uid > 0) || !isAbsolute(executable) || !isAbsolute(socket) || !socket.endsWith('.sock')) {
    throw new TypeError('Invalid management engine endpoint')
  }
  return async function run(args, signal) {
    try {
      // Root-owned Docker sockets and inherited connection contexts are not
      // accepted. Ownership is a guardrail, not a proof of engine isolation.
      const endpoint = await fs.lstat(socket)
      if (!endpoint.isSocket() || endpoint.uid !== uid || (endpoint.mode & 0o002)) throw new Error('Unsafe engine socket')
      const { stdout } = await exec(executable, ['--host', `unix://${socket}`, ...args], {
        env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C', HOME: '/nonexistent' },
        encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL', maxBuffer: 32_768, signal,
      })
      return stdout.trim()
    } catch { throw new Error('Management container command failed') }
  }
}

// Only the private worker may call this adapter. Plans come from a trusted
// operator/budget controller, not from the gateway or client. It must enforce
// egress filtering, per-tenant quota and scoped key issuance outside Docker.
// `run` may be a local engine or a synthetic runner; the gateway gets neither.
export function createManagedContainerRuntime({ run, loadApprovedPlan, publisher, roots, image, siteOrigin, modelUrl,
  namespace, uid, gid, maxReservations, startupMs, retryMs = 1000 }) {
  if (typeof run !== 'function' || typeof loadApprovedPlan !== 'function' || typeof publisher?.isRegistered !== 'function'
      || typeof publisher?.publish !== 'function' || !/^sha256:[a-f0-9]{64}$/u.test(image ?? '')
      || typeof namespace !== 'string' || !/^zg-dyn-[a-z0-9]{1,20}$/u.test(namespace)
      || ![uid, gid].every(n => Number.isSafeInteger(n) && n > 0 && n < 2 ** 31)
      || uid !== process.getuid?.()
      || !Number.isSafeInteger(maxReservations) || maxReservations < 1 || maxReservations > 128
      || !Number.isSafeInteger(startupMs) || startupMs < 100_000 || startupMs > 300_000
      || !Number.isSafeInteger(retryMs) || retryMs < 10 || retryMs > 5000) throw new TypeError('Invalid managed tenant configuration')
  requireHttps(siteOrigin, true)
  requireHttps(modelUrl)
  const directories = ['state', 'sockets', 'secrets', 'reservations', 'code'].map(k => roots?.[k])
  if (directories.some(dir => !isAbsolute(dir)) || directories.some((dir, i) => directories.some((other, j) => i !== j
      && (other === dir || other.startsWith(`${dir}/`))))) throw new TypeError('Managed tenant roots must be canonical and separate')
  const [stateRoot, socketRoot, secretRoot, reservationRoot, code] = directories
  let current

  async function reservations() {
    await trustedTree(reservationRoot, { privateUid: process.getuid() })
    const used = await fs.readdir(reservationRoot)
    if (used.length > 128 || used.some(name => !KEY.test(name))) throw new Error('Invalid managed tenant reservation inventory')
    for (const name of used) await trustedTree(path.join(reservationRoot, name), { privateUid: process.getuid() })
    return used
  }

  async function reserve(key) {
    const used = await reservations()
    if (used.includes(key)) return
    if (used.length >= maxReservations) throw new Error('Managed tenant reservation capacity reached')
    await fs.mkdir(path.join(reservationRoot, key), { mode: 0o700 })
    // Persist the reservation before invoking the engine. Never drop it when
    // the client aborts: a timed-out Engine request may still have acted.
    const directory = await fs.open(reservationRoot, 'r')
    try { await directory.sync() } finally { await directory.close() }
  }

  async function approved(key, signal) {
    const plan = await loadApprovedPlan(key, signal)
    signal?.throwIfAborted()
    if (plan === undefined) return undefined
    const network = `${namespace}-${key}-egress`
    if (plan?.key !== key || plan.network !== network || plan.diskQuotaEnforced !== true || plan.egressPolicyEnforced !== true
      || plan.scopedModelBudgetEnforced !== true) throw new Error('Missing approved tenant quota, egress or model budget')
    return { network, model: tenantModelSelection(plan.modelId).model }
  }

  async function reconcile(key, outerSignal) {
    outerSignal?.throwIfAborted()
    if (await publisher.isRegistered(key)) return 'registered' // Includes pre-existing pilot bindings.
    const signal = AbortSignal.any([AbortSignal.timeout(startupMs), ...(outerSignal ? [outerSignal] : [])])
    const name = `${namespace}-${key}`
    const plan = await approved(key, signal)
    if (!plan) throw new Error('Tenant plan is no longer approved')
    const { network, model } = plan
    const state = path.join(stateRoot, key)
    const sockets = path.join(socketRoot, key)
    const secret = path.join(secretRoot, `${key}.model-key`)
    for (const dir of [state, sockets]) await trustedTree(dir, { privateUid: uid })
    await trustedTree(secretRoot, { privateUid: uid })
    await trustedTree(code)
    const stat = await fs.lstat(secret)
    if (!stat.isFile() || stat.uid !== uid || (stat.mode & 0o077) || (stat.mode & 0o400) === 0 || stat.nlink !== 1 || stat.size < 1 || stat.size > 4096) {
      throw new Error('Missing approved tenant-specific secret mount')
    }
    await reserve(key)
    signal.throwIfAborted()

    const configuration = [name, image, uid, gid, state, sockets, secret, code, network, siteOrigin, modelUrl, model]
    const mounts = [[code, '/opt/zg-native-dsh', false], [state, '/tenant/state', true], [sockets, '/tenant/sockets', true],
      [secret, '/run/secrets/model-key', false]].map(([source, target, writable]) => ({ source, target, writable }))
    // This is an identity fingerprint, not a secret. Only mount paths enter it.
    const spec = createHash('sha256').update(JSON.stringify(['runtime-v1', ...configuration])).digest('hex')
    const found = await run(['container', 'ls', '--all', '--filter', `name=^/${name}$`, '--format', '{{.Names}}'], signal)
    signal.throwIfAborted()
    if (found && found !== name) throw new Error('Ambiguous managed container identity')
    if (!found) {
      // Socket data is disposable but may belong to an interrupted prior start.
      // Do not delete or overwrite it implicitly, even with a matching account key.
      if ((await fs.readdir(sockets)).length !== 0) throw new Error('Unexpected files in new tenant socket directory')
      const env = (key, value) => ['--env', `${key}=${value}`]
      await run(['container', 'create', '--name', name, '--label', `${OWNER_LABEL}=${spec}`, '--pull', 'never',
        '--init', '--restart', 'no', '--user', `${uid}:${gid}`, '--network', network, '--read-only', '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges:true', '--pids-limit', String(MAX_PIDS), '--memory', String(MAX_MEMORY), '--memory-swap', String(MAX_MEMORY),
        '--cpus', String(MAX_NANO_CPUS / 1e9), '--tmpfs', `/tmp:${TEMP_DIR_OPTIONS}`, '--log-driver', 'local', '--log-opt', 'max-size=10m', '--log-opt', 'max-file=2',
        ...mounts.flatMap(({ source, target, writable }) => ['--mount', `type=bind,source=${source},target=${target}${writable ? '' : ',readonly'}`]),
        ...env('DSH_INSTALL_DIR', '/app/node_modules/@deepseek-ai/dsh'), ...env('ZG_DSH_TENANT_KEY', key), ...env('ZG_DSH_SITE_ORIGIN', siteOrigin),
        ...env('ZG_DSH_MODEL_URL', modelUrl), ...env('ZG_DSH_MODEL_ID', model), ...env('ZG_DSH_MODEL_KEY_FILE', '/run/secrets/model-key'),
        '--workdir', '/opt/zg-native-dsh', '--entrypoint', 'node', image, 'src/tenant-main.mjs'], signal)
    }

    async function status() {
      signal.throwIfAborted()
      const info = await run(['container', 'inspect', '--format', inspectFormat, name], signal)
      const [actualName, stamp, mode, rest] = info.split(' ')
      if (actualName !== `/${name}` || stamp !== spec || rest !== undefined || !['created', 'running', 'exited'].includes(mode)) {
        throw new Error('Managed container does not match its approved runtime spec')
      }
      return mode
    }
    const mode = await status()
    const policy = { image, uid, gid, network, mounts }
    const confirmSettings = async () => verifyContainerPolicy(await run(['container', 'inspect', '--format', CONTAINER_POLICY_FORMAT, name], signal), policy)
    await confirmSettings()
    if (mode !== 'running') {
      if ((await fs.readdir(sockets)).length !== 0) throw new Error('Stopped tenant still has socket artifacts; require operator reconciliation')
      signal.throwIfAborted()
      await run(['container', 'start', name], signal)
    }
    for (;;) {
      signal.throwIfAborted()
      try {
        for (const leaf of ['web.sock', 'view.sock', 'owner.cookie']) await fs.lstat(path.join(sockets, leaf))
        break
      } catch (error) { if (error.code !== 'ENOENT') throw error }
      if (await status() !== 'running') throw new Error('Managed tenant exited before publishing its sockets')
      await delay(retryMs, undefined, { signal })
    }
    if (await status() !== 'running') throw new Error('Managed tenant exited before runtime verification')
    await confirmSettings()
    signal.throwIfAborted()
    return publisher.publish(key, signal)
  }

  return {
    ensureRuntime(key, signal) {
      if (typeof key !== 'string' || !KEY.test(key)) return Promise.reject(new TypeError('Invalid managed tenant key'))
      if (current) return current.key === key ? current.task : Promise.reject(new Error('Another managed tenant startup is active'))
      const task = reconcile(key, signal).finally(() => { current = undefined })
      current = { key, task }
      return task
    },
    isReady: key => publisher.isRegistered(key),
    async canEnqueue(key, pending) {
      if (typeof key !== 'string' || !KEY.test(key) || !Array.isArray(pending) || pending.length > 128
          || pending.some(k => typeof k !== 'string' || !KEY.test(k))) throw new TypeError('Invalid admission inventory')
      // Bounded local metadata lookup in service mode. Distinguish a missing
      // plan from malformed policy or filesystem errors (service unavailable).
      if (!await approved(key)) return 'unapproved'
      // Provisioned reservations are retained. Count the union so a worker
      // reserving an already queued key cannot consume a second capacity slot.
      const used = new Set([...await reservations(), ...pending])
      return used.has(key) || used.size < maxReservations
    },
  }
}
