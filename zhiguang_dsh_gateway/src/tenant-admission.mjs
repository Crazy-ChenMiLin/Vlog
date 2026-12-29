// Only the gateway's authenticated identity may enter this coordinator. It owns no Docker or model credential.
export function createTenantAdmission({ provision, maxInFlight = 2, timeoutMs = 8000 }) {
  if (typeof provision !== 'function' || !Number.isSafeInteger(maxInFlight) || maxInFlight < 1 || maxInFlight > 16
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) throw new TypeError('Invalid tenant admission limits')
  const pending = new Map()
  return { admit(accountKey) {
    if (typeof accountKey !== 'string' || !/^u[1-9][0-9]{0,18}$/u.test(accountKey)) throw new TypeError('Invalid tenant account key')
    const active = pending.get(accountKey)
    if (active) return active
    if (pending.size >= maxInFlight) return Promise.resolve('busy')
    let timer
    const controller = new AbortController()
    const task = Promise.resolve().then(() => provision(accountKey, controller.signal)).then(state => {
      if (!['ready', 'pending', 'capacity', 'unapproved'].includes(state)) throw new Error('Invalid tenant provisioner response')
      return state
    })
    const wait = Promise.race([task, new Promise(resolve => {
      timer = setTimeout(() => { resolve('pending'); controller.abort() }, timeoutMs)
    })])
    // Keep the slot reserved until the operation actually settles even if the HTTP deadline passes.
    pending.set(accountKey, wait)
    const finish = () => { clearTimeout(timer); pending.delete(accountKey) }
    void task.then(finish, finish)
    return wait
  } }
}
