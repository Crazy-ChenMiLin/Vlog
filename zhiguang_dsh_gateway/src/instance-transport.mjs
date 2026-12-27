import path from 'node:path'

// The socket path is returned by a trusted instance manager, never by a browser.
export function instanceTransport(instance) {
  if (instance.socketPath !== undefined) {
    if (typeof instance.socketPath !== 'string' || !path.posix.isAbsolute(instance.socketPath)
        || path.posix.normalize(instance.socketPath) !== instance.socketPath
        || instance.socketPath.includes('\0') || Buffer.byteLength(instance.socketPath) > 100) {
      throw new Error('Invalid private DSH socket path')
    }
    return { authority: 'localhost', origin: 'http://localhost', target: { socketPath: instance.socketPath } }
  }
  if (!Number.isInteger(instance.port) || instance.port < 1 || instance.port > 65535) {
    throw new Error('Invalid local DSH port')
  }
  const authority = `127.0.0.1:${instance.port}`
  return { authority, origin: `http://${authority}`, target: { host: '127.0.0.1', port: instance.port } }
}
