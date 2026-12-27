import { randomBytes } from 'node:crypto'

export const SESSION_COOKIE = 'zg_dsh_sid'

export function parseCookies(header) {
  const result = Object.create(null)
  if (typeof header !== 'string') return result
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (key && !(key in result)) {
      try { result[key] = decodeURIComponent(value) } catch { result[key] = value }
    }
  }
  return result
}

export class SessionStore {
  #sessions = new Map()

  constructor({ ttlMs }) {
    this.ttlMs = ttlMs
  }

  create(account, tokens) {
    const sid = randomBytes(32).toString('base64url')
    const now = Date.now()
    const session = {
      sid,
      csrf: randomBytes(24).toString('base64url'),
      accountKey: account.key,
      userId: account.userId,
      nickname: account.nickname,
      role: account.role,
      tokens: { ...tokens },
      createdAt: now,
      expiresAt: now + this.ttlMs,
      adminVerifiedAt: 0,
    }
    this.#sessions.set(sid, session)
    return session
  }

  get(sid) {
    if (typeof sid !== 'string' || !sid) return undefined
    const session = this.#sessions.get(sid)
    if (!session) return undefined
    if (session.expiresAt <= Date.now()) {
      this.#sessions.delete(sid)
      return undefined
    }
    return session
  }

  fromRequest(request) {
    const cookies = parseCookies(request.headers.cookie)
    return this.get(cookies[SESSION_COOKIE])
  }

  delete(sid) {
    if (typeof sid === 'string') this.#sessions.delete(sid)
  }

  get size() {
    return this.#sessions.size
  }
}

export function sessionCookieHeader(request, { secure = false, maxAgeSeconds, cookiePath = '/' }) {
  const parts = [
    `${SESSION_COOKIE}=${request}`,
    `Path=${cookiePath}`,
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function clearSessionCookieHeader(secure = false, cookiePath = '/') {
  const parts = [`${SESSION_COOKIE}=`, `Path=${cookiePath}`, 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (secure) parts.push('Secure')
  return parts.join('; ')
}
