import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { credentialRef } from '@deepseek-ai/dsh-credentials';

export const name = 'magpie-memory-dsh';
export const inject = ['tools', 'workingDirectory', 'credentials', 'systemPrompt'];

const execFileAsync = promisify(execFile);
const DEFAULT_MEMORY_ENDPOINT = 'https://api.chenmilin.xyz/mcp/magpie/memory';
const DEFAULT_MODEL = 'auto/deepseek-v4.1-flash';
const DEFAULT_CREDENTIAL_REFS = ['MAGPIE_API_KEY', 'CHENMILIN_API_KEY'];
const EXTRACTOR_PATH = fileURLToPath(new URL('./extractor.mjs', import.meta.url));
const projectCache = new Map();

function toSlash(value) {
  return String(value).replace(/\\/g, '/');
}

function lastPart(key) {
  const trimmed = key.replace(/\/+$/, '');
  const i = trimmed.lastIndexOf('/');
  return i >= 0 ? trimmed.slice(i + 1) : trimmed;
}

// Same normalization as Magpie's memory.RemoteKey: host is lowercase, path keeps its case.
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

function headerValue(value) {
  const s = String(value || '').replace(/[\r\n]/g, ' ').trim();
  return /^[\x20-\x7e]*$/.test(s) ? s : '';
}

async function git(args, cwd, signal) {
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      signal,
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    return String(stdout).trim();
  } catch {
    return '';
  }
}

async function projectFor(cwd, signal) {
  const cacheKey = String(cwd || '').toLowerCase();
  if (projectCache.has(cacheKey)) return projectCache.get(cacheKey);
  let root = cwd;
  let key = '';
  let displayName = '';
  if (cwd) {
    const top = await git(['rev-parse', '--show-toplevel'], cwd, signal);
    if (top) root = top;
    const remote = top ? await git(['remote', 'get-url', 'origin'], top, signal) : '';
    key = remoteKey(remote);
    if (key) {
      displayName = lastPart(key);
    } else {
      root = root || cwd;
      // Magpie rewrites a remote `dir:` key to its own stable key; sending the
      // same form here keeps this plugin aligned with memories already saved
      // through the gateway key.
      key = 'dir:' + toSlash(root);
      displayName = path.basename(root);
    }
  }
  const project = key ? { key, name: displayName, root } : null;
  projectCache.set(cacheKey, project);
  return project;
}

async function gatewayKey(ctx, runtime) {
  if (runtime.gatewayKey) return runtime.gatewayKey;
  const names = runtime.credentialRef ? [runtime.credentialRef] : DEFAULT_CREDENTIAL_REFS;
  for (const name of names) {
    try {
      const hit = await ctx.credentials.resolve(credentialRef(name));
      if (hit && hit.value) return hit.value;
    } catch {
      // try the next name
    }
  }
  if (process.env.MAGPIE_GATEWAY_KEY) return process.env.MAGPIE_GATEWAY_KEY;
  throw new Error(
    'Magpie gateway credential is not configured. Add a DSH credential named MAGPIE_API_KEY '
    + '(or set MAGPIE_MEMORY_CREDENTIAL_REF), or set MAGPIE_GATEWAY_KEY.',
  );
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
      try {
        last = JSON.parse(payload);
      } catch {
        // ignore non-JSON SSE event
      }
    }
    if (last) return last;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

