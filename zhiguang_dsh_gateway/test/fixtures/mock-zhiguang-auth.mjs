// Test-only simulator of Zhiguang's documented auth HTTP contract:
// POST /api/v1/auth/login, GET /api/v1/auth/me, POST /api/v1/auth/token/refresh, POST /api/v1/auth/logout.
// It is intentionally NOT a production identity store.
import http from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'

function json(res, status, value) {
  if (value === undefined) {
    res.writeHead(status, { 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

async function readJson(req) {
  let text = ''
  for await (const chunk of req) text += chunk
  try { return JSON.parse(text || '{}') } catch { return null }
}

function userView(account) {
  return {
    id: account.user.id,
    nickname: account.user.nickname,
    avatar: account.user.avatar ?? null,
    phone: account.user.phone ?? null,
    email: account.user.email ?? null,
    zhId: account.user.zhId ?? null,
    birthday: null,
    school: null,
    bio: null,
    gender: null,
    tagJson: '[]',
    role: String(account.user.role ?? 'USER').toUpperCase(),
    permissions: String(account.user.role ?? 'USER').toUpperCase() === 'ADMIN' ? ['*'] : [],
  }
}

export function createZhiguangAuthSimulator({ accounts, host = '127.0.0.1', port = 0 }) {
  const accessTokens = new Map()
  const refreshTokens = new Map()
  const now = () => new Date().toISOString()
  const future = seconds => new Date(Date.now() + seconds * 1000).toISOString()

  function issue(account) {
    const accessToken = `sim-at-${randomBytes(24).toString('base64url')}`
    const refreshToken = `sim-rt-${randomBytes(24).toString('base64url')}`
    accessTokens.set(accessToken, account)
    refreshTokens.set(refreshToken, account)
    return {
      accessToken,
      accessTokenExpiresAt: future(15 * 60),
      refreshToken,
      refreshTokenExpiresAt: future(7 * 24 * 60 * 60),
    }
  }

  function findAccount(identifierType, identifier) {
    const type = String(identifierType ?? '').toUpperCase()
    const normalized = type === 'EMAIL' ? String(identifier).trim().toLowerCase() : String(identifier).trim()
    return accounts.find(account => {
      const accountType = String(account.identifierType ?? 'EMAIL').toUpperCase()
      const accountIdentifier = accountType === 'EMAIL' ? String(account.identifier).trim().toLowerCase() : String(account.identifier).trim()
      return accountType === type && accountIdentifier === normalized
    })
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://auth-sim.local')
      if (req.method === 'POST' && url.pathname === '/api/v1/auth/login') {
        const body = await readJson(req)
        if (!body) return json(res, 400, { code: 'BAD_REQUEST', message: '请求体格式错误' })
        const account = findAccount(body.identifierType, body.identifier)
        if (!account || account.password !== body.password) {
          return json(res, 400, { code: 'INVALID_CREDENTIALS', message: '账号或密码错误' })
        }
        const user = userView(account)
        return json(res, 200, { user, token: issue(account) })
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/auth/me') {
        const header = req.headers.authorization ?? ''
        const match = header.match(/^Bearer\s+(.+)$/iu)
        const account = match ? accessTokens.get(match[1]) : undefined
        if (!account) return json(res, 401)
        return json(res, 200, userView(account))
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/auth/token/refresh') {
        const body = await readJson(req)
        const account = body ? refreshTokens.get(body.refreshToken) : undefined
        if (!account) return json(res, 400, { code: 'REFRESH_TOKEN_INVALID', message: '刷新令牌无效' })
        refreshTokens.delete(body.refreshToken)
        return json(res, 200, issue(account))
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/auth/logout') {
        const body = await readJson(req)
        if (body?.refreshToken) refreshTokens.delete(body.refreshToken)
        return json(res, 204)
      }
      if (req.method === 'GET' && url.pathname === '/__sim/health') {
        return json(res, 200, { ok: true, accounts: accounts.length })
      }
      return json(res, 404, { code: 'NOT_FOUND', message: 'not found' })
    } catch {
      return json(res, 500, { code: 'INTERNAL_ERROR', message: 'internal error' })
    }
  })

  let actualPort = port
  return {
    server,
    get url() {
      return `http://${host}:${actualPort}`
    },
    get port() {
      return actualPort
    },
    async start() {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, resolve)
      })
      actualPort = server.address().port
      return this
    },
    async close() {
      await new Promise(resolve => server.close(resolve))
    },
    setRole(userId, role) {
      const account = accounts.find(item => String(item.user.id) === String(userId))
      if (!account) throw new Error('simulated account not found')
      account.user.role = String(role).toUpperCase()
    },
    setPassword(userId, password) {
      const account = accounts.find(item => String(item.user.id) === String(userId))
      if (!account) throw new Error('simulated account not found')
      account.password = password
    },
  }
}

export function makeTestAccounts() {
  return [
    {
      identifierType: 'EMAIL',
      identifier: 'alice@example.test',
      password: `pw-${randomBytes(8).toString('hex')}`,
      user: { id: 1001, nickname: '验收用户A', role: 'USER', email: 'alice@example.test' },
    },
    {
      identifierType: 'EMAIL',
      identifier: 'bob@example.test',
      password: `pw-${randomBytes(8).toString('hex')}`,
      user: { id: 1002, nickname: '验收用户B', role: 'USER', email: 'bob@example.test' },
    },
    {
      identifierType: 'EMAIL',
      identifier: 'admin@example.test',
      password: `pw-${randomBytes(8).toString('hex')}`,
      user: { id: 9001, nickname: '验收管理员', role: 'ADMIN', email: 'admin@example.test' },
    },
  ]
}
