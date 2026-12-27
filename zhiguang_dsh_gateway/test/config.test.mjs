import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config.mjs'

test('the mock-only acceptance build rejects public and wildcard binding', () => {
  assert.equal(loadConfig({}).host, '127.0.0.1')
  for (const host of ['0.0.0.0', '::', '192.0.2.1']) {
    assert.throws(() => loadConfig({ GATEWAY_HOST: host }), /only to 127\.0\.0\.1/u)
  }
  assert.throws(() => loadConfig({ GATEWAY_PUBLIC_ORIGIN: 'https://preview.example.test' }), /cannot use a public origin/u)
  assert.equal(loadConfig({}, { localSiteOrigin: 'http://127.0.0.1:5173' }).localSiteOrigin, 'http://127.0.0.1:5173')
  for (const localSiteOrigin of ['https://preview.example.test', 'http://0.0.0.0:5173', 'http://127.0.0.1:5173/path']) {
    assert.throws(() => loadConfig({}, { localSiteOrigin }), /exact loopback HTTP/u)
  }
})
