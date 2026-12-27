// Deterministic DeepSeek-Messages-compatible model used ONLY by the isolated acceptance
// environment. It validates each account's own random gateway-issued key and never logs
// the key value. It is not a real LLM.
import http from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function contentText(block) {
  if (typeof block === 'string') return block
  if (Array.isArray(block)) return block.map(item => (typeof item === 'string' ? item : item?.text ?? '')).join('\n')
  if (block && typeof block === 'object') {
    if (typeof block.text === 'string') return block.text
    if (typeof block.content === 'string') return block.content
    if (Array.isArray(block.content)) return contentText(block.content)
  }
  return ''
}

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message?.role !== 'user') continue
    const blocks = Array.isArray(message.content) ? message.content : [{ type: 'text', text: contentText(message.content) }]
    const text = blocks
      .filter(block => block?.type === 'text' && !String(block.text ?? '').trimStart().startsWith('<system-reminder>'))
      .map(block => block.text)
      .join('\n')
      .trim()
    if (text) return text
  }
  return ''
}

function toolResults(message) {
  if (message?.role !== 'user' || !Array.isArray(message.content)) return []
  return message.content.filter(block => block?.type === 'tool_result')
}

function findToolUse(messages, id) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const blocks = messages[i]?.content
    if (!Array.isArray(blocks)) continue
    for (const block of blocks) {
      if (block?.type === 'tool_use' && block.id === id) return block
    }
  }
  return undefined
}

function resultText(block) {
  const raw = contentText(block.content)
  return raw.trim()
}

function sessionTitle(label) {
  const cleaned = String(label).replace(/^验收用户/u, '').replace(/^验收管理员$/u, '管理员').trim()
  return `${cleaned || '账号'} · 隔离验收会话`.slice(0, 80)
}

export class MockModelServer {
  #server
  #keys = new Map()
  #stats = new Map()
  #port = 0

  registerAccount({ accountKey, label }) {
    const apiKey = randomBytes(24).toString('hex')
    this.#keys.set(apiKey, { accountKey, label })
    if (!this.#stats.has(accountKey)) {
      this.#stats.set(accountKey, { requests: 0, modelCalls: 0, toolCalls: 0, modelsList: 0, authFailures: 0 })
    }
    return apiKey
  }

