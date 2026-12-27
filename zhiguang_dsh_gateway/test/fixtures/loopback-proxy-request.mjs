import http from 'node:http'

// Simulate the private reverse proxy. fetch controls Host itself on some Node versions.
export function proxyRequest(url, origin, { method = 'GET', body, headers, signal } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, signal, headers: {
      Host: new URL(origin).host, 'X-Forwarded-Proto': 'https', ...headers,
      ...(body !== undefined ? { 'Content-Length': Buffer.byteLength(body) } : {}),
    } }, res => {
      const fields = new Headers()
      for (let i = 0; i < res.rawHeaders.length; i += 2) fields.append(res.rawHeaders[i], res.rawHeaders[i + 1])
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => resolve(new Response([204, 304].includes(res.statusCode) ? null : Buffer.concat(chunks), {
        status: res.statusCode, headers: fields,
      })))
    })
    req.on('error', reject)
    req.end(body)
  })
}
