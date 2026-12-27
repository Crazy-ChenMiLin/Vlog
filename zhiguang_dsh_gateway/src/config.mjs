import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_INSTALL_DIR = '/usr/local/lib/node_modules/@deepseek-ai/dsh'
const PACKAGE_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

function positiveInt(value, fallback, name) {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`)
  return parsed
}

export function loadConfig(env = process.env, overrides = {}) {
  const installDir = overrides.dshInstallDir ?? env.DSH_INSTALL_DIR ?? DEFAULT_INSTALL_DIR
  const cli = overrides.dshCli ?? env.DSH_CLI_PATH ?? path.join(installDir, 'lib', 'bin.js')
  const expectedDshVersion = overrides.expectedDshVersion ?? env.DSH_EXPECTED_VERSION ?? '0.3.0-rc.5'
  const config = {
    host: overrides.host ?? env.GATEWAY_HOST ?? '127.0.0.1',
    port: overrides.port ?? positiveInt(env.GATEWAY_PORT, 18080, 'GATEWAY_PORT'),
    publicOrigin: overrides.publicOrigin ?? env.GATEWAY_PUBLIC_ORIGIN ?? '',
    authBaseUrl: (overrides.authBaseUrl ?? env.ZHIGUANG_AUTH_BASE_URL ?? 'http://127.0.0.1:18081').replace(/\/+$/u, ''),
    runtimeRoot: overrides.runtimeRoot ?? env.ZHIGUANG_DSH_RUNTIME_ROOT ?? '/tmp/zhiguang-dsh-gateway',
    dshNode: overrides.dshNode ?? env.DSH_NODE_EXECUTABLE ?? process.execPath,
    dshInstallDir: installDir,
    dshCli: cli,
    expectedDshVersion,
    guardPluginPath: overrides.guardPluginPath ?? path.join(PACKAGE_DIR, 'dsh', 'account-guard.mjs'),
    sessionTtlMs: overrides.sessionTtlMs ?? positiveInt(env.GATEWAY_SESSION_TTL_MS, 8 * 60 * 60 * 1000, 'GATEWAY_SESSION_TTL_MS'),
    adminRecheckMs: overrides.adminRecheckMs ?? positiveInt(env.GATEWAY_ADMIN_RECHECK_MS, 60_000, 'GATEWAY_ADMIN_RECHECK_MS'),
    accountStartupTimeoutMs: overrides.accountStartupTimeoutMs ?? positiveInt(env.GATEWAY_ACCOUNT_START_TIMEOUT_MS, 30_000, 'GATEWAY_ACCOUNT_START_TIMEOUT_MS'),
    maxInstances: overrides.maxInstances ?? positiveInt(env.GATEWAY_MAX_INSTANCES, 3, 'GATEWAY_MAX_INSTANCES'),
    authTimeoutMs: overrides.authTimeoutMs ?? positiveInt(env.GATEWAY_AUTH_TIMEOUT_MS, 10_000, 'GATEWAY_AUTH_TIMEOUT_MS'),
    modelMode: overrides.modelMode ?? env.GATEWAY_MODEL_MODE ?? 'mock',
    // Only the isolated fixture launcher may opt in; never via an environment variable.
    allowFixtureAdminOwnerView: overrides.allowFixtureAdminOwnerView === true,
    // Enabled only by a trusted deployment that supplies an audited same-origin entrypoint.
    allowAccessTokenExchange: overrides.allowAccessTokenExchange === true,
    provisionedSite: overrides.provisionedSite === true,
    releaseRevision: overrides.releaseRevision,
    mountPath: overrides.mountPath ?? '',
    localSiteOrigin: overrides.localSiteOrigin ?? '',
  }
  if (!Number.isSafeInteger(config.maxInstances) || config.maxInstances < 1 || config.maxInstances > 16) {
    throw new Error('GATEWAY_MAX_INSTANCES must be between 1 and 16')
  }
  if (config.modelMode !== (config.provisionedSite ? 'external-runtime' : 'mock')) throw new Error('GATEWAY_MODEL_MODE does not match the gateway startup mode')
  if (!['', '/native-dsh'].includes(config.mountPath)) throw new Error('Invalid native DSH mount path')
  if (config.provisionedSite) {
    const url = new URL(config.publicOrigin)
    if (url.origin !== config.publicOrigin || url.protocol !== 'https:' || config.mountPath !== '/native-dsh'
      || config.localSiteOrigin || config.allowFixtureAdminOwnerView || !config.allowAccessTokenExchange) {
      throw new Error('Provisioned DSH requires an exact HTTPS site origin and isolated tenant routing')
    }
  } else if (config.publicOrigin) throw new Error('This acceptance build cannot use a public origin')
  if (config.localSiteOrigin) {
    const url = new URL(config.localSiteOrigin)
    if (url.origin !== config.localSiteOrigin || url.protocol !== 'http:' || url.hostname !== '127.0.0.1') {
      throw new Error('The local acceptance site origin must be exact loopback HTTP')
    }
  }
  if (config.host !== '127.0.0.1') throw new Error('This acceptance build must bind only to 127.0.0.1')
  return config
}

export function readInstalledDshVersion(installDir) {
  const manifestPath = path.join(installDir, 'package.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.name !== '@deepseek-ai/dsh') throw new Error('DSH installation manifest name mismatch')
  return { manifestPath, version: manifest.version, manifest }
}
