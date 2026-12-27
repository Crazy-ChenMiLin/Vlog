import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { AccountRegistry } from '../src/accounts.mjs'
import { loadConfig } from '../src/config.mjs'
import { DshGateway } from '../src/gateway.mjs'

async function listen(t, handler) {
  const server = http.createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  return server
}

test('same-origin proxy preserves DSH mount, asset routing and account boundary', async t => {
  const requests = []
  const native = await listen(t, (req, res) => {
    requests.push({ url: req.url, cookie: req.headers.cookie, authorization: req.headers.authorization })
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: `http://127.0.0.1:${native.address().port}/asset.js` }).end()
    } else if (req.url === '/asset.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' }).end('/* native fixture */')
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'upstream-owner=hidden' })
        .end('<base href="./"><title>DeepSeek Harness</title><script src="asset.js"></script>')
    }
  })
  let gateway
  const site = await listen(t, (req, res) => {
    if (!req.url.startsWith('/native-dsh/')) return res.writeHead(200).end('Zhiguang fixture')
    const upstream = http.request(gateway.address + req.url, { method: req.method, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers)
      reply.pipe(res)
    })
    upstream.on('error', () => res.writeHead(502).end())
    req.pipe(upstream)
  })
  const siteOrigin = `http://127.0.0.1:${site.address().port}`
  gateway = new DshGateway(loadConfig({}, { port: 0, mountPath: '/native-dsh', allowAccessTokenExchange: true }), {
    logger: () => {}, registry: new AccountRegistry(),
    authClient: { async me() { return { id: '41', role: 'USER' } } },
    instanceManager: { async stopAll() {}, async ensure(account) {
      assert.equal(account.key, 'u41')
      return { key: 'u41', port: native.address().port, cookie: 'upstream-owner=fixture' }
    } },
  })
  t.after(() => gateway.close())
  await gateway.start()
  // Set the browser origin explicitly for the disposable reverse proxy fixture.
  gateway.gatewayOrigin = siteOrigin
  const exchange = await fetch(`${siteOrigin}/native-dsh/auth/exchange`, { method: 'POST', redirect: 'error', headers: {
    Origin: siteOrigin, Accept: 'application/json', Authorization: 'Bearer fixture-access',
  } })
  assert.equal(exchange.status, 200)
  const cookie = exchange.headers.getSetCookie()[0].split(';')[0]
  const { location } = await exchange.json()
  const owner = `${siteOrigin}/native-dsh${location}`
  const get = url => fetch(url, { redirect: 'manual', headers: { Cookie: cookie, Authorization: 'Bearer browser-only' } })
  const page = await get(owner)
  assert.equal(page.status, 200)
  assert.deepEqual(page.headers.getSetCookie(), [])
  assert.match(await page.text(), /<base href="\.\/">/u)
  assert.match(await (await get(new URL('asset.js', owner))).text(), /native fixture/u)
  assert.equal((await get(new URL('redirect', owner))).headers.get('location'), '/native-dsh/accounts/u41/asset.js')
  assert.equal((await get(`${siteOrigin}/native-dsh/accounts/u42/`)).status, 403)
  assert.deepEqual(requests, ['/', '/asset.js', '/redirect'].map(url => ({ url, cookie: 'upstream-owner=fixture', authorization: undefined })))
})
