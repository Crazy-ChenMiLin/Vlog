import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, isAbsolute } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const patch = fileURLToPath(new URL('./no-tools.patch.yml', import.meta.url));
const require = createRequire(import.meta.url);
export const sdkVersion = '0.3.0-rc.5';
export function resolveCli() {
  const manifest = require.resolve('@deepseek-ai/dsh/package.json');
  if (require(manifest).version !== sdkVersion) throw new Error('Unsupported DSH version');
  return join(dirname(manifest), 'lib', 'bin.js');
}

export async function runDsh({ messages, mode = 'conversation', cli, apiKey, model, baseUrl, timeoutMs = 25_000, tempRoot = tmpdir() }) {
  if (!isAbsolute(cli) || !apiKey) throw new Error('Worker unavailable');
  const dir = await mkdtemp(join(tempRoot, 'zg-agent-'));
  try {
    const home = join(dir, 'home');
    const work = join(dir, 'work');
    await Promise.all([mkdir(home, { mode: 0o700 }), mkdir(work, { mode: 0o700 })]);
    return await new Promise((resolve, reject) => {
      const env = { HOME: home, USERPROFILE: home, DSH_HOME: home, XDG_CONFIG_HOME: home,
        XDG_DATA_HOME: home, TMP: dir, TEMP: dir, TMPDIR: dir, DEEPSEEK_API_KEY: apiKey,
        // Linux staging uses a noexec tmpfs; load pinned native addons from the image instead.
        ...(process.platform === 'linux' ? { NARB_DISABLE_NATIVE_CACHE: '1' } : {}),
        ZG_DSH_MODE: mode === 'project-text' ? 'project-text' : 'conversation' };
      if (baseUrl) env.DEEPSEEK_BASE_URL = baseUrl;
      if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
      const child = spawn(process.execPath, [cli, '--profile', 'sdk-minimal', '--patch', patch], {
        cwd: work, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
      });
      const sessionId = 'zg-turn'; // Each process has its own disposable DSH_HOME.
      let buffer = '', total = 0, text = '', headers = 0, turns = 0, receipt = false;
      let state = 'initializing', failed = false, output;
      const abort = () => { failed = true; child.kill('SIGKILL'); };
      const timer = setTimeout(abort, timeoutMs);
      const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      child.stdin.on('error', abort);
      child.on('error', abort);
      child.on('close', (code) => {
        clearTimeout(timer);
        if (!failed && code === 0 && output !== undefined) resolve(output);
        else reject(new Error('DSH run failed'));
      });
      child.stdout.setEncoding('utf8');
      // Bound both each frame and the full run. Stderr is discarded at spawn;
      // it is neither buffered by this process nor returned to the caller.
      const maxFrameBytes = 256 * 1024;
      child.stdout.on('data', (chunk) => {
        if (failed) return;
        total += Buffer.byteLength(chunk);
        if (total > 4 * 1024 * 1024) return abort();
        buffer += chunk;
        for (let end; (end = buffer.indexOf('\n')) !== -1;) {
          const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
          if (Buffer.byteLength(line) > maxFrameBytes) return abort();
          if (!line.trim()) continue;
          try {
            const frame = JSON.parse(line);
            if (frame.jsonrpc !== '2.0' || frame.error || (frame.method && frame.id !== undefined)) return abort();
            if (frame.method === 'session.event') {
              const event = frame.params?.event;
              if (frame.params?.sessionId !== sessionId || typeof event?.type !== 'string'
                || event.data == null || typeof event.data !== 'object') return abort();
              const { type, data } = event;
              if (type === 'request/header') {
                const tools = data.header?.tools;
                if (!data.header || (tools !== undefined && (!Array.isArray(tools) || tools.length))) return abort();
                headers++;
              } else if (type === 'tool/call' || type === 'tool/result') return abort();
              else if (type === 'assistant/message') {
                const blocks = data.message?.content;
                if (!Array.isArray(blocks) || data.interrupted || blocks.some(b => !['text', 'thinking', 'reasoning'].includes(b.type))) return abort();
                text += blocks.filter(b => b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('');
                if (text.length > 12000) return abort();
              } else if (type === 'turn/end') {
                if (data.reason?.kind !== 'completed' || ++turns > 1) return abort();
              }
              continue;
            }
            if (frame.method) continue;
            if (frame.id === 1 && state === 'initializing' && frame.result?.serverInfo?.name === 'deepseek-harness-sdk-runtime') {
              state = 'running';
              send(2, 'session/prompt', { sessionId, contentBlocks: [{ type: 'text', text: JSON.stringify(messages) }] });
            } else if (frame.id === 2 && state === 'running' && !receipt && frame.result?.messageId) {
              receipt = true; send(3, 'session/wait', { sessionId });
            } else if (frame.id === 3 && state === 'running' && receipt && frame.result && turns === 1 && headers > 0 && text.trim()) {
              state = 'stopping'; output = text.trim(); send(4, 'shutdown');
            } else if (frame.id === 4 && state === 'stopping') child.stdin.end();
            else return abort();
          } catch { return abort(); }
        }
        if (Buffer.byteLength(buffer) > maxFrameBytes) return abort();
      });
      send(1, 'initialize', { cwd: work, provider: 'deepseek-official', model, maxTokens: 2048 });
    });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
