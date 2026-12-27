// Candidate DSH 0.3.0-rc.5 RemoteAccess policy, not mounted by the acceptance gateway.
// Deploy only with a trusted non-owner provider and instance-local resource discovery.
export const ADMIN_VIEW_KIND = 'zhiguang-admin-view'
const globalRead = Object.freeze(['workspace/follow', 'session/list'])
const workspaceRead = Object.freeze(['workspace/follow'])
const sessionRead = Object.freeze(['workspace/follow', 'session/list', 'session/page', 'session/projections'])

export function createAdminViewPolicy({ isAdmitted, listWorkspaceIds, listSessionIds }) {
  const binding = (kind, actions, id) => ({
    role: { name: 'zhiguang-read-only', resource: kind, actions },
    resource: id === undefined ? { kind } : { kind, id },
  })
  return {
    bindings(principal) {
      if (principal?.kind !== ADMIN_VIEW_KIND || isAdmitted(principal) !== true) return []
      return [binding('global', globalRead),
        ...listWorkspaceIds().map(id => binding('workspace', workspaceRead, id)),
        ...listSessionIds().map(id => binding('session', sessionRead, id))]
    },
  }
}