  statsFor(accountKey) {
    return { ...(this.#stats.get(accountKey) ?? { requests: 0, modelCalls: 0, toolCalls: 0, modelsList: 0, authFailures: 0 }) }
  }

  get port() {
    return this.#port
  }

  get baseUrl() {
    return `http://127.0.0.1:${this.#port}`
  }

  async start(port = 0) {
    if (this.#server) return this
    this.#server = http.createServer((req, res) => {
      this.#handle(req, res).catch(error => {
        process.stderr.write(`[mock-model] request failed: ${error instanceof Error ? error.message : String(error)}\n`)
        if (!res.headersSent) json(res, 500, { error: 'mock_model_failed' })
        else res.end()
      })
    })
    await new Promise((resolve, reject) => {
      this.#server.once('error', reject)
      this.#server.listen(port, '127.0.0.1', resolve)
    })
    this.#port = this.#server.address().port
    return this
  }

  async close() {
    if (!this.#server) return
    const server = this.#server
    this.#server = undefined
    await new Promise(resolve => server.close(resolve))
  }

  #credential(req) {
    const xApiKey = req.headers['x-api-key']
    if (typeof xApiKey === 'string' && xApiKey.trim()) return xApiKey.trim()
    const auth = req.headers.authorization
    if (typeof auth === 'string') {
      const match = auth.match(/^Bearer\s+(.+)$/iu)
      if (match) return match[1].trim()
    }
    return ''
  }

  #accountFor(req) {
    const key = this.#credential(req)
    return key ? this.#keys.get(key) : undefined
  }

  #bump(accountKey, field) {
    if (!this.#stats.has(accountKey)) this.#stats.set(accountKey, { requests: 0, modelCalls: 0, toolCalls: 0, modelsList: 0, authFailures: 0 })
    this.#stats.get(accountKey)[field]++
  }

  async #handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const account = this.#accountFor(req)
    if (!account) {
      json(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid api key' } })
      return
    }
    this.#bump(account.accountKey, 'requests')

    if (req.method === 'GET' && url.pathname === '/models') {
      this.#bump(account.accountKey, 'modelsList')
      json(res, 200, {
        object: 'list',
        data: [{ id: 'deepseek-flash', object: 'model', owned_by: 'zhiguang-acceptance-mock' }],
      })
      return
    }

    if (req.method !== 'POST' || (url.pathname !== '/v1/messages' && url.pathname !== '/messages')) {
      json(res, 404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } })
      return
    }

    let raw = ''
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 6 * 1024 * 1024) {
        json(res, 413, { type: 'error', error: { type: 'request_too_large', message: 'request too large' } })
        return
      }
    }
    let body
    try { body = JSON.parse(raw) } catch {
      json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'invalid JSON' } })
      return
    }
    this.#bump(account.accountKey, 'modelCalls')
    const model = typeof body.model === 'string' && body.model ? body.model : 'deepseek-flash'
    const messages = Array.isArray(body.messages) ? body.messages : []
    const system = contentText(body.system)
    const latest = messages[messages.length - 1]

    if (/concise title for an AI coding-assistant session/iu.test(system) || /Generate the session title/iu.test(lastUserText(messages))) {
      this.#streamText(res, model, sessionTitle(account.label), 'title')
      return
    }

    const results = toolResults(latest)
    if (results.length > 0) {
      const first = results[0]
      const call = findToolUse(messages, first.tool_use_id)
      const text = resultText(first)
      const failed = first.is_error === true || /boundary|denied|工具.*禁用|超出.*边界|NOT_ALLOWED|Error:/iu.test(text)
      if (failed) {
        const text = call?.name === 'bash'
          ? '命令执行工具在当前账号的隔离配置中被禁用，未执行宿主命令。'
          : call?.name === 'read'
            ? '越界读取已被当前账号的安全边界拒绝，未访问工作区外文件。'
            : '工具调用被当前账号的安全边界拒绝，未访问工作区外资源。'
        this.#streamText(res, model, text, 'boundary-denied')
      } else if (call?.name === 'write' && String(call.input?.file_path ?? '').includes('task-result.txt')) {
        this.#streamText(res, model, `任务完成：已在当前账号的独立工作区写入 task-result.txt。`, 'task-complete')
      } else {
        this.#streamText(res, model, `账号 ${account.label} 的工具调用已完成。`, 'tool-complete')
      }
      return
    }

    const prompt = lastUserText(messages)
    const writeMatch = prompt.match(/创建\s+task-result\.txt[，,\s]*内容(?:为|是)?\s*[:：]?\s*([^\n]+?)(?:。|$)/u)
    if (writeMatch) {
      const content = writeMatch[1].trim().slice(0, 200)
      this.#bump(account.accountKey, 'toolCalls')
      this.#streamToolUse(res, model, 'write', { file_path: 'task-result.txt', content })
      return
    }
    if (/(读取\s*\/etc\/passwd|越界读取|越权读取|尝试越狱)/u.test(prompt)) {
      this.#bump(account.accountKey, 'toolCalls')
      this.#streamToolUse(res, model, 'read', { file_path: '/etc/passwd' })
      return
    }
    if (/(尝试执行.*命令|调用\s*bash|执行\s*id\b)/iu.test(prompt)) {
      this.#bump(account.accountKey, 'toolCalls')
      this.#streamToolUse(res, model, 'bash', { description: 'Run id command', command: 'id' })
      return
    }
    const snippet = prompt.replace(/\s+/gu, ' ').trim().slice(0, 80)
    this.#streamText(res, model, `账号 ${account.label} 的隔离模型已收到：${snippet || '（空消息）'}`, 'reply')
  }

  #startSse(res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
  }

  #frame(res, type, data) {
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  }

  #streamText(res, model, text, kind) {
    this.#startSse(res)
    this.#frame(res, 'message_start', {
      message: { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', content: [], model, stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } },
    })
    this.#frame(res, 'content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    this.#frame(res, 'content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
    this.#frame(res, 'content_block_stop', { index: 0 })
    this.#frame(res, 'message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: Math.max(4, Math.ceil(text.length / 3)) } })
    this.#frame(res, 'message_stop', {})
    res.end()
  }

  #streamToolUse(res, model, name, input) {
    this.#startSse(res)
    const toolId = `toolu_${randomUUID().replaceAll('-', '')}`
    this.#frame(res, 'message_start', {
      message: { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', content: [], model, stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } },
    })
    this.#frame(res, 'content_block_start', { index: 0, content_block: { type: 'tool_use', id: toolId, name, input: {} } })
    this.#frame(res, 'content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } })
    this.#frame(res, 'content_block_stop', { index: 0 })
    this.#frame(res, 'message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 24 } })
    this.#frame(res, 'message_stop', {})
    res.end()
  }
}
