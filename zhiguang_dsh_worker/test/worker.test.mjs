import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workerServer } from '../server.mjs';
import { runDsh } from '../dsh-runner.mjs';

const token = 'test-credential-012345678901234567890';
const ownerId = '123';
const conversationId = 'ed0f6012-cca1-4d40-91f6-5f51e2a7eb46';
const messages = [{ role: 'user', content: 'hello' }];
const payload = { ownerId, conversationId, messages };

async function endpoint(t, run) {
  const server = workerServer({ token, run, limit: 1 });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return (body, supplied = token) => fetch(`http://127.0.0.1:${server.address().port}/v1/run`, {
    method: 'POST', headers: { Authorization: `Bearer ${supplied}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

test('auth, message schema and response are enforced', async t => {
  let calls = 0;
  const request = await endpoint(t, async input => { calls++; assert.deepEqual(input, messages); return 'world'; });
  assert.equal((await request(payload, 'wrong')).status, 401);
  assert.equal((await request({ ...payload, messages: [{ role: 'system', content: 'no' }] })).status, 400);
  assert.equal((await request({ ...payload, conversationId: '../secrets' })).status, 400);
  assert.deepEqual(await (await request(payload)).json(), { content: 'world' });
  assert.deepEqual(await (await request({ ...payload, mode: 'conversation' })).json(), { content: 'world' });
  assert.equal((await request({ ...payload, mode: 'unknown' })).status, 400);
  assert.equal(calls, 2);
});

test('project tasks reject paths and history before dispatch', async t => {
  let calls = 0;
  const request = await endpoint(t, async (input, mode) => {
    calls++;
    assert.equal(mode, 'project-text');
    assert.deepEqual(input, [{ role: 'user', content: '整理清单' }]);
    return '清单正文';
  });
  const task = { mode: 'project-text', ownerId, projectId: conversationId, instruction: '整理清单' };
  assert.equal((await request({ ...task, path: '/workspace/other' })).status, 400);
  assert.equal((await request({ ...task, messages })).status, 400);
  assert.equal((await request({ ...task, projectId: '../other' })).status, 400);
  assert.deepEqual(await (await request(task)).json(), { content: '清单正文' });
  assert.equal(calls, 1);
});

test('bounded concurrency and redacted errors', async t => {
  let started, finish;
  const first = new Promise(r => { started = r });
  const wait = new Promise(r => { finish = r });
  const request = await endpoint(t, async () => { started(); await wait; throw Error('private diagnostics'); });
  const pending = request(payload);
  await first;
  try { assert.deepEqual(await (await request(payload)).json(), { code: 'worker_busy' }); }
  finally { finish(); }
  const result = await pending;
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { code: 'worker_unavailable' });
});

async function fixture(t, tool, endKind = 'completed') {
  const dir = await mkdtemp(join(process.env.ZG_TEST_TMP ?? tmpdir(), 'zg-dsh-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cli = join(dir, 'fixture.mjs');
  await writeFile(cli, `import readline from 'node:readline';
const output=x=>console.log(JSON.stringify({jsonrpc:'2.0',...x}));
const event=(sessionId,type,data)=>output({method:'session.event',params:{sessionId,event:{type,data}}});
for await (const line of readline.createInterface({input:process.stdin})) {
 const f=JSON.parse(line);switch(f.method){
 case 'initialize': output({id:f.id,result:{serverInfo:{name:'deepseek-harness-sdk-runtime'}}});break;
 case 'session/prompt': if(process.env.HOME!==process.env.USERPROFILE||!process.env.DSH_HOME.startsWith(process.env.HOME))process.exit(2);output({id:f.id,result:{messageId:'one'}});break;
 case 'session/wait': {const s=f.params.sessionId;event(s,'request/header',{header:{tools:${JSON.stringify(tool)}}});event(s,'assistant/message',{message:{content:[{type:'text',text:'answer'}]}});event(s,'turn/end',{reason:{kind:${JSON.stringify(endKind)}}});output({id:f.id,result:{}});break;}
 case 'shutdown': output({id:f.id,result:{}});break;
 }}
`);
  return { dir, cli };
}

test('runner only accepts completed tool-less turns and removes private workspace', async t => {
  const { dir, cli } = await fixture(t, []);
  assert.equal(await runDsh({ messages, cli, apiKey: 'not-a-real-key', model: 'mock', tempRoot: dir, timeoutMs: 4000 }), 'answer');
  assert.deepEqual(await readdir(dir), ['fixture.mjs']);
});

test('runner rejects oversized complete and unterminated frames before parsing', async t => {
  for (const suffix of ['', '\n']) {
    const { dir, cli } = await fixture(t, []);
    await writeFile(cli, `process.stdout.write(' '.repeat(300 * 1024) + ${JSON.stringify(suffix)});`);
    await assert.rejects(runDsh({ messages, cli, apiKey: 'not-a-real-key', model: 'mock', tempRoot: dir, timeoutMs: 4000 }), /DSH run failed/);
    assert.deepEqual(await readdir(dir), ['fixture.mjs']);
  }
});

test('runner rejects tool advertisement and incomplete turns', async t => {
  for (const [tools, terminal] of [[[{ name: 'shell' }], 'completed'], [[], 'cancelled']]) {
    const { dir, cli } = await fixture(t, tools, terminal);
    await assert.rejects(runDsh({ messages, cli, apiKey: 'not-a-real-key', model: 'mock', tempRoot: dir, timeoutMs: 4000 }), /DSH run failed/);
    assert.deepEqual(await readdir(dir), ['fixture.mjs']);
  }
});
