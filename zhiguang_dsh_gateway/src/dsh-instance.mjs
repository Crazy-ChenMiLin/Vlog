import { spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { tenantModelOverlay } from './tenant-model.mjs'

const DISABLED_PLUGIN_IDS = [
  'tool-plugin-manager',
  'plugin-inventory',
  'plugin-recommendations',
  'client-ui-plugin-recommendations',
  'ui-plugin-manager',
  'terminal-controller',
  'ui-sidebar-terminal',
  'ui-settings-shell',
  'directory-picker',
  'ui-directory-picker-browse',
  'ui-directory-picker-native',
  'mcp-manager',
  'mcp-account',
  'mcp-resources',
  'tool-bash',
  'tool-web',
]

function redact(text) {
  return String(text).replace(/([?&]token=)[^\s&]+/gu, '$1<redacted>')
}

function allocateLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(error => (error ? reject(error) : resolve(port)))
    })
  })
}

function buildOverlay(config, account, workspaceRoot, documentsDirectory) {
  const lines = [
    '- id: workspace-controller',
    '  config:',
    `    documentsDirectory: ${JSON.stringify(documentsDirectory)}`,
  ]
  lines.push(...tenantModelOverlay(config.tenantDefaultModel))
  if (config.tenantBrandPlugin) {
    lines.push('- id: ui-brand-official', '  disabled: true', '- insert:',
      '    - id: zhiguang-user-ui', `      name: ${JSON.stringify(config.tenantBrandPlugin)}`)
  }
  for (const id of DISABLED_PLUGIN_IDS) {
    lines.push(`- id: ${id}`, '  disabled: true')
  }
  lines.push(
    '- insert:',
    '    - id: zhiguang-account-guard',
    `      name: ${JSON.stringify(config.guardPluginPath)}`,
    '      config:',
    `        workspaceRoot: ${JSON.stringify(workspaceRoot)}`,
  )
  if (config.viewerHostFixture) {
    lines.push('- insert:', '    - id: zhiguang-admin-view-host',
      `      name: ${JSON.stringify(config.viewerHostFixture.pluginPath)}`, '      config:',
      `        controlSocket: ${JSON.stringify(config.viewerHostFixture.controlSocket)}`)
  }
  return lines.join('\n') + '\n'
}

export class DshInstance {
  constructor({ config, account, model, gatewayOrigin }) {
    this.config = config
    this.account = account
    this.model = model
    this.gatewayOrigin = gatewayOrigin
    this.key = account.key
    this.root = path.join(config.runtimeRoot, 'accounts', this.key)
    this.home = path.join(this.root, 'home')
    this.dshHome = path.join(this.root, 'dsh-home')
    this.documents = path.join(this.root, 'documents')
    this.workspace = path.join(this.documents, 'deepseek-harness', 'default-workspace')
    this.processCwd = path.join(this.root, 'process-cwd')
    this.temp = path.join(this.root, 'tmp')
    this.overlayPath = path.join(this.root, 'dsh-overlay.yml')
    this.logPath = path.join(this.root, 'dsh.log')
    this.apiKey = model.registerAccount({ accountKey: account.key, label: account.nickname })
    this.port = 0
    this.cookie = ''
    this.child = undefined
    this.status = 'idle'
    this.error = ''
    this.startPromise = undefined
    this.ready = false
    this.stopping = false
    this.logStream = undefined
    this.stderrTail = ''
    this.stdoutTail = ''
  }

  async ensureStarted() {
    if (this.ready) return this
    if (!this.startPromise) {
      this.startPromise = this.#start().finally(() => { this.startPromise = undefined })
    }
    return this.startPromise
  }

