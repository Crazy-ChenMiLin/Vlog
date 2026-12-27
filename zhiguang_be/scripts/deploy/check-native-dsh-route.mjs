// Release preflight: an SPA fallback can return 200, so check both route identity and auth behavior.
const domain = process.argv[2]
if (!domain || !/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/u.test(domain)) throw new Error('Invalid release domain')
const origin = `https://${domain}`
const request = (path, init) => fetch(origin + '/native-dsh/' + path, {
  ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
})
const health = await request('healthz')
if (!health.ok || !health.headers.get('content-type')?.startsWith('application/json')) throw new Error('Native DSH gateway is not routed')
const status = await health.json()
if (!status.ok || status.service !== 'zhiguang-dsh-gateway' || status.modelMode !== 'external-runtime'
    || status.accountIsolation !== 'server-session+preprovisioned-instance-routing') throw new Error('Expected provisioned native DSH gateway, not the local preview')
if (!Number.isInteger(status.provisionedTenants) || status.provisionedTenants < 1) throw new Error('Native DSH has no provisioned tenants; keep the site entry disabled')
const denied = await request('auth/exchange', { method: 'POST', headers: { Origin: origin, Accept: 'application/json' } })
if (denied.status !== 401 || denied.headers.has('set-cookie') || !denied.headers.get('content-type')?.startsWith('application/json')
    || (await denied.json()).error !== 'unauthenticated') throw new Error('Native DSH exchange did not require site authentication')
console.log('Native DSH release preflight passed (routing only; does not verify tenant admission)')
