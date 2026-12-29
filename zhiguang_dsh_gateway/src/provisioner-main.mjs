// Opt-in management process, not a gateway/tenant entrypoint. An operator owns
// both private input directories and supplies approved plans; this process
// cannot grant a model key, create an egress network or certify disk quotas.
import fs from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { checkTrustedDirectory } from './provisioned-instances.mjs'
import { createLocalDockerRunner, createManagedContainerRuntime } from './managed-container-runtime.mjs'
import { verifyManagedEngine } from './managed-engine-preflight.mjs'
import { createRuntimeManifestPublisher } from './runtime-manifest-publisher.mjs'
import { openProvisionerService } from './provisioner-service.mjs'

function canonical(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || path.normalize(file) !== file || file === '/' || file.endsWith('/') || file.includes('\0')) {
    throw new Error('Expected canonical private management path')
  }
  return file
}

async function readConfiguration(file, { missingIsUnapproved = false } = {}) {
  canonical(file)
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const stat = await checkTrustedDirectory(dir)
    if (dir === path.dirname(file) && (stat.uid !== process.getuid() || (stat.mode & 0o077))) throw new Error('Unsafe private management directory')
    if (dir === '/') break
  }
  let handle
  try { handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) } catch (error) {
    if (missingIsUnapproved && error.code === 'ENOENT') return undefined
    throw error
  }
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.nlink !== 1 || stat.size > 4096) {
      throw new Error('Unsafe private management metadata')
    }
    const buffer = Buffer.alloc(4097)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead > 4096) throw new Error('Private management metadata exceeds limit')
    return JSON.parse(buffer.toString('utf8', 0, bytesRead))
  } finally { await handle.close() }
}

try {
  const checkEngine = process.argv[3] === '--check-engine'
  if (process.platform !== 'linux' || !(process.getuid() > 0) || (checkEngine ? process.argv.length !== 4 : process.argv.length !== 3)) {
    throw new Error('Invalid management invocation')
  }
  process.umask(0o007)
  const config = await readConfiguration(process.argv[2])
  const { manifest, plans, spool, socketPath, roots, engine, maxTenants, maxPending } = config
  const manifestPath = canonical(manifest)
  const lockFile = path.join(path.dirname(manifestPath), '.provisioner.lock')
  const planRoot = canonical(plans)
  const privateDirs = [path.dirname(manifestPath), planRoot, spool, path.dirname(canonical(socketPath)), ...['state', 'sockets', 'secrets', 'reservations', 'code'].map(k => roots[k])]
  if (privateDirs.some((dir, i) => {
    canonical(dir)
    return privateDirs.some((other, j) => i !== j && (dir === other || dir.startsWith(`${other}/`)))
  })) throw new Error('Management directories must be separate')
  if (!Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 128) throw new Error('Invalid management queue capacity')
  const publisher = createRuntimeManifestPublisher({ file: manifestPath, socketRoot: roots.sockets, gatewaySocketRoot: config.gatewaySocketRoot, maxTenants })
  const run = createLocalDockerRunner(engine)
  const runtime = createManagedContainerRuntime({ ...config, publisher, run,
    loadApprovedPlan: key => readConfiguration(path.join(planRoot, `${key}.json`), { missingIsUnapproved: true }),
  })
  if (checkEngine) {
    await verifyManagedEngine({ run, image: config.image })
    console.log('Management engine preflight passed: rootless engine, resource controllers, local pinned image')
  } else {
    const service = await openProvisionerService({ lockFile, socketPath, spool, runtime, maxPending })
    const stop = () => { void service.close().catch(() => {}) }
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
    console.log('Private tenant provisioner listening')
    try { await service.done } finally { process.off('SIGINT', stop); process.off('SIGTERM', stop) }
  }
} catch {
  // Neither inputs nor command output belong in service/CI logs.
  console.error('Private tenant provisioner could not start or continue')
  process.exitCode = 1
}
