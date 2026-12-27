// Test fixture: loopback gateway using the Java test's actual /me HTTP endpoint.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [gatewayDir, authBaseUrl] = process.argv.slice(2)
assert.match(authBaseUrl, /^http:\/\/127\.0\.0\.1:[0-9]+$/u)
const load = file => import(pathToFileURL(path.resolve(gatewayDir, file)))
const { loadConfig } = await load('src/config.mjs')
const { DshGateway } = await load('src/gateway.mjs')
const { AccountRegistry } = await load('src/accounts.mjs')
const runtime = process.env.ZG_TEST_NATIVE_RUNTIME_DIR
const gateway = new DshGateway(loadConfig({}, { port: 0, authBaseUrl, mountPath: '/native-dsh', allowAccessTokenExchange: true,
  ...(runtime ? { dshInstallDir: path.resolve(runtime), runtimeRoot: process.env.ZG_TEST_NATIVE_SCRATCH } : {}),
}), {
  logger: () => {}, registry: new AccountRegistry(),
  ...(!runtime ? { instanceManager: { async stopAll() {}, ensure() { throw new Error('Exchange does not start DSH') } } } : {}),
})
await gateway.start()
console.log(`READY ${gateway.address}`)
process.stdin.resume()
await new Promise(resolve => process.stdin.once('end', resolve))
await gateway.close()
