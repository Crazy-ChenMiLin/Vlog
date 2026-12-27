// Loopback-only fixture using the production worker server, runner and pinned DSH SDK.
// The provider protocol is simulated; invalid or cross-project prompts cannot produce a success artifact.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const [workerRoot, tempRoot] = process.argv.slice(2);
const { workerServer } = await import(pathToFileURL(resolve(workerRoot, 'server.mjs')));
const { resolveCli, runDsh, sdkVersion } = await import(pathToFileURL(resolve(workerRoot, 'dsh-runner.mjs')));
const cli = process.env.ZG_DSH_CLI ? resolve(process.env.ZG_DSH_CLI) : resolveCli();
const manifest = JSON.parse(await readFile(resolve(dirname(cli), '..', 'package.json'), 'utf8'));
if (manifest.name !== '@deepseek-ai/dsh' || manifest.version !== sdkVersion) throw new Error('Use the pinned DSH SDK only');
const token = process.env.ZG_BACKEND_FIXTURE_TOKEN;
const model = 'deepseek-v4-flash';
const fixtures = [
  ['backend-chain-alice-private-instruction', 'Alice result: 文本产物'],
  ['backend-chain-bob-private-instruction', 'Bob result: 第二个产物'],
];

const provider = createServer(async (request, response) => {
  try {
    if (request.method !== 'POST' || !request.url.endsWith('/messages')) return response.writeHead(404).end();
    let input = '';
    for await (const chunk of request) input += chunk;
    const body = JSON.parse(input);
    const user = body.messages.filter(message => message.role === 'user');
    const match = fixtures.filter(([prompt]) => JSON.stringify(user).includes(prompt));
    const wire = JSON.stringify(body);
    if (user.length !== 1 || match.length !== 1 || body.tools?.length || !wire.includes('文本交付物')
        || wire.includes(token) || /[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}/i.test(JSON.stringify(user))) {
      return response.writeHead(400).end();
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const frames = [
      ['message_start', { message: { id: 'msg_fixture', type: 'message', role: 'assistant', content: [], model,
        stop_reason: null, usage: { input_tokens: 8, output_tokens: 0 } } }],
      ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { index: 0, delta: { type: 'text_delta', text: match[0][1] } }],
      ['content_block_stop', { index: 0 }],
      ['message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }],
      ['message_stop', {}],
    ];
    for (const [type, data] of frames) response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    response.end();
  } catch {
    if (!response.headersSent) response.writeHead(400);
    response.end();
  }
});

provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const worker = workerServer({ token, run: (messages, mode) => runDsh({
  messages, mode, cli, apiKey: 'fixture-only-not-a-real-key', model,
  baseUrl: `http://127.0.0.1:${provider.address().port}`, tempRoot,
}) });
worker.listen(0, '127.0.0.1');
await once(worker, 'listening');
console.log(`READY http://127.0.0.1:${worker.address().port}`);
// Parent closes stdin to stop both listeners after all Java calls complete.
process.stdin.resume();
await once(process.stdin, 'end');
worker.closeAllConnections();
provider.closeAllConnections();
await Promise.all([worker, provider].map(server => new Promise(resolveClose => server.close(resolveClose))));
