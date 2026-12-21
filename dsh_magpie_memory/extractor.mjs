#!/usr/bin/env node
/**
 * Project-aware automatic memory extraction from local DSH sessions.
 *
 * Magpie's gateway sessions have no workspace path, so "Learn from
 * conversations" cannot assign project scope for DSH. This watcher reads the
 * local DSH session files (which contain the workspace cwd), extracts only
 * durable project facts/decisions/preferences from completed turns, and saves
 * them through Magpie Memory with the workspace's project headers.
 *
 * Invoked by the host plugin after a turn ends (and can also be run manually
 * with --watch). State is kept locally so each completed turn is processed at
 * most once. Set DRY_RUN=1 to print only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const BASE = (process.env.MAGPIE_MEMORY_API_BASE || process.env.MAGPIE_API_BASE || 'https://api.chenmilin.xyz').replace(/\/+$/, '');
const MEMORY_ENDPOINT = (process.env.MAGPIE_MEMORY_ENDPOINT || `${BASE}/mcp/magpie/memory`).replace(/\/+$/, '');
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const SESSIONS_DIR = path.join(DSH_HOME, 'sessions');
const STATE_DIR = process.env.MAGPIE_MEMORY_STATE_DIR || path.join(DSH_HOME, 'magpie-memory');
const STATE_FILE = path.join(STATE_DIR, 'extractor.json');
const LOG_FILE = path.join(STATE_DIR, 'extractor.log');
const LOCK_FILE = path.join(STATE_DIR, 'extractor.lock');
const MODEL = process.env.MAGPIE_MEMORY_MODEL || 'auto/deepseek-v4.1-flash';
const DRY_RUN = process.env.DRY_RUN === '1';
const WATCH = process.argv.includes('--watch');
const POLL_MS = Number(process.env.POLL_MS || 60_000);
const VERBOSE = process.env.VERBOSE === '1';
const ALLOW_REPROCESS = process.argv.includes('--reprocess');
const TEST_SESSION = process.env.TEST_SESSION || '';
const MAX_TRANSCRIPT_CHARS = Number(process.env.MAX_TRANSCRIPT_CHARS || 12_000);

fs.mkdirSync(STATE_DIR, { recursive: true });
function log(...parts) {
  const line = new Date().toISOString() + ' ' + parts.join(' ');
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch {}
}

let lockFd = null;
function acquireLock() {
  try {
    lockFd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeFileSync(lockFd, String(process.pid));
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try {
      const pid = Number(fs.readFileSync(LOCK_FILE, 'utf8').trim());
      if (pid && isAlive(pid)) return false;
      fs.unlinkSync(LOCK_FILE);
      lockFd = fs.openSync(LOCK_FILE, 'wx');
      fs.writeFileSync(lockFd, String(process.pid));
      return true;
    } catch { return false; }
  }
}
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function releaseLock() {
  try { if (lockFd !== null) fs.closeSync(lockFd); } catch {}
  try { fs.unlinkSync(LOCK_FILE); } catch {}
}
process.on('exit', releaseLock);

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return { sessions: {} }; }
}
function writeState(state) {
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}
function gatewayKey() {
  const env = process.env.MAGPIE_GATEWAY_KEY;
  if (env) return env;
  try {
    const text = fs.readFileSync(path.join(DSH_HOME, '.credentials.yaml'), 'utf8');
    const m = text.match(/(?:MAGPIE_API_KEY|CHENMILIN_API_KEY):\s*([^\s,}]+)/);
    if (m) return m[1];
  } catch {}
  throw new Error('Magpie gateway key not found (CHENMILIN_API_KEY)');
}

function toSlash(v) { return String(v).replace(/\\/g, '/'); }
function lastPart(key) {
  const s = String(key).replace(/\/+$/, '');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(i + 1) : s;
}
function remoteKey(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  const schemeAt = u.indexOf('://');
  if (schemeAt >= 0) {
    const scheme = u.slice(0, schemeAt).toLowerCase();
    if (scheme === 'file') return '';
    u = u.slice(schemeAt + 3);
    const slash = u.indexOf('/');
    const authority = slash >= 0 ? u.slice(0, slash) : u;
    const hostPart = authority.slice(authority.lastIndexOf('@') + 1);
    const host = hostPart.includes(':') ? hostPart.slice(0, hostPart.indexOf(':')) : hostPart;
    u = host + '/' + (slash >= 0 ? u.slice(slash + 1) : '');
  } else {
    const colon = u.indexOf(':');
    if (colon <= 1 || u.slice(0, colon).includes('/')) return '';
    let host = u.slice(0, colon);
    const at = host.lastIndexOf('@');
    if (at >= 0) host = host.slice(at + 1);
    u = host + '/' + u.slice(colon + 1).replace(/^\/+/, '');
  }
  u = u.replace(/\/+$/, '').replace(/\.git$/, '');
  const slash = u.indexOf('/');
  const host = slash >= 0 ? u.slice(0, slash) : '';
  const repoPath = slash >= 0 ? u.slice(slash + 1) : '';
  if (!host || !repoPath) return '';
  return host.toLowerCase() + '/' + repoPath;
}
function git(args, cwd) {
  try {
    return String(execFileSync('git', args, {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024,
    })).trim();
  } catch { return ''; }
}
const projectCache = new Map();
function projectFor(cwdValue) {
  const cwd = path.resolve(String(cwdValue));
  if (projectCache.has(cwd)) return projectCache.get(cwd);
  let root = cwd;
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  if (top) root = top;
  const remote = top ? git(['remote', 'get-url', 'origin'], top) : '';
  const key = remoteKey(remote) || ('dir:' + toSlash(root));
  const name = key.startsWith('dir:') ? path.basename(root) : lastPart(key);
  const project = { key, name, root };
  projectCache.set(cwd, project);
  return project;
}

function decodeSession(file) {
  const buf = fs.readFileSync(file);
  if (!file.endsWith('.zstd')) return buf.toString('utf8');
  // DSH appends one zstd frame per batch; Node's one-shot API reads only the
  // first frame, so split at the zstd magic and decode every frame.
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
  const pos = [];
  let i = 0;
  while ((i = buf.indexOf(magic, i)) >= 0) { pos.push(i); i += 4; }
  let text = '';
  for (let k = 0; k < pos.length; k++) {
    const end = k + 1 < pos.length ? pos[k + 1] : buf.length;
    try { text += zlib.zstdDecompressSync(buf.subarray(pos[k], end)).toString('utf8'); }
    catch { break; }
  }
  return text;
}

function textOfContent(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

function parseTurns(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  let header = null;
  const turns = [];
  let current = null;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'session') { header = e; continue; }
    const seq = typeof e.seq === 'number' ? e.seq : undefined;
    if (e.type === 'turn/start') {
      current = { turn: e.data?.turn, startSeq: seq, user: [], assistant: '', endSeq: undefined, ended: false };
      continue;
    }
    if (!current) continue;
    if (e.type === 'user/message') {
      const t = textOfContent(e.data?.content) || textOfContent(e.data?.message?.content);
      if (t) current.user.push(t);
    } else if (e.type === 'assistant/message') {
      const t = textOfContent(e.data?.message?.content);
      if (t) current.assistant = t;
    } else if (e.type === 'turn/end') {
      current.endSeq = seq ?? e.seq ?? current.endSeq;
      current.ended = true;
      turns.push(current);
      current = null;
    }
  }
  return { header, turns };
}

function listSessionFiles() {
  const files = [];
  if (!fs.existsSync(SESSIONS_DIR)) return files;
  for (const projectDir of fs.readdirSync(SESSIONS_DIR)) {
    const pdir = path.join(SESSIONS_DIR, projectDir);
    let dirs;
    try { dirs = fs.readdirSync(pdir, { withFileTypes: true }); } catch { continue; }
    for (const ent of dirs) {
      if (!ent.isDirectory()) continue;
      const sdir = path.join(pdir, ent.name);
      let names;
      try { names = fs.readdirSync(sdir); } catch { continue; }
      // Prefer the highest version, keep only one session file per session.
      const candidates = names.filter((n) => /^session(?:\.v\d+)?\.jsonl(\.zstd)?$/.test(n));
      candidates.sort((a, b) => versionOf(b) - versionOf(a));
      if (candidates[0]) files.push({ sessionId: ent.name, file: path.join(sdir, candidates[0]) });
    }
  }
  return files;
}
function versionOf(name) {
  const m = name.match(/^session\.v(\d+)\.jsonl/);
  return m ? Number(m[1]) : 0;
}

const PROMPT = `你是一个严格的项目记忆整理器。根据下面这段开发对话，只提取以后在同一个项目或跨会话中确实需要记住的持久信息。
输出严格的 JSON 数组，不要解释，不要 Markdown。每项格式：
{"text":"一句自包含的话","kind":"preference|rule|fact|reference|procedure|episode","scope":"global|project","why":"对话中什么证据支持"}

规则：
- kind=preference 只用于用户长期稳定的工作偏好；kind=rule 用于用户明确要求以后一直遵守的规则；kind=fact/reference/procedure/episode 用于本项目的持久事实、位置、做法、决定或事件。
- scope=global 只用于跨项目通用的偏好或规则；项目事实、位置、做法、决定、事件一律 scope=project。
- 不要保存：本次任务进度、一次性要求、临时报错/网络波动、工具输出、代码或文档里已经写明的细节、README/AGENTS.md 上的内容、密码/密钥/token、寒暄、对用户的泛泛画像（如“用户使用中文”“用户是程序员”）。
- 用户只是问了个问题或要求做一次简单改动，不算长期记忆。
- 只有真的值得长期保存才输出；没有就输出 []。
- 每条 text 用中文（除非原文全是英文），一句话，不超过 200 字；最多 3 条。
- “why”必须引用对话里真实出现的依据，不要编造。

对话：
`;

async function extractMemories(project, transcript) {
  const key = gatewayKey();
  const res = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: '你只输出 JSON 数组。不要保存任何密钥或敏感信息。' },
        { role: 'user', content: PROMPT + transcript },
      ],
      max_tokens: 1200,
      stream: false,
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`extract LLM HTTP ${res.status}: ${text.slice(0, 300)}`);
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`extract LLM non-JSON: ${text.slice(0, 200)}`); }
  let content = data?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) content = content.map((b) => b.text || '').join('');
  if (typeof content !== 'string' || !content.trim()) return [];
  let cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = cleaned.indexOf('[');
  const last = cleaned.lastIndexOf(']');
  if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1);
  let parsed;
  try { parsed = JSON.parse(cleaned); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const allowedKinds = new Set(['preference', 'rule', 'fact', 'reference', 'procedure', 'episode']);
  const globalKinds = new Set(['preference', 'rule']);
  const out = [];
  const seen = new Set();
  for (const item of parsed.slice(0, 3)) {
    if (!item || typeof item.text !== 'string') continue;
    const text = item.text.trim().replace(/\s+/g, ' ');
    if (text.length < 6 || text.length > 400 || seen.has(text)) continue;
    seen.add(text);
    const kind = allowedKinds.has(item.kind) ? item.kind : 'fact';
    let scope = item.scope === 'global' && globalKinds.has(kind) ? 'global' : 'project';
    out.push({ text, kind, scope, why: typeof item.why === 'string' ? item.why.slice(0, 300) : '' });
  }
  return out;
}

function parseMcpBody(text, contentType) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  if (contentType && contentType.includes('text/event-stream')) {
    let last = null;
    for (const line of trimmed.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try { last = JSON.parse(payload); } catch {}
    }
    if (last) return last;
  }
  try { return JSON.parse(trimmed); } catch { return null; }
}

async function saveMemory(project, item) {
  const key = gatewayKey();
  const url = MEMORY_ENDPOINT;
  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'X-Magpie-Memory-Project-Key': project.key,
    'X-Magpie-Memory-Project-Name': project.name,
    'X-Magpie-Memory-Project-Root': project.root,
  };
  const post = async (body) => {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`memory MCP HTTP ${res.status}: ${text.slice(0, 200)}`);
    return { res, data: parseMcpBody(text, res.headers.get('content-type')) };
  };
  const init = await post({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'dsh-memory-extractor', version: '1.0' } },
  });
  if (init.data?.error) throw new Error(init.data.error.message || 'initialize failed');
  const sid = init.res.headers.get('mcp-session-id');
  if (sid) headers['Mcp-Session-Id'] = sid;
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const args = { text: item.text, kind: item.kind, scope: item.scope };
  if (item.why) args.why = item.why;
  const call = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'memory_save', arguments: args } });
  if (call.data?.error) throw new Error(call.data.error.message || 'memory_save failed');
  const result = call.data?.result;
  const resultText = (result?.content || []).filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
  if (result?.isError) throw new Error(resultText || 'memory_save returned error');
  return resultText;
}

const CONTINUATION = /^(继续|好的?|可以|行|试试|开始|嗯+|ok|okay|yes|go|继续吧|然后呢|接下来呢)[!！。.\s]*$/i;

async function runOnce() {
  const state = readState();
  state.sessions ||= {};
  const files = listSessionFiles();
  const baseline = !state.initialized;
  let processed = 0;
  let saved = 0;
  for (const { sessionId, file } of files) {
    if (TEST_SESSION && sessionId !== TEST_SESSION) continue;
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    const prev = state.sessions[sessionId];
    if (!ALLOW_REPROCESS && !TEST_SESSION && prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) continue;
    let text, parsed;
    try {
      text = decodeSession(file);
      parsed = parseTurns(text);
    } catch (error) {
      if (VERBOSE) log('decode failed', sessionId, error.message);
      continue;
    }
    const header = parsed.header;
    if (!header || !header.cwd) continue;
    if (Number(header.delegationDepth || 0) > 0) {
      state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq: prev?.lastSeq ?? -1, skipped: 'subagent' };
      continue;
    }
    const turns = parsed.turns.filter((t) => t.ended && typeof t.endSeq === 'number');
    const lastSeq = turns.length ? Math.max(...turns.map((t) => t.endSeq)) : (prev?.lastSeq ?? -1);
    if (baseline && !TEST_SESSION) {
      state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq };
      continue;
    }
    const cursor = TEST_SESSION ? (Number(process.env.TEST_CURSOR ?? -1)) : (prev?.lastSeq ?? -1);
    const newTurns = turns.filter((t) => t.endSeq > cursor);
    if (!newTurns.length) {
      state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq };
      continue;
    }
    const project = projectFor(header.cwd);
    for (const turn of newTurns) {
      const userText = turn.user.join('\n').trim();
      const assistantText = (turn.assistant || '').trim();
      if (!userText || !assistantText) {
        state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq: turn.endSeq };
        continue;
      }
      if (CONTINUATION.test(userText)) {
        state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq: turn.endSeq };
        continue;
      }
      let transcript = `Project: ${project.name}\nProject key: ${project.key}\n\nUser:\n${userText}\n\nAssistant:\n${assistantText}`;
      if (transcript.length > MAX_TRANSCRIPT_CHARS) transcript = transcript.slice(0, MAX_TRANSCRIPT_CHARS);
      let items = [];
      try {
        items = await extractMemories(project, transcript);
      } catch (error) {
        log('extract failed', sessionId, 'turn', turn.turn, error.message);
        // stop this session here without advancing the cursor so the next run retries
        state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq: prev?.lastSeq ?? (TEST_SESSION ? cursor : (prev?.lastSeq ?? -1)) };
        writeState(state);
        return;
      }
      processed++;
      if (VERBOSE) log('turn', sessionId, 'turn', turn.turn, 'project', project.key, 'items', JSON.stringify(items));
      for (const item of items) {
        if (DRY_RUN) {
          log('DRY_RUN would save', project.key, JSON.stringify(item));
          continue;
        }
        try {
          const result = await saveMemory(project, item);
          saved++;
          log('saved', project.key, `[${item.kind}/${item.scope}]`, item.text, '=>', String(result || '').slice(0, 160));
        } catch (error) {
          log('save failed', project.key, item.text, error.message);
        }
      }
      state.sessions[sessionId] = { mtimeMs: stat.mtimeMs, size: stat.size, lastSeq: turn.endSeq };
    }
    state.sessions[sessionId] = { ...(state.sessions[sessionId] || {}), mtimeMs: stat.mtimeMs, size: stat.size, lastSeq };
    if (TEST_SESSION) break;
  }
  state.initialized = true;
  state.updatedAt = new Date().toISOString();
  writeState(state);
  if (processed || saved || VERBOSE) log(`done: turns=${processed} saved=${saved}`);
  else if (!WATCH) log('no new completed turns');
}

if (!acquireLock()) {
  console.log(new Date().toISOString(), 'another extractor instance is running');
  process.exit(0);
}
if (!WATCH) {
  try { await runOnce(); } finally { releaseLock(); }
  process.exit(0);
}
while (true) {
  try { await runOnce(); } catch (e) { log('run failed', e.message); }
  await new Promise((r) => setTimeout(r, POLL_MS));
}
