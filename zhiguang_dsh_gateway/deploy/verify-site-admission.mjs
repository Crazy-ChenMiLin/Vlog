// Operator acceptance with short-lived, approved test access tokens supplied over stdin.
// Do not enter passwords here. Never logs tokens, cookies, or returned page contents.
import assert from 'node:assert/strict'

const origin = process.argv[2]
const url = new URL(origin)
if (url.protocol !== 'https:' || url.origin !== origin) throw new Error('Expected exact HTTPS site origin')
const request = (route, options) => fetch(`${origin}/native-dsh${route}`, {
  ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12_000),
})
const health = await request('/healthz')
if (!health.ok || !health.headers.get('content-type')?.startsWith('application/json')) throw new Error('Site does not route to the native DSH gateway')
const status = await health.json()
if (status.service !== 'zhiguang-dsh-gateway' || status.modelMode !== 'external-runtime' || status.provisionedTenants < 2
  || !Number.isInteger(status.provisionedTenants)) throw new Error('At least two isolated tenants must be provisioned before account acceptance')

const chunks = []
let size = 0
for await (const chunk of process.stdin) {
  size += chunk.length
  if (size > 16_384) throw new Error('Acceptance input exceeds limit')
  chunks.push(chunk)
}
let input
try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new Error('Invalid acceptance input JSON') }
const tokens = [input?.a, input?.b, input?.admin]
if (new Set(tokens).size !== 3 || tokens.some(token => typeof token !== 'string' || !/^[A-Za-z0-9._~-]{1,4096}$/u.test(token))) {
  throw new Error('Expected three distinct approved site access tokens')
}
const expected = [input?.accountA, input?.accountB]
if (expected[0] === expected[1] || expected.some(id => typeof id !== 'string' || !/^[1-9][0-9]{0,18}$/u.test(id))) throw new Error('Expected two exact account IDs')
async function exchange(token, expectedLocation) {
  const response = await request('/auth/exchange', { method: 'POST', headers: { Origin: origin, Accept: 'application/json', Authorization: `Bearer ${token}` } })
  assert.equal(response.status, 200, 'site exchange must succeed')
  assert.ok((await response.json()).location === expectedLocation, 'exchange destination did not match expected account')
  const cookies = response.headers.getSetCookie()
  assert.ok(cookies.length === 1 && cookies[0].startsWith('zg_dsh_sid=') && /; Secure(?:;|$)/iu.test(cookies[0])
    && /; HttpOnly(?:;|$)/iu.test(cookies[0]), 'secure site session cookie required')
  return cookies[0].split(';', 1)[0]
}
const routes = expected.map(id => `/accounts/u${id}/`)
const cookies = []
try {
  for (let i = 0; i < tokens.length; i++) cookies.push(await exchange(tokens[i], i === 2 ? '/admin' : routes[i]))
  const get = (route, cookie) => request(route, { headers: { Cookie: cookie, Accept: 'application/json' } })
  for (let i = 0; i < 2; i++) {
    const own = await get(routes[i], cookies[i]); assert.equal(own.status, 200)
    assert.ok((await own.text()).includes('<title>DeepSeek Harness</title>'), 'expected original DSH, not the Zhiguang shell')
    assert.equal((await get(routes[1 - i], cookies[i])).status, 403)
    assert.equal((await get('/admin', cookies[i])).status, 403)
    const viewer = `/admin/view/u${expected[i]}`
    const page = await get(viewer + '/', cookies[2]); assert.equal(page.status, 200)
    const baseline = (await page.text()).match(/globalThis\["__DSH_REMOTE_ACCESS__"\]\s*=\s*(\{[^<]+\})\s*<\/script>/u)?.[1]
    let access
    try { access = JSON.parse(baseline) } catch { throw new Error('Original DSH viewer page did not include a readable authorization snapshot') }
    assert.ok(access?.owner === false, 'viewer must not be owner')
    const rpc = async (method, args) => {
      const response = await request(`${viewer}/api/${method}`, { method: 'POST', headers: { Origin: origin, Cookie: cookies[2], 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: 'site-admission-check', method, payload: { args } }) })
      assert.equal(response.status, 200)
      return (await response.json()).result
    }
    assert.equal((await rpc('session/list', { _request: {} })).ok, true)
    // Use an existing read-only operator; never send a user prompt or change tenant data.
  }
  console.log('Site admission passed: original DSH, both account boundaries, and non-owner administrator read access')
} finally {
  await Promise.allSettled(cookies.map(cookie => request('/auth/end-site-session', { method: 'POST', headers: { Origin: origin, Cookie: cookie } })))
}