  async #start() {
    this.status = 'starting'
    this.error = ''
    this.stopping = false
    await fsp.mkdir(this.root, { recursive: true, mode: 0o700 })
    await fsp.chmod(this.root, 0o700)
    for (const dir of [this.home, this.dshHome, this.documents, this.processCwd, this.temp]) {
      await fsp.mkdir(dir, { recursive: true, mode: 0o700 })
    }
    await fsp.writeFile(
      this.overlayPath,
      buildOverlay(this.config, this.account, this.workspace, this.documents),
      { mode: 0o600 },
    )
    this.port = await allocateLoopbackPort()
    const publicUrl = `${this.gatewayOrigin.replace(/\/+$/u, '')}/accounts/${this.key}/`
    const env = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      LANG: process.env.LANG ?? 'C.UTF-8',
      TZ: process.env.TZ ?? 'Asia/Shanghai',
      HOME: this.home,
      DSH_HOME: this.dshHome,
      XDG_CONFIG_HOME: path.join(this.home, '.config'),
      XDG_DATA_HOME: path.join(this.home, '.local', 'share'),
      XDG_CACHE_HOME: path.join(this.home, '.cache'),
      TMPDIR: this.temp,
      NO_COLOR: '1',
      NARB_DISABLE_NATIVE_CACHE: '1',
      DEEPSEEK_BASE_URL: this.model.baseUrl,
      DEEPSEEK_API_KEY: this.apiKey,
    }
    this.logStream = fs.createWriteStream(this.logPath, { flags: 'a', mode: 0o600 })
    this.logStream.write(`\n[${new Date().toISOString()}] starting account ${this.key}\n`)

    const child = spawn(this.config.dshNode, [
      '--expose-internals',
      this.config.dshCli,
      '--profile', 'web',
      '--patch', this.overlayPath,
      '--no-open',
      '--host', '127.0.0.1',
      '--port', String(this.port),
      '--public-url', publicUrl,
    ], {
      cwd: this.processCwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.child = child

    let tokenResolve
    let tokenReject
    const tokenReady = new Promise((resolve, reject) => {
      tokenResolve = resolve
      tokenReject = reject
    })
    let settled = false
    const onLine = (line, source) => {
      const safe = redact(line)
      this.logStream?.write(`[${source}] ${safe}\n`)
      if (source === 'stdout') this.stdoutTail = `${this.stdoutTail}\n${safe}`.slice(-4000)
      else this.stderrTail = `${this.stderrTail}\n${safe}`.slice(-4000)
      if (source === 'stdout' && !settled) {
        const match = line.match(/[?&]token=([A-Za-z0-9._~-]+)/u)
        if (match) {
          settled = true
          tokenResolve(match[1])
        }
      }
    }
    const attachLines = (stream, source) => {
      let buffer = ''
      stream.setEncoding('utf8')
      stream.on('data', chunk => {
        buffer += chunk
        let index
        while ((index = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, index).replace(/\r$/u, '')
          buffer = buffer.slice(index + 1)
          if (line) onLine(line, source)
        }
        if (buffer.length > 64 * 1024) {
          onLine(buffer, source)
          buffer = ''
        }
      })
      stream.on('end', () => {
        if (buffer) onLine(buffer.replace(/\r$/u, ''), source)
      })
    }
    attachLines(child.stdout, 'stdout')
    attachLines(child.stderr, 'stderr')

    const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })))
    child.once('error', error => {
      if (!settled) {
        settled = true
        tokenReject(new Error(`无法启动账号 ${this.key} 的 DSH 实例：${error.message}`))
      }
    })
    exited.then(({ code, signal }) => {
      this.ready = false
      if (!this.stopping) {
        this.status = 'failed'
        this.error = `DSH 实例已退出（code=${code ?? 'null'}, signal=${signal ?? 'null'}）`
      }
      if (!settled) {
        settled = true
        tokenReject(new Error(`账号 ${this.key} 的 DSH 实例在就绪前退出：${this.stderrTail.trim().slice(-600)}`))
      }
    })

    const timeout = new Promise((_, reject) => {
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true
          reject(new Error(`账号 ${this.key} 的 DSH 实例启动超时`))
        }
      }, this.config.accountStartupTimeoutMs)
      timer.unref?.()
    })

    try {
      const token = await Promise.race([tokenReady, timeout])
      const exchange = await fetch(`http://127.0.0.1:${this.port}/?token=${encodeURIComponent(token)}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      })
      const setCookies = exchange.headers.getSetCookie()
      if (exchange.status !== 303 || setCookies.length === 0) {
        throw new Error(`账号 ${this.key} 的 DSH 启动令牌交换失败（HTTP ${exchange.status}）`)
      }
      this.cookie = setCookies.map(value => value.split(';')[0]).join('; ')
      const index = await fetch(`http://127.0.0.1:${this.port}/`, {
        headers: { Cookie: this.cookie },
        signal: AbortSignal.timeout(15_000),
      })
      const html = await index.text()
      if (index.status !== 200 || !html.includes('DeepSeek Harness') || !html.includes('<base href="./">')) {
        throw new Error(`账号 ${this.key} 的 DSH Web UI 校验失败（HTTP ${index.status}）`)
      }
      this.ready = true
      this.status = 'running'
      this.error = ''
      this.logStream?.write(`[${new Date().toISOString()}] ready on 127.0.0.1:${this.port}\n`)
      return this
    } catch (error) {
      this.status = 'failed'
      this.error = redact(error instanceof Error ? error.message : String(error))
      this.logStream?.write(`[error] ${this.error}\n`)
      await this.stop()
      throw new Error(this.error)
    }
  }

  async stop() {
    this.stopping = true
    this.ready = false
    this.cookie = ''
    const child = this.child
    this.child = undefined
    if (child && child.exitCode === null && !child.killed) {
      child.kill('SIGTERM')
      await new Promise(resolve => {
        const timer = setTimeout(() => {
          try { child.kill('SIGKILL') } catch {}
          resolve()
        }, 5000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
    if (this.logStream) {
      const stream = this.logStream
      this.logStream = undefined
      await new Promise(resolve => stream.end(resolve))
    }
    if (this.status !== 'failed') this.status = 'stopped'
  }
}

export class DshInstanceManager {
  #instances = new Map()

  constructor({ config, model, gatewayOrigin }) {
    this.config = config
    this.model = model
    this.gatewayOrigin = gatewayOrigin
  }

  get(key) {
    return this.#instances.get(key)
  }

  async ensure(account) {
    let instance = this.#instances.get(account.key)
    if (!instance) {
      if (this.#instances.size >= this.config.maxInstances) {
        const error = new Error('No DSH capacity available')
        error.code = 'INSTANCE_CAPACITY'
        throw error
      }
      instance = new DshInstance({
        config: this.config,
        account,
        model: this.model,
        gatewayOrigin: this.gatewayOrigin,
      })
      this.#instances.set(account.key, instance)
    }
    await instance.ensureStarted()
    return instance
  }

  statusFor(accountKey) {
    const instance = this.#instances.get(accountKey)
    if (!instance) return { status: 'idle', error: '' }
    return { status: instance.status, error: instance.error, port: instance.port || undefined }
  }

  async stopAll() {
    const instances = [...this.#instances.values()]
    this.#instances.clear()
    await Promise.allSettled(instances.map(instance => instance.stop()))
  }
}
