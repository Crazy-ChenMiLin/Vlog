import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runDsh } from '../dsh-runner.mjs';
import { workerServer } from '../server.mjs';

// Real pinned DSH SDK, synthetic model endpoint. No real credentials or provider calls.
test('real DSH exchanges messages without exposing tools', { skip: !process.env.ZG_DSH_CLI }, async t => {
  const root = await mkdtemp(join(process.env.ZG_TEST_TMP ?? tmpdir(), 'zg-real-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const seen = [];
  const model = 'deepseek-v4-flash';
  const upstream = createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url.endsWith('/messages')) { res.writeHead(404).end(); return; }
    let text = ''; for await (const b of req) text += b;
    const body = JSON.parse(text); seen.push(body);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const frames = [
      ['message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model, stop_reason: null, usage: { input_tokens: 8, output_tokens: 0 } } }],
      ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { index: 0, delta: { type: 'text_delta', text: '隔离验证通过' } }],
      ['content_block_stop', { index: 0 }], ['message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }],
      ['message_stop', {}],
    ];
    for (const [type, data] of frames) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    res.end();
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const token = 'test-worker-token-not-a-real-key-xyz1';
  const worker = workerServer({ token, run: (messages, mode) => runDsh({ messages, mode, cli: process.env.ZG_DSH_CLI,
    apiKey: 'test-only-not-a-real-key', model, baseUrl: `http://127.0.0.1:${upstream.address().port}`, tempRoot: root }) });
  worker.listen(0, '127.0.0.1'); await once(worker, 'listening');
  t.after(() => new Promise(resolve => worker.close(resolve)));
  const run = async (instruction, ownerId, projectId) => {
    const res = await fetch(`http://127.0.0.1:${worker.address().port}/v1/run`, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'project-text', ownerId, projectId, instruction }) });
    assert.equal(res.status, 200);
    return (await res.json()).content;
  };
  const projectA = '88b87bf4-4a47-4853-931e-e31ef33cb832';
  const projectB = '98b87bf4-4a47-4853-931e-e31ef33cb832';
  assert.deepEqual(await Promise.all([run('测试隔离甲会话', '101', projectA), run('测试隔离乙会话', '202', projectB)]), ['隔离验证通过', '隔离验证通过']);
  assert.ok(seen.every(x => !x.tools?.length));
  const requests = seen.map(x => JSON.stringify(x));
  assert.ok(requests.some(x => x.includes('测试隔离甲会话')) && requests.some(x => x.includes('测试隔离乙会话')));
  assert.ok(requests.every(x => !(x.includes('测试隔离甲会话') && x.includes('测试隔离乙会话'))));
  assert.ok(requests.every(x => x.includes('文本交付物') && !x.includes(projectA) && !x.includes(projectB)));
  assert.deepEqual(await readdir(root), []);
});