async function callMemory(ctx, toolName, args, cwd, signal, runtime) {
  const key = await gatewayKey(ctx, runtime);
  const project = await projectFor(cwd, signal);
  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (project) {
    const values = {
      'X-Magpie-Memory-Project-Key': project.key,
      'X-Magpie-Memory-Project-Name': project.name,
      'X-Magpie-Memory-Project-Root': project.root,
    };
    for (const [name, value] of Object.entries(values)) {
      const safe = headerValue(value);
      if (safe) headers[name] = safe;
    }
  }

  const post = async (body) => {
    const res = await fetch(runtime.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Magpie Memory HTTP ${res.status}: ${text.slice(0, 500)}`);
    return { res, data: parseMcpBody(text, res.headers.get('content-type')) };
  };

  const init = await post({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'dsh', version: '1.0' },
    },
  });
  if (init.data?.error) throw new Error(init.data.error.message || 'Magpie Memory initialize failed');
  const sessionId = init.res.headers.get('mcp-session-id');
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' });

  const call = await post({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: toolName, arguments: args },
  });
  if (call.data?.error) throw new Error(call.data.error.message || `Magpie Memory ${toolName} failed`);
  const result = call.data?.result;
  if (!result) throw new Error(`Magpie Memory ${toolName}: empty result`);
  const text = (result.content || [])
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
  if (result.isError) throw new Error(text || `Magpie Memory ${toolName} returned an error`);
  return {
    text: text || JSON.stringify(result.structuredContent ?? result),
  };
}

function memoryOutput() {
  return {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: { type: 'string', required: true },
      },
    },
    render: (_args, value) => [{ type: 'text', text: value.text }],
  };
}

function registerMemoryTool(ctx, options, runtime) {
  ctx.tools.register(defineTool({
    name: options.name,
    description: options.description,
    parameters: options.parameters,
    output: memoryOutput(),
    async execute(args, exec) {
      let cwd = process.cwd();
      if (exec.agent) {
        try {
          const resolved = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
          if (resolved) cwd = resolved;
        } catch {
          // keep the host directory as a fallback
        }
      }
      const cleanArgs = {};
      for (const [key, value] of Object.entries(args || {})) {
        if (value !== undefined && value !== null && value !== '') cleanArgs[key] = value;
      }
      const result = await callMemory(ctx, options.mcpName, cleanArgs, cwd, exec.signal, runtime);
      return { text: result.text };
    },
  }));
}

export function apply(ctx, config = {}) {
  const endpoint = config.endpoint || process.env.MAGPIE_MEMORY_ENDPOINT || DEFAULT_MEMORY_ENDPOINT;
  let apiBase = config.apiBase || process.env.MAGPIE_MEMORY_API_BASE || '';
  if (!apiBase) {
    try {
      apiBase = new URL(endpoint).origin;
    } catch {
      apiBase = endpoint.replace(/\/mcp(\/.*)?$/, '').replace(/\/+$/, '');
    }
  }
  const runtime = {
    endpoint,
    apiBase: apiBase.replace(/\/+$/, ''),
    credentialRef: config.credentialRef || process.env.MAGPIE_MEMORY_CREDENTIAL_REF || '',
    model: config.model || process.env.MAGPIE_MEMORY_MODEL || DEFAULT_MODEL,
    gatewayKey: process.env.MAGPIE_GATEWAY_KEY || '',
    nodePath: process.env.DSH_MEMORY_NODE || process.execPath,
    autoExtract: config.autoExtract !== false && process.env.MAGPIE_MEMORY_AUTO_EXTRACT !== '0',
  };

  ctx.systemPrompt.section({
    name: 'magpie-memory',
    order: ctx.systemPrompt.getSectionOrder('TOOL_READ') + 10,
    text: [
      'Magpie Memory is shared by every agent on this computer and other computers using the same gateway key.',
      'At the start of a task, call memory_context or memory_search for the current workspace project.',
      'When the user states a lasting preference, rule, fact or decision, or asks you to remember something, call memory_save.',
      'Do not save secrets, transient task progress, tool output, or facts that already live in project files.',
      'The tools automatically attach the current workspace project; do not manually add a project argument unless the user explicitly asks about another project.',
    ].join(' '),
  });

  registerMemoryTool(ctx, {
    name: 'memory_context',
    mcpName: 'memory_context',
    description: 'Show the current workspace, project memory scope, and the Magpie Memory agent identity before searching or saving. Call at the start of a task.',
    parameters: {
      project: { type: 'string', description: 'Optional: another project to inspect instead of the current workspace.' },
    },
  }, runtime);

  registerMemoryTool(ctx, {
    name: 'memory_search',
    mcpName: 'memory_search',
    description: 'Search shared Magpie Memory (preferences, rules, facts, procedures) for the current project or all scopes. Use before asking the user something they may have told you before.',
    parameters: {
      query: { type: 'string', description: 'What to look for, in a few words.' },
      scope: { type: 'string', description: 'all, project, or global.' },
      kind: { type: 'string', description: 'profile, preference, rule, reference, fact, procedure, or episode.' },
      limit: { type: 'number', description: 'Maximum number of memories (1-50).' },
      project: { type: 'string', description: 'Optional: another project to search instead of the current workspace.' },
    },
  }, runtime);

  registerMemoryTool(ctx, {
    name: 'memory_save',
    mcpName: 'memory_save',
    description: 'Save one durable memory shared across agents. Use for user preferences, rules, cross-session facts, decisions, or procedures; do not save transient task progress or secrets.',
    parameters: {
      text: { type: 'string', required: true, description: 'One self-contained fact or instruction.' },
      kind: { type: 'string', description: 'profile, preference, rule, reference, fact, procedure, or episode.' },
      scope: { type: 'string', description: 'project (default for facts/procedures/episodes), global, or agent.' },
      why: { type: 'string', description: 'Why it holds, when the user said it, so it can be judged later.' },
      id: { type: 'string', description: 'Existing memory id to update instead of creating a new one.' },
      project: { type: 'string', description: 'Optional: another project to save to instead of the current workspace.' },
    },
  }, runtime);

  registerMemoryTool(ctx, {
    name: 'memory_forget',
    mcpName: 'memory_forget',
    description: 'Forget a memory when the user says it is wrong or no longer holds.',
    parameters: {
      id: { type: 'string', required: true, description: 'Memory id from memory_search.' },
    },
  }, runtime);

  // Event-driven automatic extraction: run the packaged project-aware extractor
  // when a turn finishes, instead of polling on a timer.
  if (runtime.autoExtract) {
    ctx.on('session/event', (session, event) => {
      if (!event || event.type !== 'turn/end') return;
      const timer = setTimeout(async () => {
        try {
          const key = await gatewayKey(ctx, runtime);
          const env = {
            ...process.env,
            ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
            MAGPIE_GATEWAY_KEY: key,
            MAGPIE_MEMORY_ENDPOINT: runtime.endpoint,
            MAGPIE_MEMORY_API_BASE: runtime.apiBase,
            MAGPIE_MEMORY_MODEL: runtime.model,
          };
          const child = spawn(runtime.nodePath, [EXTRACTOR_PATH], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            env,
          });
          child.on('error', () => {});
          child.unref();
        } catch {
          // extraction is best-effort and must never affect the chat turn
        }
      }, 2000);
      if (timer && typeof timer.unref === 'function') timer.unref();
    });
  }
}
