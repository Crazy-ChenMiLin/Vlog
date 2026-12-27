import { createHash } from 'node:crypto'

export function accountKeyFor(userId) {
  const raw = String(userId)
  if (!/^[A-Za-z0-9_-]{1,32}$/u.test(raw)) {
    return 'h' + createHash('sha256').update(raw).digest('hex').slice(0, 16)
  }
  return 'u' + raw
}

export function normalizeRole(role) {
  return String(role ?? '').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'USER'
}

export class AccountRegistry {
  #accounts = new Map()

  touch(user) {
    if (user === null || typeof user !== 'object') throw new Error('Invalid user identity from auth service')
    if ((typeof user.id !== 'string' && !Number.isSafeInteger(user.id)) || !/^[1-9][0-9]{0,18}$/u.test(String(user.id))) {
      throw new Error('Auth service did not return a valid account ID')
    }
    const userId = String(user.id)
    const key = accountKeyFor(userId)
    const existing = this.#accounts.get(key)
    if (existing && existing.userId !== userId) throw new Error('Account key collision')
    const record = {
      key,
      userId,
      nickname: typeof user.nickname === 'string' && user.nickname.trim() ? user.nickname.trim().slice(0, 80) : `账号 ${userId}`,
      role: normalizeRole(user.role),
      firstSeenAt: existing?.firstSeenAt ?? new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
    }
    this.#accounts.set(key, record)
    return record
  }

  get(key) {
    return this.#accounts.get(key)
  }

  list() {
    return [...this.#accounts.values()].sort((a, b) => a.userId.localeCompare(b.userId))
  }
}
