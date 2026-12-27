import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolveCli, runDsh } from './dsh-runner.mjs';

const maxBytes = 256 * 1024;
const maxHistory = 41;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const apiToken = /^[!-~]{32,256}$/;

function write(res, code, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': data.length });
  res.end(data);
}

function parseInput(b) {
  if (!b || typeof b.ownerId !== 'string' || !/^[1-9]\d{0,18}$/.test(b.ownerId)) return null;
  if (b.mode === 'project-text') {
    if (typeof b.projectId !== 'string' || !uuid.test(b.projectId)
      || typeof b.instruction !== 'string' || !b.instruction.trim() || b.instruction.length > 8000
      || Object.keys(b).some(key => !['mode', 'ownerId', 'projectId', 'instruction'].includes(key))) return null;
    // The backend has checked project ownership; IDs are never inserted into prompts or paths.
    return { mode: 'project-text', messages: [{ role: 'user', content: b.instruction }] };
  }
  // Legacy backends omit mode; new callers may spell out the same conversation contract.
  if ((b.mode !== undefined && b.mode !== 'conversation')
    || typeof b.conversationId !== 'string' || !uuid.test(b.conversationId)
    || !Array.isArray(b.messages) || b.messages.length < 1 || b.messages.length > maxHistory
    || b.messages.length % 2 !== 1) return null;
  if (!b.messages.every((m, i) => m?.role === (i % 2 === 0 ? 'user' : 'assistant')
    && typeof m.content === 'string' && m.content.trim() && m.content.length <= 12000)) return null;
  return { mode: 'conversation', messages: b.messages.map(({ role, content }) => ({ role, content })) };
}

export function workerServer({ token, run, limit = 4 }) {
  if (!apiToken.test(token ?? '') || !Number.isInteger(limit) || limit < 1 || limit > 16) throw new Error('Invalid worker configuration');
  const expected = Buffer.from(`Bearer ${token}`);
  let active = 0;
  const server = createServer({ headersTimeout: 5000, requestTimeout: 10000, maxHeaderSize: 8192 }, async (req, res) => {
    const supplied = Buffer.from(req.headers.authorization ?? '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      req.resume(); return write(res, 401, { code: 'unauthorized' });
    }
    if (req.method !== 'POST' || req.url !== '/v1/run') { req.resume(); return write(res, 404, { code: 'not_found' }); }
    if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] ?? '')) { req.resume(); return write(res, 415, { code: 'unsupported_media_type' }); }
    if (Number(req.headers['content-length']) > maxBytes) { req.resume(); return write(res, 413, { code: 'payload_too_large' }); }
    if (active >= limit) { req.resume(); return write(res, 503, { code: 'worker_busy' }); }
    active++;
    try {
      let bytes = 0;
      const chunks = [];
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > maxBytes) return write(res, 413, { code: 'payload_too_large' });
        chunks.push(chunk);
      }
      let data;
      try { data = parseInput(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { /* malformed JSON */ }
      if (!data) return write(res, 400, { code: 'invalid_request' });
      try {
        const content = await run(data.messages, data.mode);
        if (typeof content !== 'string' || !content.trim() || content.length > 12000) throw new Error('Invalid worker response');
        write(res, 200, { content });
      } catch { write(res, 503, { code: 'worker_unavailable' }); }
    } catch {
      if (!res.headersSent && !res.destroyed) write(res, 400, { code: 'invalid_request' });
    } finally { active--; }
  });
  server.maxConnections = 32;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { AGENT_WORKSPACE_WORKER_TOKEN: token, DEEPSEEK_API_KEY: apiKey, DEEPSEEK_BASE_URL: baseUrl,
    DSH_MODEL: model = 'deepseek-v4-flash', PORT: port = '18740', BIND_HOST: host = '127.0.0.1' } = process.env;
  if (!apiKey?.trim() || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid worker configuration');
  if (baseUrl && (new URL(baseUrl).protocol !== 'https:' || new URL(baseUrl).username || new URL(baseUrl).password)) throw new Error('Invalid model endpoint');
  const cli = resolveCli();
  workerServer({ token, run: (messages, mode) => runDsh({ messages, mode, cli, apiKey, model, baseUrl }) }).listen(Number(port), host);
}
