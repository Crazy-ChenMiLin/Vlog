export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const BASE_STYLE = `
:root { color-scheme: light; --ink:#0f1115; --muted:#667085; --line:#d9dde3; --bg:#f5f6f8; --panel:#fff; --accent:#1d4ed8; --danger:#b42318; }
* { box-sizing: border-box; }
body { margin:0; min-height:100vh; background:var(--bg); color:var(--ink); font:15px/1.55 system-ui, -apple-system, "Segoe UI", "Noto Sans SC", sans-serif; }
main { width:min(920px, calc(100% - 32px)); margin:48px auto; }
.card { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:28px; }
h1 { font-size:24px; margin:0 0 20px; }
h2 { font-size:17px; margin:0 0 12px; }
label { display:block; margin:14px 0 0; font-weight:600; }
input, select { width:100%; margin-top:6px; padding:10px 12px; border:1px solid var(--line); border-radius:8px; background:#fff; color:var(--ink); font:inherit; }
button, .button { display:inline-flex; align-items:center; justify-content:center; margin-top:18px; padding:9px 16px; border:1px solid var(--accent); border-radius:8px; background:var(--accent); color:#fff; font:inherit; font-weight:600; text-decoration:none; cursor:pointer; }
button.secondary, .button.secondary { background:#fff; color:var(--ink); border-color:var(--line); }
.error { margin:14px 0 0; padding:10px 12px; border-radius:8px; background:#fef3f2; color:var(--danger); }
.muted { color:var(--muted); }
table { width:100%; border-collapse:collapse; margin-top:16px; }
th, td { padding:10px 8px; border-bottom:1px solid var(--line); text-align:left; vertical-align:top; }
th { font-size:13px; color:var(--muted); font-weight:600; }
code { font:13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
.row { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
.spread { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; flex-wrap:wrap; }
`

function page(title, body, { wide = false } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${BASE_STYLE}${wide ? 'main{width:min(1180px,calc(100% - 32px))}' : ''}</style>
</head>
<body><main>${body}</main></body>
</html>`
}

export function renderLogin({ error = '', identifierType = 'EMAIL', identifier = '', mountPath = '' } = {}) {
  const body = `<section class="card">
<h1>知光 · DSH 隔离验收登录</h1>
<p class="muted">使用知光账号登录；普通账号进入自己的工作区，管理员进入独立管理入口。</p>
${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ''}
<form method="post" action="${escapeHtml(mountPath)}/auth/login">
  <label for="identifierType">账号类型</label>
  <select id="identifierType" name="identifierType">
    <option value="EMAIL"${identifierType === 'EMAIL' ? ' selected' : ''}>邮箱</option>
    <option value="PHONE"${identifierType === 'PHONE' ? ' selected' : ''}>手机号</option>
  </select>
  <label for="identifier">账号</label>
  <input id="identifier" name="identifier" autocomplete="username" required value="${escapeHtml(identifier)}">
  <label for="password">密码</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">登录</button>
</form>
</section>`
  return page('知光 · DSH 隔离验收登录', body)
}

export function renderError({ status, title, message }) {
  const body = `<section class="card">
<h1>${escapeHtml(title)}</h1>
<p class="error" role="alert">${escapeHtml(message)}</p>
<p class="row"><a class="button secondary" href="/">返回入口</a></p>
</section>`
  return page(`${status} · ${title}`, body)
}

export function renderAdmin({
  admin,
  accounts,
  dshVersion,
  instanceManager,
  model,
  csrf,
  workspaceFiles,
  mountPath = '',
}) {
  const rows = accounts.map(account => {
    const instance = instanceManager.statusFor(account.key)
    const stats = model.statsFor(account.key)
    const files = workspaceFiles(account.key)
    const status = instance.status === 'running' ? '运行中' : instance.status === 'starting' ? '启动中' : instance.status === 'failed' ? '启动失败' : '未启动'
    const filesHtml = files.length
      ? files.map(name => `<code>${escapeHtml(name)}</code>`).join('<br>')
      : '<span class="muted">—</span>'
    return `<tr>
<td><strong>${escapeHtml(account.nickname)}</strong><br><span class="muted">ID ${escapeHtml(account.userId)}</span></td>
<td>${escapeHtml(account.role)}</td>
<td>${escapeHtml(status)}</td>
<td>${stats.modelCalls}</td>
<td>${filesHtml}</td>
<td><a class="button secondary" href="${escapeHtml(mountPath)}/admin/view/${encodeURIComponent(account.key)}/">查看</a></td>
</tr>`
  }).join('\n')
  const body = `<section class="card">
<div class="spread">
  <div>
    <h1>知光 · DSH 多账号管理入口</h1>
    <p class="muted">当前管理员：${escapeHtml(admin.nickname)}（${escapeHtml(admin.userId)}）。仅列出已接入本网关的知光账号；每个账号对应独立 DSH 实例、数据目录和工作区。</p>
  </div>
  <div class="row">
    <a class="button secondary" href="${escapeHtml(mountPath)}/accounts/${encodeURIComponent(admin.key)}/">我的独立工作区</a>
    <form method="post" action="${escapeHtml(mountPath)}/auth/logout" style="margin:0">
      <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
      <button class="secondary" type="submit" style="margin-top:0">退出登录</button>
    </form>
  </div>
</div>
<p class="muted">原版 DSH：<code>${escapeHtml(dshVersion)}</code> · 已接入账号：${accounts.length}</p>
<table>
<thead><tr><th>账号</th><th>知光角色</th><th>DSH 实例</th><th>模型调用</th><th>工作区文件</th><th>原版 DSH</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6" class="muted">暂无已登录账号。</td></tr>'}</tbody>
</table>
</section>`
  return page('知光 · DSH 多账号管理入口', body, { wide: true })
}
