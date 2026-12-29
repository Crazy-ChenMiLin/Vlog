import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { createPrivateAdminViewIssuer } from './private-admin-view-issuer.mjs'
import { instanceTransport } from './instance-transport.mjs'

const READ_ACTIONS = new Set(['workspace/follow', 'session/list', 'session/page', 'session/projections'])
const MAX_BODY = 2 * 1024 * 1024

function request(socketPath, route, headers, signal, body) {
  return new Promise((resolve, reject) => {
    const content = body === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    const req = http.request({ socketPath, path: route, method: body === undefined ? 'GET' : 'POST', signal, agent: false,
      headers: { Host: 'localhost', Origin: 'http://localhost', ...content, ...headers },
    }, async res => {
      if (res.statusCode !== 200) {
        res.destroy()
        reject(new Error('Native tenant did not accept readiness request'))
        return
      }
      try {
        const chunks = []
        let size = 0
        for await (const chunk of res) {
          size += chunk.length
          if (size > MAX_BODY) throw new Error('Native tenant readiness response exceeds limit')
          chunks.push(chunk)
        }
        const type = res.headers['content-type']?.split(';', 1)[0].trim().toLowerCase()
        resolve({ type, text: Buffer.concat(chunks, size).toString('utf8') })
      } catch (error) { reject(error) }
    })
    req.on('error', reject)
    req.end(body)
  })
}

async function listSessions(socketPath, headers, signal) {
  const rpcId = randomUUID()
  const { type, text } = await request(socketPath, '/api/session/list', headers, signal,
    JSON.stringify({ type: 'client-request', rpcId, method: 'session/list', payload: { args: { _request: {} } } }))
  if (type !== 'application/json') throw new Error('Invalid native tenant readiness RPC')
  const reply = JSON.parse(text)
  if (reply?.rpcId !== rpcId || reply.result?.ok !== true) throw new Error('Native tenant session listing failed')
}

// Management plane only. `instances` must be a validated candidate inventory,
// loaded as the gateway UID; do not pass browser input or an unvalidated binding.
// This proves liveness and expected read-only grants without creating sessions,
// invoking models, or logging any credential, response body or session metadata.
export async function verifyTenantRuntime(instances, key, { signal, timeoutMs = 8000 } = {}) {
  if (typeof key !== 'string' || !/^u[1-9][0-9]{0,18}$/u.test(key) || !Number.isSafeInteger(timeoutMs)
      || timeoutMs < 1 || timeoutMs > 30_000) throw new TypeError('Invalid tenant readiness options')
  const requestSignal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])])
  let lease
  try {
    requestSignal.throwIfAborted()
    const { socketPath, cookie } = await instances.ensure({ key })
    instanceTransport({ socketPath })
    if (typeof socketPath !== 'string' || typeof cookie !== 'string' || !cookie.includes('=')) throw new Error('Missing owner credential')
    await listSessions(socketPath, { Cookie: cookie }, requestSignal)
    const issuer = createPrivateAdminViewIssuer(instances.viewerEndpoints)
    requestSignal.throwIfAborted()
    // The issuer independently bounds each control request, including cleanup
    // after an aborted readiness check. Never include the owner cookie here.
    lease = await issuer.issue({ accountKey: key })
    const headers = { 'X-Zhiguang-Admin-View': lease.token }
    const { type, text } = await request(socketPath, '/', headers, requestSignal)
    const baseline = text.match(/globalThis\["__DSH_REMOTE_ACCESS__"\]\s*=\s*(\{[^<]+\})\s*<\/script>/u)?.[1]
    const access = type === 'text/html' && baseline ? JSON.parse(baseline) : null
    if (access?.type !== 'baseline' || access.owner !== false || !Array.isArray(access.grants)
        || !access.grants.every(grant => Array.isArray(grant?.actions) && grant.actions.every(action => READ_ACTIONS.has(action)))
        || !access.grants.some(grant => grant.actions.includes('session/list'))) throw new Error('Unexpected native viewer grants')
    await listSessions(socketPath, headers, requestSignal)
  } catch {
    // JSON parse errors and transport errors can contain private payloads/paths.
    // Surface only stable, non-sensitive messages to a future worker/logger.
    throw new Error('Tenant owner/viewer readiness verification failed')
  } finally {
    if (lease) {
      try { await lease.revoke() } catch { throw new Error('Tenant viewer readiness lease revocation failed') }
    }
  }
  if (requestSignal.aborted) throw new Error('Tenant readiness verification timed out or was aborted')
}
