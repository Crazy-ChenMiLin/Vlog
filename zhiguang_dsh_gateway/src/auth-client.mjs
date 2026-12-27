export class AuthUpstreamError extends Error {
  constructor(message, { status = 502, invalidCredentials = false } = {}) {
    super(message)
    this.name = 'AuthUpstreamError'
    this.status = status
    this.invalidCredentials = invalidCredentials
  }
}

const MAX_AUTH_RESPONSE_BYTES = 64 * 1024

async function readAuthBody(response) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > MAX_AUTH_RESPONSE_BYTES) throw new Error('Auth response exceeds limit')
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    // Cancellation is best effort and must not postpone rejecting the login.
    void reader.cancel().catch(() => {})
    throw new AuthUpstreamError('知光认证响应不可用', { status: 502 })
  } finally {
    reader.releaseLock()
  }
}

export class ZhiguangAuthClient {
  constructor({ baseUrl, timeoutMs = 10_000, fetchImpl = fetch }) {
    const url = new URL(baseUrl)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new Error('Zhiguang auth must use a trusted HTTPS origin or a local HTTP test fixture')
    }
    this.baseUrl = url.origin
    this.timeoutMs = timeoutMs
    this.fetchImpl = fetchImpl
  }

  async #request(path, { method = 'GET', body, accessToken } = {}) {
    const headers = { Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`
    let response
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        redirect: 'error',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch {
      throw new AuthUpstreamError('知光认证服务暂时不可用', { status: 503 })
    }
    let data = null
    const text = await readAuthBody(response)
    if (text) {
      try {
        // Zhiguang emits Java Long IDs as JSON numbers. Preserve the source digits
        // before JavaScript rounding can collapse two adjacent account identities.
        data = JSON.parse(text, (key, value, context) => {
          if (key !== 'id' || typeof value !== 'number') return value
          if (!/^[1-9][0-9]{0,18}$/u.test(context?.source ?? '')) throw new Error('Invalid account ID')
          return context.source
        })
      } catch { data = null }
    }
    return { response, data }
  }

  /** Reuse Zhiguang's password login endpoint (`POST /api/v1/auth/login`). */
  async login({ identifierType, identifier, password }) {
    const { response, data } = await this.#request('/api/v1/auth/login', {
      method: 'POST',
      body: { identifierType, identifier, password },
    })
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) {
        throw new AuthUpstreamError('账号或密码错误', { status: 401, invalidCredentials: true })
      }
      throw new AuthUpstreamError('知光认证服务暂时不可用', { status: 502 })
    }
    if (!data?.user || !data?.token?.accessToken || !data?.token?.refreshToken) {
      throw new AuthUpstreamError('知光认证响应格式异常', { status: 502 })
    }
    return {
      user: data.user,
      tokens: {
        accessToken: data.token.accessToken,
        refreshToken: data.token.refreshToken,
        accessTokenExpiresAt: data.token.accessTokenExpiresAt,
        refreshTokenExpiresAt: data.token.refreshTokenExpiresAt,
      },
    }
  }

  /** Verify the current account and role with Zhiguang (`GET /api/v1/auth/me`). */
  async me(accessToken) {
    const { response, data } = await this.#request('/api/v1/auth/me', { accessToken })
    if (!response.ok) {
      const error = new AuthUpstreamError('当前登录状态已失效', { status: response.status === 401 || response.status === 403 ? 401 : 502 })
      error.unauthorized = response.status === 401 || response.status === 403
      throw error
    }
    if (!data?.id) throw new AuthUpstreamError('知光认证响应格式异常', { status: 502 })
    return data
  }

  async refresh(refreshToken) {
    const { response, data } = await this.#request('/api/v1/auth/token/refresh', {
      method: 'POST',
      body: { refreshToken },
    })
    if (!response.ok || !data?.accessToken || !data?.refreshToken) {
      throw new AuthUpstreamError('当前登录状态已失效', { status: 401 })
    }
    return {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      accessTokenExpiresAt: data.accessTokenExpiresAt,
      refreshTokenExpiresAt: data.refreshTokenExpiresAt,
    }
  }

  async logout(refreshToken) {
    try {
      await this.#request('/api/v1/auth/logout', { method: 'POST', body: { refreshToken } })
    } catch {
      // Logout at the gateway is authoritative for the browser session. Upstream revocation is best effort.
    }
  }
}
