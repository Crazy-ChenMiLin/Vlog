import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccountRegistry } from '../src/accounts.mjs'
import { ZhiguangAuthClient } from '../src/auth-client.mjs'

test('adjacent Java Long identifiers over the JS safe range stay isolated across login and me', async () => {
  const registry = new AccountRegistry()
  for (const id of ['9007199254740992', '9007199254740993']) {
    const auth = new ZhiguangAuthClient({ baseUrl: 'http://localhost', fetchImpl: async url => {
      const user = `{"id":${id},"role":"USER"}`
      return new Response(url.endsWith('/me') ? user : `{"user":${user},"token":{"accessToken":"access","refreshToken":"refresh"}}`)
    } })
    const { user, tokens } = await auth.login({ identifierType: 'EMAIL', identifier: 'test@example.test', password: 'test' })
    assert.equal(user.id, id)
    assert.equal((await auth.me(tokens.accessToken)).id, id)
    assert.equal(registry.touch(user).key, `u${id}`)
  }
  assert.equal(registry.list().length, 2)
  assert.throws(() => registry.touch({ id: 9007199254740992 }), /valid account ID/u)
})

test('auth transport accepts only HTTPS or local fixtures and does not follow redirects', async () => {
  for (const baseUrl of ['http://auth.example.test', 'https://name@auth.example.test', 'https://auth.example.test/path', 'https://auth.example.test/?x=1']) {
    assert.throws(() => new ZhiguangAuthClient({ baseUrl }), /trusted HTTPS origin/u)
  }
  for (const baseUrl of ['http://127.0.0.1:18081', 'http://[::1]:18081']) {
    assert.doesNotThrow(() => new ZhiguangAuthClient({ baseUrl }))
  }
  const auth = new ZhiguangAuthClient({ baseUrl: 'https://auth.example.test/', fetchImpl: async (url, options) => {
    assert.equal(url, 'https://auth.example.test/api/v1/auth/login')
    assert.equal(options.redirect, 'error')
    throw new TypeError('redirect rejected by transport')
  } })
  await assert.rejects(auth.login({ identifierType: 'EMAIL', identifier: 'test@example.test', password: 'fixture' }), { name: 'AuthUpstreamError', status: 503 })
})

test('auth rejects an oversized streaming response even without Content-Length', async () => {
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(33 * 1024).fill(32)) },
    cancel() { cancelled = true },
  })
  const auth = new ZhiguangAuthClient({ baseUrl: 'http://127.0.0.1', fetchImpl: async () => new Response(stream) })
  await assert.rejects(auth.me('test-only'), { name: 'AuthUpstreamError', status: 502 })
  assert.equal(cancelled, true)
})
