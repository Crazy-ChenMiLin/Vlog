// Local, mock-only preview. Runs this checkout's site and its pinned native DSH gateway.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { readInstalledDshVersion } from '../src/config.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const installDir = process.env.DSH_INSTALL_DIR
if (!installDir || readInstalledDshVersion(path.resolve(installDir)).version !== '0.3.0-rc.5') {
  throw new Error('Set DSH_INSTALL_DIR to the pinned DSH 0.3.0-rc.5 installation')
}
const store = path.join(root, 'trash')
await fs.mkdir(store, { recursive: true })
const scratch = await fs.mkdtemp(path.join(store, 'native-site-preview-'))
const origin = 'http://127.0.0.1:15173'
const gateway = 'http://127.0.0.1:18089'
const auth = 'http://127.0.0.1:18090'
const children = []
const env = {
  ...process.env, TMP: scratch, TEMP: scratch, TMPDIR: scratch, DSH_INSTALL_DIR: path.resolve(installDir),
  DSH_EXPECTED_VERSION: '0.3.0-rc.5', GATEWAY_HOST: '127.0.0.1', GATEWAY_PUBLIC_ORIGIN: '',
  GATEWAY_PORT: '18089', AUTH_SIM_PORT: '18090', ACCEPTANCE_LOCAL_SITE_ORIGIN: origin, ACCEPTANCE_ROOT: scratch,
  VITE_NATIVE_DSH_ENTRY_ENABLED: 'true', ZG_LOCAL_DSH_PROXY_TARGET: gateway, VITE_DEV_PROXY_TARGET: auth,
}
const run = (script, args, cwd) => {
  const child = spawn(process.execPath, [script, ...args], { env, cwd, stdio: 'inherit' })
  const closed = new Promise(resolve => child.once('close', resolve))
  const failed = new Promise((_, reject) => {
    child.once('error', reject)
    child.once('exit', code => reject(new Error(`Preview process exited (${code})`)))
  })
  // A startup failure is handled by the shared race below.
  failed.catch(() => {})
  children.push({ child, closed, failed })
}
const ready = async url => {
  for (let i = 0; i < 100; i++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => null)
    if (response?.ok) return
    await delay(200)
  }
  throw new Error('Local preview did not become ready')
}
let stop
const stopped = new Promise(resolve => { stop = resolve })
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
try {
  run(fileURLToPath(new URL('start-acceptance.mjs', import.meta.url)), [], root)
  const frontend = path.join(root, 'zhiguang_fe')
  run(path.join(frontend, 'node_modules', 'vite', 'bin', 'vite.js'), ['--port', '15173'], frontend)
  const failure = children.map(entry => entry.failed)
  await Promise.race([Promise.all([ready(`${gateway}/native-dsh/healthz`), ready(`${origin}/my-agent`)]), ...failure])
  console.log(`Mock-only preview: ${origin}/my-agent`)
  console.log(`Fixture credentials file (not logged): ${path.join(scratch, 'acceptance.json')}`)
  await Promise.race([stopped, ...failure])
} finally {
  for (const { child } of [...children].reverse()) child.kill('SIGTERM')
  await Promise.race([Promise.all(children.map(entry => entry.closed)), delay(7000, undefined, { ref: false })])
  for (const { child } of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  await fs.rm(path.join(scratch, 'acceptance.json'), { force: true })
}
