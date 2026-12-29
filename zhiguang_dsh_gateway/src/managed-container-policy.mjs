export const MAX_MEMORY = 768 * 1024 * 1024
export const MAX_PIDS = 100
export const MAX_NANO_CPUS = 1_000_000_000
export const TEMP_DIR_OPTIONS = 'rw,noexec,nosuid,nodev,mode=1777,size=192m'

// Fixed read-only projection of engine metadata; do not fetch Config.Env,
// logs, credentials, or full inspect output. The label alone does not prove
// that the engine stored the requested settings.
const FIELDS = [
  '.Image', '.Config.User', '.Config.WorkingDir', '.Config.Entrypoint', '.Config.Cmd',
  '.HostConfig.Privileged', '.HostConfig.ReadonlyRootfs', '.HostConfig.Memory', '.HostConfig.MemorySwap',
  '.HostConfig.NanoCpus', '.HostConfig.PidsLimit', '.HostConfig.CapAdd', '.HostConfig.CapDrop', '.HostConfig.SecurityOpt',
  '.HostConfig.NetworkMode', '.HostConfig.PortBindings', '.HostConfig.PublishAllPorts', '.HostConfig.PidMode',
  '.HostConfig.IpcMode', '.HostConfig.Devices', '.HostConfig.DeviceRequests', '.HostConfig.Tmpfs', '.HostConfig.RestartPolicy.Name',
  '.Mounts', '.State.Running',
]
export const CONTAINER_POLICY_FORMAT = FIELDS.map(field => `{{json ${field}}}`).concat('{{range $name, $network := .NetworkSettings.Networks}}{{json $name}} {{end}}END').join('\n')

function listEquals(values, expected) {
  return Array.isArray(values) && values.length === expected.length && values.every((item, i) => item === expected[i])
}
const empty = value => value === null || Array.isArray(value) && value.length === 0
const noPorts = value => value === null || value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0

export function verifyContainerPolicy(report, { image, uid, gid, network, mounts }) {
  const invalid = () => new Error('Managed container settings differ from the approved tenant policy')
  let values
  let attached
  try {
    const lines = report.split('\n')
    const names = /^(.*)END$/u.exec(lines.pop())?.[1]
    if (names === undefined) throw invalid()
    attached = JSON.parse(`[${names.trim().split(' ').filter(Boolean).join(',')}]`)
    values = lines.map(line => JSON.parse(line))
  } catch { throw invalid() }
  if (values.length !== FIELDS.length) throw invalid()
  const [localImage, user, workdir, entrypoint, command, privileged, readonly, memory, swap, cpu, pids, capAdd, capDrop, security,
    networkMode, ports, publishAll, pidMode, ipcMode, devices, deviceRequests, tmpfs, restart, actualMounts, running] = values
  if (localImage !== image || user !== `${uid}:${gid}` || workdir !== '/opt/zg-native-dsh'
      || !listEquals(entrypoint, ['node']) || !listEquals(command, ['src/tenant-main.mjs'])
      || privileged !== false || readonly !== true || memory !== MAX_MEMORY || swap !== MAX_MEMORY
      || cpu !== MAX_NANO_CPUS || pids !== MAX_PIDS || !empty(capAdd) || !listEquals(capDrop, ['ALL'])
      || !Array.isArray(security) || security.length !== 1 || !['no-new-privileges:true', 'no-new-privileges=true'].includes(security[0])
      || networkMode !== network || typeof running !== 'boolean' || (!listEquals(attached, [network]) && !(running === false && attached.length === 0))
      || !noPorts(ports) || publishAll !== false || pidMode !== '' || !['', 'private'].includes(ipcMode)
      || !empty(devices) || !empty(deviceRequests) || restart !== 'no' || !tmpfs || Object.keys(tmpfs).length !== 1
      || typeof tmpfs['/tmp'] !== 'string'
      || !listEquals(tmpfs['/tmp'].split(',').sort(), TEMP_DIR_OPTIONS.split(',').sort())) throw invalid()
  if (!Array.isArray(actualMounts)) throw invalid()
  const tmpMount = actualMounts.filter(mount => mount?.Destination === '/tmp')
  if (tmpMount.length > 1 || tmpMount.some(mount => mount.Type !== 'tmpfs') || actualMounts.length !== mounts.length + tmpMount.length) throw invalid()
  for (const { source, target, writable } of mounts) {
    const matches = actualMounts.filter(mount => mount?.Destination === target)
    if (matches.length !== 1 || matches[0].Type !== 'bind' || matches[0].Source !== source || matches[0].RW !== writable
        || matches[0].Propagation !== 'rprivate') throw invalid()
  }
}
