#!/usr/bin/env node
// Starts the isolated acceptance gateway with test-only Zhiguang auth fixtures and the
// built-in deterministic Messages-compatible model. Never use this script with production data.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { loadConfig, readInstalledDshVersion } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'
import { accountKeyFor } from '../src/accounts.mjs'
import { createZhiguangAuthSimulator } from '../test/fixtures/mock-zhiguang-auth.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = process.env.ACCEPTANCE_ROOT || '/tmp/zhiguang-dsh-acceptance'
const installDir = process.env.DSH_INSTALL_DIR || '/usr/local/lib/node_modules/@deepseek-ai/dsh'
const expectedDshVersion = process.env.DSH_EXPECTED_VERSION || '0.3.0-rc.5'
const gatewayHost = process.env.GATEWAY_HOST || '127.0.0.1'
const gatewayPort = Number(process.env.GATEWAY_PORT || '18080')
const authPort = Number(process.env.AUTH_SIM_PORT || '18081')
const publicOrigin = process.env.GATEWAY_PUBLIC_ORIGIN || ''
const localSiteOrigin = process.env.ACCEPTANCE_LOCAL_SITE_ORIGIN || ''
const guardPluginPath = process.env.GUARD_PLUGIN_PATH || path.join(here, '..', 'dsh', 'account-guard.mjs')

if (!Number.isSafeInteger(gatewayPort) || gatewayPort <= 0 || gatewayPort > 65535) throw new Error('GATEWAY_PORT is invalid')
if (!Number.isSafeInteger(authPort) || authPort <= 0 || authPort > 65535) throw new Error('AUTH_SIM_PORT is invalid')
if (gatewayPort === authPort) throw new Error('GATEWAY_PORT and AUTH_SIM_PORT must differ')
if (!fs.existsSync(guardPluginPath)) throw new Error(`guard plugin not found: ${guardPluginPath}`)

const { version } = readInstalledDshVersion(installDir)
if (version !== expectedDshVersion) throw new Error(`DSH version mismatch: installed=${version}, expected=${expectedDshVersion}`)

const password = prefix => `${prefix}-${randomBytes(16).toString('hex')}`
const accounts = [
  { identifierType: 'EMAIL', identifier: 'alice@acceptance.test', password: password('A'), user: { id: 1001, nickname: '验收用户A', role: 'USER', email: 'alice@acceptance.test' } },
  { identifierType: 'EMAIL', identifier: 'bob@acceptance.test', password: password('B'), user: { id: 1002, nickname: '验收用户B', role: 'USER', email: 'bob@acceptance.test' } },
  { identifierType: 'EMAIL', identifier: 'admin@acceptance.test', password: password('M'), user: { id: 9001, nickname: '验收管理员', role: 'ADMIN', email: 'admin@acceptance.test' } },
]

fs.mkdirSync(root, { recursive: true, mode: 0o700 })
try { fs.chmodSync(root, 0o700) } catch {}

const sim = createZhiguangAuthSimulator({ accounts, port: authPort })
await sim.start()

const config = loadConfig({}, {
  host: gatewayHost,
  port: gatewayPort,
  publicOrigin,
  localSiteOrigin,
  mountPath: localSiteOrigin ? '/native-dsh' : '',
  allowAccessTokenExchange: Boolean(localSiteOrigin),
  authBaseUrl: sim.url,
  runtimeRoot: path.join(root, 'runtime'),
  dshInstallDir: installDir,
  dshCli: path.join(installDir, 'lib', 'bin.js'),
  expectedDshVersion: version,
  guardPluginPath,
  sessionTtlMs: 8 * 60 * 60 * 1000,
  adminRecheckMs: 60_000,
  accountStartupTimeoutMs: 60_000,
  authTimeoutMs: 10_000,
  modelMode: 'mock',
  allowFixtureAdminOwnerView: true,
})

const gateway = new DshGateway(config, { logger: (level, message) => console.log(`[${level}] ${message}`) })
await gateway.start()

const localUrl = `http://127.0.0.1:${gateway.port}`
const accessUrl = publicOrigin || localUrl
const metadata = {
  startedAt: new Date().toISOString(),
  isolatedAcceptanceOnly: true,
  authMode: 'test-only local Zhiguang auth contract simulator',
  modelMode: 'test-only deterministic Messages-compatible mock',
  localUrl,
  accessUrl,
  publicOrigin: publicOrigin || null,
  dshVersion: version,
  dshInstallDir: installDir,
  runtimeRoot: config.runtimeRoot,
  accounts: accounts.map(account => ({
    key: accountKeyFor(account.user.id),
    identifierType: account.identifierType,
    identifier: account.identifier,
    password: account.password,
    nickname: account.user.nickname,
    role: account.user.role,
  })),
}
const metadataPath = path.join(root, 'acceptance.json')
fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), { mode: 0o600 })
console.log('ISOLATED ACCEPTANCE ONLY: local auth simulator + mock model; do not use with production data')
console.log(`original DSH ${version}; access=${accessUrl}; credentialsFile=${metadataPath}`)

let stopping = false
const shutdown = async signal => {
  if (stopping) return
  stopping = true
  console.log(`shutting down (${signal})`)
  try { await gateway.close() } catch (error) { console.error(error instanceof Error ? error.message : String(error)) }
  try { await sim.close() } catch {}
  process.exit(0)
}
process.on('SIGTERM', () => { void shutdown('SIGTERM') })
process.on('SIGINT', () => { void shutdown('SIGINT') })
