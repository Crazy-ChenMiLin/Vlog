import { createPrivateAdminViewIssuer } from './private-admin-view-issuer.mjs'

// One immutable validated snapshot at a time; no direct filesystem/network trust here.
export async function createTenantInventory({ load, createViewerIssuer = createPrivateAdminViewIssuer }) {
  if (typeof load !== 'function') throw new TypeError('Expected a validated inventory loader')
  const loadSnapshot = async () => {
    const instances = await load()
    return { instances, viewer: createViewerIssuer(instances.viewerEndpoints) }
  }
  let active = await loadSnapshot()
  let reloading
  const instances = {
    has: key => active.instances.has(key),
    keys: () => active.instances.keys(),
    get: key => active.instances.get(key),
    statusFor: key => active.instances.statusFor(key),
    ensure: (account, options) => active.instances.ensure(account, options),
    stopAll: async () => {},
  }
  const viewer = { issue: request => active.viewer.issue(request) }
  return { instances, viewer, reload() {
    if (reloading) return reloading
    reloading = loadSnapshot().then(next => {
      // First-use registration is append-only. Revoking access or remapping a live
      // tenant requires coordinated session/socket invalidation, not hot replacement.
      for (const key of active.instances.keys()) {
        if (!active.instances.sameBinding(key, next.instances)) throw new Error('Live tenant bindings cannot change during admission')
      }
      active = next
      return instances.keys().length
    }).finally(() => { reloading = undefined })
    return reloading
  } }
}
