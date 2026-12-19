# 知光独立 MCP Server

知光（ZhiGuang）的 **独立 MCP Server**：单独部署的 Cloudflare Worker，不依赖知光后端代码，也不改知光业务实现；
通过 HTTPS 调用知光公开接口，把知光能力以 MCP（Streamable HTTP + JSON-RPC 2.0）暴露给 AI 客户端。

## 入口

```text
https://mcp.chenmilin.xyz/mcp        （POST JSON-RPC；也接受 /）
https://mcp.chenmilin.xyz/health     （GET 健康检查）
```

客户端配置（Streamable HTTP）：

```json
{
  "mcpServers": {
    "zhiguang": { "type": "http", "url": "https://mcp.chenmilin.xyz/mcp" }
  }
}
```

需要登录态的接口：在连接头里加 `Authorization: Bearer <accessToken>`，或单次 `tools/call` 的 `arguments.accessToken` 传令牌。

## 工具

- **7 个精选只读工具**：`search_posts`、`get_post`、`get_post_markdown`、`get_feed`、`list_news`、`list_news_channels`、`get_site_directory`
- **全量接口工具**：由 `zhiguang_be/docs/API interface/openapi.json` 自动生成，名称即 `operationId`，参数为
  `{"path":{…},"query":{…},"body":{…},"accessToken":"可选"}`
- **不暴露**：`/api/internal/**`、SSE 流式问答（`chatStream`/`qaStream`/`globalQaStream`）、MCP 自身 `/api/v1/mcp`
- 非 JSON 请求体接口会列出但代理只发 JSON（multipart 上传会失败）

## 文件

- `src/worker.js`：Worker 入口（JSON-RPC 分发、精选工具、OpenAPI 代理、Authorization 透传）
- `scripts/build.mjs`：读 OpenAPI 快照 → 生成工具目录 → 注入 `dist/worker.js`
- `scripts/deploy-cf.mjs`：直连 Cloudflare API 上传 Worker 并绑定自定义域名 `mcp.chenmilin.xyz`
- `test/worker.test.mjs`：Worker 单测（node:test + 本地假上游）

## 构建 / 测试 / 部署

```bash
cd zhiguang_mcp
npm test                    # 构建 + 单测
npm run build               # 只生成 dist/worker.js

# 部署（凭据从本机环境读取，不要提交仓库）
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_EMAIL=... CLOUDFLARE_API_KEY=... \
  node scripts/deploy-cf.mjs
```

改了知光 OpenAPI 后重新 `npm run build && node scripts/deploy-cf.mjs` 即可同步新接口为工具。
