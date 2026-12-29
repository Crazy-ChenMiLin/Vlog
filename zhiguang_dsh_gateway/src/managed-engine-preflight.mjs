// Query only the fields needed for a staging engine check. Do not emit full
// engine metadata, image environment variables, or command output.
const ENGINE_FIELDS = '{{.OSType}} {{.CgroupVersion}} {{.MemoryLimit}} {{.SwapLimit}} {{.CpuCfsQuota}} {{.PidsLimit}} {{json .SecurityOptions}}'

export async function verifyManagedEngine({ run, image, signal = AbortSignal.timeout(30_000) }) {
  if (typeof run !== 'function' || !/^sha256:[a-f0-9]{64}$/u.test(image ?? '')) throw new TypeError('Expected a pinned local image ID')
  signal.throwIfAborted()
  const info = await run(['info', '--format', ENGINE_FIELDS], signal)
  const options = /^linux 2 true true true true (\[[^\r\n]*\])$/u.exec(info)?.[1]
  let security
  try { if (options) security = JSON.parse(options) } catch { /* Invalid reports fail closed. */ }
  if (!Array.isArray(security) || !security.some(item => typeof item === 'string' && item.split(',').includes('name=rootless'))) {
    throw new Error('Engine must be rootless Linux with cgroup v2 and memory, swap, CPU quota and PID limits')
  }
  signal.throwIfAborted()
  if (await run(['image', 'inspect', '--format', '{{.Id}}', image], signal) !== image) throw new Error('Pinned runtime image is not present in the authorized local engine')
  signal.throwIfAborted()
}
