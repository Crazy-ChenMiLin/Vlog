import fs from 'node:fs'
import { loadConfig, readInstalledDshVersion } from './config.mjs'
import { DshGateway } from './gateway.mjs'

async function main() {
  const config = loadConfig()
  const { version } = readInstalledDshVersion(config.dshInstallDir)
  if (version !== config.expectedDshVersion) {
    throw new Error(`DSH version mismatch: installed=${version}, expected=${config.expectedDshVersion}`)
  }
  if (!fs.existsSync(config.dshCli)) throw new Error(`DSH CLI not found: ${config.dshCli}`)
  if (!fs.existsSync(config.guardPluginPath)) throw new Error(`DSH guard plugin not found: ${config.guardPluginPath}`)
  fs.mkdirSync(config.runtimeRoot, { recursive: true, mode: 0o700 })
  try { fs.chmodSync(config.runtimeRoot, 0o700) } catch {}

  const gateway = new DshGateway(config)
  await gateway.start()
  console.log(`zhiguang-dsh-gateway listening on ${gateway.address}`)
  console.log(`original DSH ${version}; auth upstream ${config.authBaseUrl}; model mode ${config.modelMode}`)
  if (config.publicOrigin) console.log(`public origin ${config.publicOrigin}`)

  let stopping = false
  const shutdown = async signal => {
    if (stopping) return
    stopping = true
    console.log(`shutting down (${signal})`)
    try { await gateway.close() } catch (error) { console.error(`shutdown error: ${error instanceof Error ? error.message : String(error)}`) }
    process.exit(0)
  }
  process.on('SIGTERM', () => { void shutdown('SIGTERM') })
  process.on('SIGINT', () => { void shutdown('SIGINT') })
}

main().catch(error => {
  console.error(`zhiguang-dsh-gateway failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
