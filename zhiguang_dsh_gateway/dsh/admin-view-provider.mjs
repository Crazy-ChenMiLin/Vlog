// Host-side building block, not mounted by the gateway. Only a trusted
// instance-local control plane may call grant/revoke; HTTP can only authenticate.
import { randomBytes } from 'node:crypto'
import { ADMIN_VIEW_KIND, createAdminViewPolicy } from './admin-view-policy.mjs'

export function registerAdminViewProvider(ctx, { listWorkspaceIds, listSessionIds }) {
  const grants = new Map()
  const active = new Set()
  const removePolicy = ctx.remoteAccess.registerPolicy(ADMIN_VIEW_KIND, createAdminViewPolicy({
    isAdmitted: principal => active.has(principal), listWorkspaceIds, listSessionIds,
  }))
  const unregister = ctx.connection.authentication.register({ authenticate({ headers }) {
    const token = headers instanceof Headers ? headers.get('x-zhiguang-admin-view') : headers['x-zhiguang-admin-view']
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(token)) return undefined
    const entry = grants.get(token)
    if (!entry || entry.peer.signal.aborted) return undefined
    return entry.peer
  } })
  let closed = false
  async function revoke(token) {
    const entry = grants.get(token)
    if (!entry) return
    grants.delete(token)
    active.delete(entry.principal)
    clearTimeout(entry.timer)
    try { ctx.remoteAccess.invalidate(entry.principal) } finally { await entry.peer.dispose() }
  }
  return {
    grant({ ttlMs = 30_000 } = {}) {
      if (closed || grants.size >= 16 || !Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 60_000) {
        throw new Error('Invalid or unavailable DSH viewer lease')
      }
      const token = randomBytes(32).toString('base64url')
      const principal = Object.freeze({ kind: ADMIN_VIEW_KIND, viewId: randomBytes(16).toString('hex') })
      const peer = ctx.connection.createPeer({ principal, interactions: 'none' })
      const timer = setTimeout(() => { void revoke(token).catch(() => {}) }, ttlMs)
      timer.unref()
      active.add(principal)
      grants.set(token, { principal, peer, timer })
      return token
    },
    revoke,
    async close() {
      if (closed) return
      closed = true
      await Promise.allSettled([...grants.keys()].map(revoke))
      try { await unregister() } finally { removePolicy() }
    },
  }
}
