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
