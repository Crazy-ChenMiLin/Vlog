import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { AccountRegistry, normalizeRole } from './accounts.mjs'
import { AuthUpstreamError, ZhiguangAuthClient } from './auth-client.mjs'
import { DshInstanceManager } from './dsh-instance.mjs'
import { instanceTransport } from './instance-transport.mjs'
import { renderAdmin, renderError, renderLogin } from './html.mjs'
import { MockModelServer } from './mock-model.mjs'
import { SessionStore, clearSessionCookieHeader, sessionCookieHeader } from './session-store.mjs'

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

function firstHeader(value) {
  return Array.isArray(value) ? value[0] : value
}

function sendJson(res, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(body)
}

function sendHtml(res, status, html, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    // Keep a real same-origin Origin header on form POSTs; no-referrer would turn it into "null".
    'Referrer-Policy': 'same-origin',
    ...extraHeaders,
  })
  res.end(html)
}

function redirect(res, status, location, extraHeaders = {}) {
  res.writeHead(status, { Location: location, 'Cache-Control': 'no-store', ...extraHeaders })
  res.end()
}

async function readBody(req, limit = 16 * 1024) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limit) {
      const error = new Error('request body too large')
      error.code = 'BODY_TOO_LARGE'
      throw error
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function parseMount(pathname) {
  let match = pathname.match(/^\/accounts\/([A-Za-z0-9_-]+)(\/.*)?$/u)
  if (match) return { kind: 'account', key: match[1], rest: match[2] ?? '' }
  match = pathname.match(/^\/admin\/view\/([A-Za-z0-9_-]+)(\/.*)?$/u)
  if (match) return { kind: 'admin-view', key: match[1], rest: match[2] ?? '' }
  return null
}

function listWorkspaceFiles(instance) {
  if (!instance) return []
  try {
    return fs.readdirSync(instance.workspace, { withFileTypes: true })
      .filter(entry => entry.isFile())
      .map(entry => entry.name)
      .sort()
      .slice(0, 20)
  } catch {
    return []
  }
}

export class DshGateway {
  constructor(config, deps = {}) {
    if (config.provisionedSite && (!deps.instanceManager?.has || !deps.model || !deps.adminViewIssuer?.issue)) {
      throw new Error('Provisioned site must inject isolated instances and a non-owner viewer issuer')
    }
    this.config = config
    this.registry = deps.registry ?? new AccountRegistry({ file: path.join(config.runtimeRoot, 'accounts-index.json') })
    this.sessions = deps.sessionStore ?? new SessionStore({ ttlMs: config.sessionTtlMs })
    this.auth = deps.authClient ?? new ZhiguangAuthClient({ baseUrl: config.authBaseUrl, timeoutMs: config.authTimeoutMs })
    this.model = deps.model ?? new MockModelServer()
    this.logger = deps.logger ?? ((level, message) => process.stderr.write(`[gateway] ${level} ${message}\n`))
    this.ownsModel = !deps.model
    this.instanceManager = deps.instanceManager
    this.adminViewIssuer = deps.adminViewIssuer
    this.tenantAdmission = deps.tenantAdmission
    this.gatewayOrigin = config.publicOrigin || ''
    this.server = http.createServer((req, res) => {
      this.#handleRequest(req, res).catch(error => {
        this.logger('error', `request failed: ${error instanceof Error ? error.message : String(error)}`)
        if (!res.headersSent) {
          const wantsJson = /\/api\//u.test(req.url ?? '') || req.headers.accept?.includes('application/json')
          if (wantsJson) sendJson(res, 500, { error: 'internal_error' })
          else sendHtml(res, 500, renderError({ status: 500, title: '服务异常', message: '请求处理失败，请稍后重试。' }))
        } else res.end()
      })
    })
    this.connectionSockets = new Set()
    this.sessionSockets = new Map()
    this.adminRechecks = new WeakMap()
    this.server.on('connection', socket => {
      this.connectionSockets.add(socket)
      socket.once('close', () => this.connectionSockets.delete(socket))
    })
    this.server.on('upgrade', (req, socket, head) => {
      this.#handleUpgrade(req, socket, head).catch(error => {
        this.logger('error', `upgrade failed: ${error instanceof Error ? error.message : String(error)}`)
        try { socket.destroy() } catch {}
      })
    })
    this.port = 0
    this.started = false
  }

  get address() {
    return `http://${this.config.host === '0.0.0.0' ? '127.0.0.1' : this.config.host}:${this.port}`
  }

  async start() {
    if (this.started) return this
    if (this.ownsModel && typeof this.model.start === 'function') {
      await this.model.start()
    }
    if (typeof this.model.registerAccount !== 'function') {
      throw new Error('Gateway requires a model service with registerAccount()')
    }
    await new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(this.config.port, this.config.host, resolve)
    })
    this.port = this.server.address().port
    this.gatewayOrigin = this.config.localSiteOrigin || this.config.publicOrigin || this.address
    if (!this.instanceManager) {
      this.instanceManager = new DshInstanceManager({
        config: this.config,
        model: this.model,
        gatewayOrigin: this.gatewayOrigin + (this.config.mountPath || ''),
      })
    }
    this.started = true
    return this
  }

  async close() {
    if (!this.started && !this.server.listening) return
    for (const socket of this.connectionSockets) {
      try { socket.destroy() } catch {}
    }
    await new Promise(resolve => {
      this.server.close(() => resolve())
      this.server.closeAllConnections?.()
    })
    await this.instanceManager?.stopAll()
    if (this.ownsModel) await this.model.close?.()
    this.started = false
  }

  #isSecure(req) {
    if (req.socket.encrypted) return true
    if (this.config.provisionedSite) {
      return ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(req.socket.remoteAddress)
        && req.headers['x-forwarded-proto'] === 'https'
        && req.headers.host?.toLowerCase() === new URL(this.gatewayOrigin).host.toLowerCase()
    }
    return String(firstHeader(req.headers['x-forwarded-proto']) ?? '').split(',')[0].trim().toLowerCase() === 'https'
  }

  #allowedPublicHosts(req) {
    const hosts = new Set()
    const host = firstHeader(req.headers.host)
    if (host) hosts.add(host.toLowerCase())
    if (this.config.publicOrigin) {
      try { hosts.add(new URL(this.config.publicOrigin).host.toLowerCase()) } catch {}
    }
    return hosts
  }

  #sameOrigin(req) {
    const origin = firstHeader(req.headers.origin)
    if (!origin) return true
    if (this.config.provisionedSite) return origin === this.gatewayOrigin
    let parsed
    try { parsed = new URL(origin) } catch { return false }
    return this.#allowedPublicHosts(req).has(parsed.host.toLowerCase())
  }

  #log(level, message) {
    this.logger(level, message)
  }

  #localPath(pathname) {
    const prefix = this.config.mountPath || ''
    if (!prefix) return pathname
    if (pathname === prefix) return '/'
    return pathname.startsWith(prefix + '/') ? pathname.slice(prefix.length) : null
  }

  #redirect(res, status, location) {
    return redirect(res, status, (this.config.mountPath || '') + location)
  }

  #loginPage(options) {
    return renderLogin({ ...options, mountPath: this.config.mountPath })
  }

  async #handleRequest(req, res) {
    const url = new URL(req.url ?? '/', 'http://gateway.local')
    const pathname = this.#localPath(url.pathname)
    if (pathname === null) return sendJson(res, 404, { error: 'not_found' })
    const method = req.method ?? 'GET'
    // The loopback-only listener accepts user traffic only from the TLS-terminating site proxy.
    if (this.config.provisionedSite && pathname !== '/healthz' && !this.#isSecure(req)) {
      return sendJson(res, 403, { error: 'site_tls_required' })
    }

    if (pathname === '/healthz' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, {
        ok: true,
        service: 'zhiguang-dsh-gateway',
        dshVersion: this.config.expectedDshVersion,
        dshVersionVerified: !this.config.provisionedSite,
        accountIsolation: this.config.provisionedSite ? 'server-session+preprovisioned-instance-routing' : 'server-session+per-account-dsh-instance',
        modelMode: this.config.modelMode,
        ...(this.config.provisionedSite ? { provisionedTenants: this.instanceManager.keys().length } : {}),
        ...(this.config.releaseRevision ? { releaseRevision: this.config.releaseRevision } : {}),
      })
      return
    }

    if (pathname === '/login') {
      if (this.config.provisionedSite && (method === 'GET' || method === 'HEAD')) return redirect(res, 303, '/my-agent')
      if (method !== 'GET' && method !== 'HEAD') return sendHtml(res, 405, renderError({ status: 405, title: '方法不允许', message: '登录页只接受 GET。' }))
      const session = this.sessions.fromRequest(req)
      if (session) return this.#redirect(res, 303, session.role === 'ADMIN' ? '/admin' : `/accounts/${session.accountKey}/`)
      sendHtml(res, 200, this.#loginPage())
      return
    }

    if (pathname === '/auth/login' && method === 'POST' && !this.config.provisionedSite) {
      await this.#handleLogin(req, res)
      return
    }

    if (pathname === '/auth/exchange' && method === 'POST' && this.config.allowAccessTokenExchange) {
      await this.#exchangeLogin(req, res)
      return
    }

    if (pathname === '/auth/end-site-session' && method === 'POST' && this.config.allowAccessTokenExchange) {
      this.#endExchangedSession(req, res)
      return
    }

    if (pathname === '/auth/logout' && method === 'POST') {
      await this.#handleLogout(req, res)
      return
    }

    if (pathname === '/logout') {
      this.#redirect(res, 303, '/login')
      return
    }

    if (pathname === '/') {
      const session = this.sessions.fromRequest(req)
      if (!session) return this.#redirect(res, 303, '/login')
      return this.#redirect(res, 303, session.role === 'ADMIN' ? '/admin' : `/accounts/${session.accountKey}/`)
    }

    if (pathname === '/admin' || pathname === '/admin/') {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.#handleAdmin(req, res)
      return
    }

    const mount = parseMount(pathname)
    if (mount) {
      if (mount.rest === '') {
        const auth = await this.#authorizeMount(req, mount)
        if (!auth.ok) return this.#deny(req, res, auth)
        return this.#redirect(res, 308, `${pathname}/${url.search}`)
      }
      if (!this.#sameOrigin(req)) return sendJson(res, 403, { error: 'origin_rejected' })
      await this.#proxyHttp(req, res, url, mount)
      return
    }

    if (method === 'GET' || method === 'HEAD') {
      sendHtml(res, 404, renderError({ status: 404, title: '页面不存在', message: '请求的入口不存在。' }))
    } else {
      sendJson(res, 404, { error: 'not_found' })
    }
  }

  async #handleLogin(req, res) {
    if (!this.#sameOrigin(req)) return sendHtml(res, 403, renderError({ status: 403, title: '来源被拒绝', message: '登录请求来源不匹配。' }))
    const contentType = String(firstHeader(req.headers['content-type']) ?? '')
    if (!contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
      return sendHtml(res, 415, renderError({ status: 415, title: '请求格式不支持', message: '登录表单格式无效。' }))
    }
    let body
    try {
      body = await readBody(req)
    } catch (error) {
      return sendHtml(res, error.code === 'BODY_TOO_LARGE' ? 413 : 400, this.#loginPage({ error: '登录请求过大或格式无效' }))
    }
    const form = new URLSearchParams(body.toString('utf8'))
    const identifierType = String(form.get('identifierType') ?? '').toUpperCase()
    const identifier = String(form.get('identifier') ?? '').trim()
    const password = String(form.get('password') ?? '')
    if (!['EMAIL', 'PHONE'].includes(identifierType) || !identifier || identifier.length > 200 || !password || password.length > 200) {
      return sendHtml(res, 400, this.#loginPage({ error: '请填写完整的账号和密码', identifierType, identifier }))
    }
    let result
    try {
      result = await this.auth.login({ identifierType, identifier, password })
    } catch (error) {
      const status = error instanceof AuthUpstreamError ? error.status : 502
      const message = error instanceof AuthUpstreamError ? error.message : '知光认证服务暂时不可用'
      return sendHtml(res, status, this.#loginPage({ error: message, identifierType, identifier }))
    }
    let account
    try {
      account = this.registry.touch(result.user)
    } catch {
      return sendHtml(res, 502, this.#loginPage({ error: '知光账号信息不完整', identifierType, identifier }))
    }
    this.#issueSession(req, res, account, result.tokens)
  }

  async #exchangeLogin(req, res) {
    // POST and exact origin are required; never accept a bearer from a URL or form body.
    const origin = firstHeader(req.headers.origin)
    if (origin !== this.gatewayOrigin || req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) {
      return sendJson(res, 403, { error: 'origin_or_body_rejected' })
    }
    const token = String(firstHeader(req.headers.authorization) ?? '').match(/^Bearer ([A-Za-z0-9._~-]{1,4096})$/u)?.[1]
    if (!token) return sendJson(res, 401, { error: 'unauthenticated' })
    let user
    try { user = await this.auth.me(token) } catch (error) {
      const status = error?.status === 401 ? 401 : 503
      return sendJson(res, status, { error: status === 401 ? 'unauthenticated' : 'auth_unavailable' })
    }
    if (this.config.provisionedSite) {
      const id = user?.id
      if ((typeof id !== 'string' && !Number.isSafeInteger(id)) || !/^[1-9][0-9]{0,18}$/u.test(String(id))) {
        return sendJson(res, 502, { error: 'invalid_identity' })
      }
      if (String(user.role ?? '').toUpperCase() !== 'ADMIN' && !this.instanceManager.has(`u${id}`)) {
        // Caller identity is verified above. The browser never supplies the provisioning key.
        // Do not issue a session or persist account metadata until the runtime is registered.
        if (!this.tenantAdmission) return sendJson(res, 403, { error: 'account_not_provisioned' })
        let state
        try { state = await this.tenantAdmission.admit(`u${id}`) } catch {
          return sendJson(res, 503, { error: 'tenant_provisioning_unavailable' })
        }
        if (state === 'unapproved') return sendJson(res, 403, { error: 'account_not_provisioned' })
        if (state === 'pending') return sendJson(res, 202, { error: 'tenant_provisioning' })
        if (state === 'busy' || state === 'capacity') return sendJson(res, 503, { error: 'tenant_provisioning_capacity' })
        if (state !== 'ready' || !this.instanceManager.has(`u${id}`)) {
          return sendJson(res, 503, { error: 'tenant_provisioning_unavailable' })
        }
      }
    }
    let account
    try { account = this.registry.touch(user) } catch { return sendJson(res, 502, { error: 'invalid_identity' }) }
    // Deliberately do not acquire or adopt the site's refresh credential. Revalidate this access token.
    this.#issueSession(req, res, account, { accessToken: token, exchangeOnly: true }, { json: req.headers.accept === 'application/json' })
  }

  #issueSession(req, res, account, tokens, { json = false } = {}) {
    const previous = this.sessions.fromRequest(req)
    if (previous) this.#invalidateSession(previous.sid)
    const session = this.sessions.create(account, tokens)
    const maxAgeSeconds = Math.floor(this.config.sessionTtlMs / 1000)
    res.setHeader('Set-Cookie', sessionCookieHeader(session.sid, { secure: this.#isSecure(req), maxAgeSeconds, cookiePath: `${this.config.mountPath || ""}/` }))
    this.#log('info', `login ok account=${account.key} role=${account.role}`)
    const location = account.role === 'ADMIN' ? '/admin' : `/accounts/${account.key}/`
    if (json) return sendJson(res, 200, { location })
    this.#redirect(res, 303, location)
  }

  #endExchangedSession(req, res) {
    if (firstHeader(req.headers.origin) !== this.gatewayOrigin || req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) {
      return sendJson(res, 403, { error: 'origin_or_body_rejected' })
    }
    const session = this.sessions.fromRequest(req)
    if (session && !session.tokens.exchangeOnly) return sendJson(res, 403, { error: 'not_a_site_session' })
    if (session) this.#invalidateSession(session.sid)
    res.writeHead(204, {
      'Cache-Control': 'no-store', 'Set-Cookie': clearSessionCookieHeader(this.#isSecure(req), `${this.config.mountPath || ''}/`),
    }).end()
  }

  async #handleLogout(req, res) {
    if (!this.#sameOrigin(req)) return sendHtml(res, 403, renderError({ status: 403, title: '来源被拒绝', message: '退出请求来源不匹配。' }))
    const session = this.sessions.fromRequest(req)
    if (!session) return this.#redirect(res, 303, '/login')
    const contentType = String(firstHeader(req.headers['content-type']) ?? '')
    let csrf = ''
    if (contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
      try {
        const form = new URLSearchParams((await readBody(req, 4096)).toString('utf8'))
        csrf = String(form.get('csrf') ?? '')
      } catch {}
    }
    if (csrf !== session.csrf) {
      return sendHtml(res, 403, renderError({ status: 403, title: '请求被拒绝', message: '退出登录校验失败。' }))
    }
    this.#invalidateSession(session.sid)
    const refreshToken = session.tokens?.refreshToken
    if (refreshToken) void this.auth.logout(refreshToken)
    res.setHeader('Set-Cookie', clearSessionCookieHeader(this.#isSecure(req), `${this.config.mountPath || ""}/`))
    this.#redirect(res, 303, '/login')
  }

  #invalidateSession(sid) {
    this.sessions.delete(sid)
    for (const socket of this.sessionSockets.get(sid) ?? []) socket.destroy()
    this.sessionSockets.delete(sid)
  }

  #trackSessionSocket(session, socket, { privileged = false } = {}) {
    if (this.sessions.get(session.sid) !== session || socket.destroyed) return false
    const sockets = this.sessionSockets.get(session.sid) ?? new Set()
    sockets.add(socket)
    this.sessionSockets.set(session.sid, sockets)
    const lifetime = setTimeout(() => socket.destroy(), Math.max(1, session.expiresAt - Date.now()))
    lifetime.unref()
    let recheck
    // Recheck idle viewer sockets and sessions bound to an upstream access token.
    const scheduleRecheck = () => {
      recheck = setTimeout(async () => {
        try {
          if (this.sessions.get(session.sid) !== session) socket.destroy()
          else if (privileged) {
            if (await this.#isLiveAdmin(session) !== 'admin') socket.destroy()
          } else await this.#refreshIdentity(session)
        } catch {
          socket.destroy()
        }
        if (!socket.destroyed) scheduleRecheck()
      }, Math.max(1000, this.config.adminRecheckMs))
      recheck.unref()
    }
    if (privileged || session.tokens.exchangeOnly) scheduleRecheck()
    socket.once('close', () => {
      clearTimeout(lifetime)
      clearTimeout(recheck)
      sockets.delete(socket)
      if (!sockets.size) this.sessionSockets.delete(session.sid)
    })
    return true
  }

  async #refreshIdentity(session) {
    let user
    try {
      user = await this.auth.me(session.tokens.accessToken)
    } catch (error) {
      if (session.tokens.refreshToken && error instanceof AuthUpstreamError && (error.unauthorized || error.status === 401)) {
        try {
          const refreshed = await this.auth.refresh(session.tokens.refreshToken)
          session.tokens = { ...session.tokens, ...refreshed }
          user = await this.auth.me(session.tokens.accessToken)
        } catch (refreshError) {
          refreshError.unauthorized = true
          throw refreshError
        }
      } else {
        throw error
      }
    }
    if (this.sessions.get(session.sid) !== session || typeof user?.id !== 'string' || user.id !== session.userId) {
      throw new AuthUpstreamError('当前登录身份不匹配', { status: 401 })
    }
    const account = this.registry.touch(user)
    session.nickname = account.nickname
    session.role = account.role
    session.adminVerifiedAt = Date.now()
    return { user, account }
  }

  async #isLiveAdmin(session) {
    if (this.sessions.get(session.sid) !== session) return 'invalid'
    if (session.role !== 'ADMIN') return 'forbidden'
    if (Date.now() - session.adminVerifiedAt < this.config.adminRecheckMs) return 'admin'
    const pending = this.adminRechecks.get(session)
    if (pending) return pending
    // Multiple tabs and idle socket probes must not consume the same rotating refresh token twice.
    const recheck = this.#recheckAdmin(session).finally(() => this.adminRechecks.delete(session))
    this.adminRechecks.set(session, recheck)
    return recheck
  }

  async #recheckAdmin(session) {
    try {
      const { account } = await this.#refreshIdentity(session)
      if (account.role === 'ADMIN') return 'admin'
      this.#invalidateSession(session.sid)
      return 'forbidden'
    } catch (error) {
      if (error?.unauthorized || (error instanceof AuthUpstreamError && error.status === 401)) {
        this.#invalidateSession(session.sid)
        return 'invalid'
      }
      this.#log('warn', `admin identity recheck failed: ${error instanceof Error ? error.message : String(error)}`)
      return 'unavailable'
    }
  }

  async #handleAdmin(req, res) {
    const session = this.sessions.fromRequest(req)
    if (!session) return this.#redirect(res, 303, '/login')
    let adminState
    try {
      adminState = await this.#isLiveAdmin(session)
    } catch {
      adminState = 'unavailable'
    }
    if (adminState === 'invalid') return this.#redirect(res, 303, '/login')
    if (adminState === 'forbidden') return sendHtml(res, 403, renderError({ status: 403, title: '仅管理员可访问', message: '当前账号没有管理员权限。' }))
    if (adminState !== 'admin') return sendHtml(res, 503, renderError({ status: 503, title: '管理员校验暂不可用', message: '无法向知光认证服务确认管理员角色，请稍后重试。' }))
    const adminAccount = this.registry.get(session.accountKey)
    const accounts = this.config.provisionedSite
      ? this.instanceManager.keys().map(key => this.registry.get(key) ?? { key, userId: key.slice(1), nickname: key, role: '—' })
      : this.registry.list()
    const html = renderAdmin({
      admin: adminAccount ?? { key: session.accountKey, userId: session.userId, nickname: session.nickname },
      accounts,
      dshVersion: this.config.expectedDshVersion,
      instanceManager: this.instanceManager,
      model: this.model,
      csrf: session.csrf,
      mountPath: this.config.mountPath,
      workspaceFiles: key => listWorkspaceFiles(this.instanceManager.get(key)),
    })
    sendHtml(res, 200, html)
  }

  async #authorizeMount(req, mount, { upgrade = false } = {}) {
    const session = this.sessions.fromRequest(req)
    if (!session) return { ok: false, status: 401, reason: 'unauthenticated' }
    if (mount.kind === 'account') {
      if (mount.key === session.accountKey && session.tokens.exchangeOnly) {
        try { await this.#refreshIdentity(session) } catch (error) {
          if (error?.status === 401) {
            this.#invalidateSession(session.sid)
            return { ok: false, status: 401, reason: 'unauthenticated' }
          }
          return { ok: false, status: 503, reason: 'auth_unavailable' }
        }
      }
      return mount.key === session.accountKey
        ? { ok: true, session, account: this.registry.get(session.accountKey) }
        : { ok: false, status: 403, reason: 'forbidden' }
    }
    if (session.role !== 'ADMIN') return { ok: false, status: 403, reason: 'forbidden' }
    let adminState
    try {
      adminState = await this.#isLiveAdmin(session)
    } catch {
      adminState = 'unavailable'
    }
    if (adminState === 'invalid') return { ok: false, status: 401, reason: 'unauthenticated' }
    if (adminState === 'unavailable') return { ok: false, status: 503, reason: 'auth_unavailable' }
    if (adminState !== 'admin' || (!this.adminViewIssuer && !this.config.allowFixtureAdminOwnerView)) return { ok: false, status: 403, reason: 'forbidden' }
    if (this.config.provisionedSite && !this.instanceManager.has(mount.key)) return { ok: false, status: 404, reason: 'not_found' }
    return { ok: true, session, account: this.registry.get(mount.key) ?? (this.config.provisionedSite ? { key: mount.key } : undefined), admin: true }
  }

  #deny(req, res, auth, { html = true } = {}) {
    if (auth.status === 401) {
      const accept = String(firstHeader(req.headers.accept) ?? '')
      const isApi = /\/api\//u.test(req.url ?? '')
      if (!html || isApi || !accept.includes('text/html')) {
        return sendJson(res, 401, { error: auth.reason })
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        return this.#redirect(res, 303, '/login')
      }
      return sendJson(res, 401, { error: auth.reason })
    }
    if (auth.status === 503) {
      return sendHtml(res, 503, renderError({ status: 503, title: '授权校验暂不可用', message: '无法向知光认证服务确认权限，请稍后重试。' }))
    }
    if (auth.status === 404) {
      return sendHtml(res, 404, renderError({ status: 404, title: '账号不存在', message: '该账号尚未接入当前隔离网关。' }))
    }
    sendHtml(res, 403, renderError({ status: 403, title: '无权访问', message: '当前登录账号无权访问该工作区。' }))
  }

  async #resolveMountInstance(req, res, mount) {
    const auth = await this.#authorizeMount(req, mount)
    if (!auth.ok) {
      this.#deny(req, res, auth)
      return undefined
    }
    const { account } = auth
    if (!account) {
      this.#deny(req, res, { status: 404 })
      return undefined
    }
    let instance
    try {
      instance = await this.instanceManager.ensure(account, { viewer: mount.kind === 'admin-view' })
    } catch (error) {
      if (error?.code === 'INSTANCE_CAPACITY') {
        sendJson(res, 503, { error: 'instance_capacity' })
        return undefined
      }
      this.#log('error', `instance unavailable account=${account.key}: ${error instanceof Error ? error.message : String(error)}`)
      sendHtml(res, 502, renderError({ status: 502, title: '工作区暂时不可用', message: '该账号的隔离 DSH 实例未能启动，请查看服务端日志。' }))
      return undefined
    }
    return { auth, account, instance }
  }

  async #upstreamCredentials(auth, instance) {
    if (!auth.admin || !this.adminViewIssuer) return { cookie: instance.cookie }
    const lease = await this.adminViewIssuer.issue({ accountKey: instance.key, adminUserId: auth.session.userId })
    if (!lease || typeof lease.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(lease.token) || typeof lease.revoke !== 'function') {
      if (typeof lease?.revoke === 'function') await lease.revoke()
      throw new Error('Invalid DSH viewer credential')
    }
    if (this.sessions.get(auth.session.sid) !== auth.session || auth.session.role !== 'ADMIN') {
      await lease.revoke()
      throw new Error('DSH viewer authorization expired')
    }
    return { 'x-zhiguang-admin-view': lease.token, release: () => lease.revoke() }
  }

  #upstreamHeaders(req, upstreamPath, transport, credentials) {
    const headers = {}
    for (const [name, value] of Object.entries(req.headers)) {
      const lower = name.toLowerCase()
      if (value === undefined) continue
      if (['host', 'origin', 'cookie', 'referer', 'authorization', 'x-zhiguang-admin-view', 'x-zhiguang-tenant-owner'].includes(lower)) continue
      if (HOP_BY_HOP.has(lower)) continue
      if (lower === 'x-forwarded-for' || lower === 'x-forwarded-host' || lower === 'x-forwarded-proto' || lower === 'forwarded') continue
      headers[lower] = value
    }
    const { authority, origin } = transport
    headers.host = authority
    headers.origin = origin
    // This header is freshly constructed from the private credential, never copied from the browser.
    if (credentials.cookie) headers.cookie = credentials.cookie
    if (credentials['x-zhiguang-admin-view']) headers['x-zhiguang-admin-view'] = credentials['x-zhiguang-admin-view']
    headers.referer = `${origin}${upstreamPath}`
    return headers
  }

  async #proxyHttp(req, res, url, mount) {
    const context = await this.#resolveMountInstance(req, res, mount)
    if (!context) return
    const { auth, instance } = context
    const upstreamPath = `${mount.rest}${url.search}`
    const transport = instanceTransport(instance)
    const credentials = await this.#upstreamCredentials(auth, instance).catch(() => null)
    if (!credentials) return sendJson(res, 503, { error: 'admin_view_unavailable' })
    const release = () => { void Promise.resolve().then(credentials.release).catch(() => {}) }
    if (res.destroyed) { release(); return }
    res.once('close', release)
    const upstreamHeaders = this.#upstreamHeaders(req, mount.rest, transport, credentials)
    const upstream = http.request({
      ...transport.target,
      method: req.method,
      path: upstreamPath,
      headers: upstreamHeaders,
    }, upstreamRes => {
      const headers = {}
      const raw = upstreamRes.rawHeaders
      for (let i = 0; i < raw.length; i += 2) {
        const name = raw[i]
        const value = raw[i + 1]
        const lower = name.toLowerCase()
        if (['set-cookie', 'cache-control', 'surrogate-control', 'cdn-cache-control', 'cloudflare-cdn-cache-control', 'expires'].includes(lower)) continue
        if (HOP_BY_HOP.has(lower)) continue
        if (lower === 'location' && typeof value === 'string') {
          const upstreamOrigin = transport.origin
          const gatewayPrefix = mount.kind === 'admin-view' ? `/admin/view/${mount.key}` : `/accounts/${mount.key}`
          headers[name] = value.startsWith(upstreamOrigin)
            ? `${this.config.mountPath || ''}${gatewayPrefix}${value.slice(upstreamOrigin.length) || '/'}`
            : value
        } else if (Object.hasOwn(headers, lower)) {
          headers[lower] = `${headers[lower]}, ${value}`
        } else {
          headers[lower] = value
        }
      }
      // The same browser can switch users or lose admin access; never cache mounted responses.
      headers['cache-control'] = 'private, no-store'
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.statusMessage, headers)
      upstreamRes.pipe(res)
      upstreamRes.on('error', () => { try { res.destroy() } catch {} })
    })
    upstream.on('error', error => {
      this.#log('warn', `upstream http failed account=${instance.key}: ${error.message}`)
      if (!res.headersSent) sendHtml(res, 502, renderError({ status: 502, title: '工作区连接失败', message: '隔离 DSH 实例暂时不可达。' }))
      else res.end()
    })
    req.on('aborted', () => upstream.destroy())
    req.pipe(upstream)
  }

  async #handleUpgrade(req, socket, head) {
    const url = new URL(req.url ?? '/', 'http://gateway.local')
    const localPath = this.#localPath(url.pathname)
    const mount = localPath === null ? null : parseMount(localPath)
    if (!mount || mount.rest === '') {
      writeSocketError(socket, 404, 'Not Found')
      return
    }
    if ((this.config.provisionedSite && !this.#isSecure(req)) || !this.#sameOrigin(req)) {
      writeSocketError(socket, 403, 'Forbidden')
      return
    }
    const auth = await this.#authorizeMount(req, mount, { upgrade: true })
    if (!auth.ok) {
      writeSocketError(socket, auth.status, auth.reason === 'forbidden' ? 'Forbidden' : auth.status === 503 ? 'Service Unavailable' : 'Unauthorized')
      return
    }
    const { account } = auth
    if (!account) {
      writeSocketError(socket, 404, 'Not Found')
      return
    }
    let instance
    try {
      instance = await this.instanceManager.ensure(account, { viewer: mount.kind === 'admin-view' })
    } catch (error) {
      if (error?.code === 'INSTANCE_CAPACITY') {
        writeSocketError(socket, 503, 'Service Unavailable')
        return
      }
      this.#log('warn', `upgrade instance unavailable account=${account.key}: ${error instanceof Error ? error.message : String(error)}`)
      writeSocketError(socket, 502, 'Bad Gateway')
      return
    }
    const upstreamPath = `${mount.rest}${url.search}`
    const transport = instanceTransport(instance)
    const credentials = await this.#upstreamCredentials(auth, instance).catch(() => null)
    if (!credentials) { writeSocketError(socket, 503, 'Service Unavailable'); return }
    const release = () => { void Promise.resolve().then(credentials.release).catch(() => {}) }
    if (socket.destroyed) { release(); return }
    socket.once('close', release)
    const headers = this.#upstreamHeaders(req, mount.rest, transport, credentials)
    headers.connection = 'Upgrade'
    headers.upgrade = req.headers.upgrade ?? 'websocket'

    const upstream = http.request({
      ...transport.target,
      method: 'GET',
      path: upstreamPath,
      headers,
    })
    let settled = false
    const fail = () => {
      if (settled) return
      settled = true
      try { writeSocketError(socket, 502, 'Bad Gateway') } catch {}
      try { socket.destroy() } catch {}
    }
    upstream.on('error', fail)
    upstream.on('response', response => {
      // Upstream refused the upgrade (for example 401/403/404). Relay a short HTTP error and close.
      if (!settled) {
        settled = true
        try {
          socket.write(`HTTP/1.1 ${response.statusCode} ${response.statusMessage ?? ''}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
        } catch {}
      }
      response.resume()
      try { socket.destroy() } catch {}
    })
    upstream.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
      if (settled || !this.#trackSessionSocket(auth.session, socket, { privileged: auth.admin === true })) {
        upstreamSocket.destroy()
        socket.destroy()
        return
      }
      settled = true
      const raw = upstreamRes.rawHeaders
      let responseHead = `HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage ?? 'Switching Protocols'}\r\n`
      for (let i = 0; i < raw.length; i += 2) {
        const name = raw[i]
        const value = raw[i + 1]
        if (name.toLowerCase() === 'set-cookie') continue
        responseHead += `${name}: ${value}\r\n`
      }
      responseHead += '\r\n'
      try {
        socket.write(responseHead)
        if (upstreamHead?.length) socket.write(upstreamHead)
        if (head?.length) upstreamSocket.write(head)
      } catch {
        upstreamSocket.destroy()
        socket.destroy()
        return
      }
      socket.pipe(upstreamSocket)
      upstreamSocket.pipe(socket)
      const destroyBoth = () => {
        try { socket.destroy() } catch {}
        try { upstreamSocket.destroy() } catch {}
      }
      socket.on('error', destroyBoth)
      upstreamSocket.on('error', destroyBoth)
      socket.on('close', () => { try { upstreamSocket.destroy() } catch {} })
      upstreamSocket.on('close', () => { try { socket.destroy() } catch {} })
    })
    upstream.end()
  }

  // Exposed for tests and diagnostics without exposing credentials.
  describe() {
    return {
      url: this.address,
      dshVersion: this.config.expectedDshVersion,
      accounts: this.registry.list().map(account => ({ key: account.key, userId: account.userId, nickname: account.nickname, role: account.role })),
      sessions: this.sessions.size,
    }
  }
}

function writeSocketError(socket, status, reason) {
  try {
    socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
  } catch {}
  try { socket.destroy() } catch {}
}
