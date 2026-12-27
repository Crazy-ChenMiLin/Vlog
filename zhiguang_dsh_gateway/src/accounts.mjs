import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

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

  constructor({ file } = {}) {
    this.file = file
    if (!file) return
    let stored
    try { stored = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
      if (error.code === 'ENOENT') return
      throw error
    }
    if (!Array.isArray(stored) || stored.length > 4096) throw new Error('Invalid account index')
    for (const record of stored) {
      if (!/^[1-9][0-9]{0,18}$/u.test(record?.userId ?? '') || typeof record.userId !== 'string'
        || record.key !== accountKeyFor(record.userId) || this.#accounts.has(record.key)
        || typeof record.nickname !== 'string' || record.nickname.length > 80
        || typeof record.firstSeenAt !== 'string' || typeof record.lastSeenAt !== 'string') {
        throw new Error('Invalid account index entry')
      }
      // Index entries are display metadata only. Roles must be obtained again from auth.
      this.#accounts.set(record.key, { key: record.key, userId: record.userId, nickname: record.nickname,
        role: 'USER', firstSeenAt: record.firstSeenAt, lastSeenAt: record.lastSeenAt })
    }
  }

  #persist(record) {
    if (!this.file) return
    if (this.#accounts.get(record.key)?.nickname === record.nickname) return
    const dir = path.dirname(this.file)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${randomUUID()}.tmp`
    const next = new Map(this.#accounts).set(record.key, record)
    if (next.size > 4096) throw new Error('Account index capacity exceeded')
    const metadata = [...next.values()].map(({ key, userId, nickname, firstSeenAt, lastSeenAt }) => ({ key, userId, nickname, firstSeenAt, lastSeenAt }))
    try {
      fs.writeFileSync(tmp, JSON.stringify(metadata), { mode: 0o600, flag: 'wx' })
      fs.renameSync(tmp, this.file)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }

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
    this.#persist(record)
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
