// Optional host plugin for isolated acceptance instances. Never mount on existing admin DSH.
import path from 'node:path'
import { registerAdminViewProvider } from './admin-view-provider.mjs'
import { serveAdminViewControl } from './admin-view-control.mjs'

export const name = 'zhiguang-admin-view-host'
export const inject = ['connection', 'connection.authentication', 'remoteAccess', 'workspaceRegistry']

export function apply(ctx, config) {
  if (typeof config?.controlSocket !== 'string' || !path.posix.isAbsolute(config.controlSocket)
      || !config.controlSocket.endsWith('.sock')) throw new Error('Missing private viewer control socket')
  // Restrict discovery to this instance's registered workspace memberships, not arbitrary IDs.
  const provider = registerAdminViewProvider(ctx, {
    listWorkspaceIds: () => ctx.workspaceRegistry.list().map(workspace => workspace.id),
    listSessionIds: () => [...new Set(ctx.workspaceRegistry.list().flatMap(workspace => workspace.sessionIds))],
  })
  const ready = serveAdminViewControl({ socketPath: config.controlSocket, provider })
  ctx.effect(() => async () => {
    try { await (await ready)() } catch { await provider.close() }
  }, 'zhiguang viewer private control')
  return ready.then(() => undefined, async error => { await provider.close(); throw error })
}
