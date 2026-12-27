// DSH host plugin for the per-account instance boundary.
// It runs inside each isolated DSH instance and complements server-side HTTP authorization:
//  - keeps agent file tools inside the account workspace;
//  - removes shell / host-control surfaces from the model tool list;
//  - rejects workspace registration outside the account workspace;
//  - makes host plugin management mutation APIs fail closed.
import fs from 'node:fs'
import path from 'node:path'

export const name = 'zhiguang-account-guard'
export const inject = ['tools', 'workspaceRegistry', 'pluginManager']

const FS_PATH_KEYS = {
  read: ['file_path'],
  read_image: ['file_path'],
  write: ['file_path'],
  edit: ['file_path'],
  glob: ['path'],
  grep: ['path'],
}

// The model-visible tool list is an allow-list. Shell, arbitrary patch, host inspection,
// plugin management, workflow execution, network fetch/search and unknown added tools are denied.
const ALLOWED_TOOLS = new Set([
  'read', 'read_image', 'write', 'edit', 'glob', 'grep',
  'ask_user_question',
  'create_goal', 'get_goal', 'update_goal',
  'schedule_create', 'schedule_edit', 'schedule_list', 'schedule_view',
  'skill',
  'subagent', 'subagent_fork', 'send_message', 'list_agents', 'list_subagent_models', 'wait_agent',
  'todo_write', 'present',
  'job_list', 'job_output',
])

function nearestExistingRealpath(candidate) {
  let current = candidate
  for (let i = 0; i < 40; i++) {
    try {
      return fs.realpathSync(current)
    } catch {
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  return path.resolve(candidate)
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
}

export function apply(ctx, config) {
  const configured = config?.workspaceRoot
  if (typeof configured !== 'string' || !path.isAbsolute(configured)) {
    throw new Error('zhiguang-account-guard: workspaceRoot must be an absolute path')
  }
  const root = path.resolve(configured)
  // The DSH client creates the default workspace on first page load. The guard must not
  // create it earlier, otherwise DSH sees an already existing workspace and skips auto-selection.
  const rootExistingReal = nearestExistingRealpath(root)

  const allowsPath = (raw) => {
    if (typeof raw !== 'string' || raw.trim() === '') return false
    const candidate = path.resolve(root, raw)
    if (!isWithin(root, candidate)) return false
    return isWithin(rootExistingReal, nearestExistingRealpath(candidate))
  }

  // Plugin management stays mounted as a service because shipped agent presets reference it,
  // but every mutating operation is refused. The UI and model tool entry are separately disabled.
  const pluginManager = ctx.get('pluginManager')
  if (pluginManager) {
    for (const method of [
      'setVersionExemption', 'setPluginEnabled', 'setBundleEnabled',
      'installBundle', 'removeBundle', 'updateBundle',
    ]) {
      if (typeof pluginManager[method] === 'function') {
        pluginManager[method] = async () => {
          throw new Error('PLUGIN_MANAGER_DENIED: plugin management is disabled in multi-account isolation mode')
        }
      }
    }
  }

  const registry = ctx.workspaceRegistry
  if (registry && typeof registry.create === 'function') {
    const originalCreate = registry.create.bind(registry)
    registry.create = async (workspacePath, title) => {
      if (!allowsPath(workspacePath)) {
        throw new Error('WORKSPACE_DENIED: workspace is outside the account boundary')
      }
      return originalCreate(workspacePath, title)
    }
  }

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (!ALLOWED_TOOLS.has(exec.name)) {
      return { kind: 'deny', reason: `工具 ${exec.name} 在知光多账号隔离配置中被禁用。` }
    }
    const keys = FS_PATH_KEYS[exec.name]
    if (keys) {
      const args = exec.arguments ?? {}
      for (const key of keys) {
        const value = args[key]
        if (value === undefined && (exec.name === 'glob' || exec.name === 'grep')) continue
        if (!allowsPath(value)) {
          return { kind: 'deny', reason: `路径超出当前账号的工作区边界：${String(value ?? '')}` }
        }
      }
    }
    return next()
  })
}
