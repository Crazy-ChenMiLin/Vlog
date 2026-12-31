# MCP 模块说明

> 接口契约由注解自动生成，实时页面：Swagger UI `/swagger-ui/index.html`；原始契约：`docs/API interface/openapi.json`。
> 本文件只记录契约表达不了的内容：协议、工具清单、错误码、服务端行为、配置项、示例与坑。

## 一、鉴权与限流

- 入口 `POST /api/v1/mcp` 为**公开接口**，无需登录（`SecurityConfig` 白名单）。
- 所有工具只暴露公开只读数据；不读取当前用户身份，也没有写操作。
- 付费知文按现有公开策略处理：`get_post` 仅返回标题、摘要等可见字段，`get_post_markdown` 只返回摘要与获取提示。
- 暂无独立限流；与普通公开接口共用 Nginx/后端通道。

## 二、协议（Streamable HTTP + JSON-RPC 2.0）

- 传输：单次 `POST`，`Content-Type: application/json`，响应 `application/json`；**无 SSE / 无会话状态**。
- 请求体为标准 JSON-RPC 2.0：`{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}`。
- 支持方法：`initialize`、`ping`、`tools/list`、`tools/call`；`notifications/*`（如 `notifications/initialized`）返回 `202 Accepted` 且无响应体。
- 协议版本协商：客户端传 `params.protocolVersion`，命中 `2025-06-18` / `2025-03-26` / `2024-11-05` 则原样返回，否则返回 `2025-06-18`。
- 服务端信息：`serverInfo.name = zhiguang`，`serverInfo.version = 1.0.0`。
- 请求/响应结构在契约里统一为 `JsonNode`（`type: object`），字段含义见下。

### 错误码

| JSON-RPC code / HTTP | 场景 | 客户端建议 |
| --- | --- | --- |
| HTTP 400 | 请求体不是合法 JSON | 检查请求体 |
| `-32600` | 缺 `method` 或请求不是对象 | 修请求 |
| `-32601` | 未知 method | 只调列出的方法 |
| `-32602` | `tools/call` 缺 `name` | 先 `tools/list` |
| 工具 `isError=true` | 工具参数非法或业务异常（如知文不存在），文本为「工具执行失败：<原因>」 | 读文本调整参数，不要当协议错误重试 |
| HTTP 405 | 用 GET 访问入口 | 只发 POST |

## 三、工具清单（`tools/list`）

| 名称 | 作用 | 参数（`arguments`） |
| --- | --- | --- |
| `search_posts` | 搜索公开知文（走 ES 检索，登录用户不可见付费正文） | `query`（必填）、`size` 1~20 默认 5、`tags` 逗号分隔、`priceType` all/free/paid |
| `get_post` | 通过内部服务读取公开知文详情，付费正文按匿名读者规则保护 | `postId`（必填） |
| `get_post_markdown` | 按 ID 读公开知文 Markdown 原文（付费未解锁只给摘要） | `postId`（必填） |
| `get_feed` | 首页公开知文流分页 | `page` 默认 1、`size` 1~50 默认 10、`priceType` |
| `list_news` | 抓取资讯（机器帖）Feed 分页 | `page`、`size` 1~50 默认 20、`channel` 可选 |
| `list_news_channels` | 资讯来源频道与条数 | 无 |
| `get_site_directory` | llmstxt.org 格式站点目录（站点介绍 + 最新公开知文） | 无 |

`tools/call` 结果格式：`{"content":[{"type":"text","text":"<JSON 或 Markdown>"}],"isError":false}`；失败时 `isError=true` 且文本以「工具执行失败：」开头。

## 四、服务端内部行为

- 实现分层：`McpController`（JSON-RPC 解码）→ `McpService` / `McpServiceImpl`（方法分发 + 工具执行）。
- 工具直接调用现有服务，不经过 HTTP：`SearchService.search`、`KnowPostService.getDetail(id, null)`、`KnowPostFeedService.getPublicFeed(...)`、`BotPostFeedService.getFeed/getChannels`、`GeoService.buildPostMarkdown/buildLlmsTxt`。
- 调用方身份恒为匿名（viewer 传 `null`），因此登录态可见的内容（我的知文、付费正文、RAG 问答）不会出现在工具结果里。
- 通知类请求（`notifications/*`）在 Service 层返回 `null`，Controller 转成 202。

## 五、配置项

- 无独立配置项；不需要 Nacos。
- 客户端接入 URL：`https://web.chenmilin.xyz/api/v1/mcp`（Streamable HTTP，不需要 Authorization 头）。

## 六、示例（curl）

```bash
# 初始化
curl -s https://web.chenmilin.xyz/api/v1/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'

# 列出工具
curl -s https://web.chenmilin.xyz/api/v1/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 搜索
curl -s https://web.chenmilin.xyz/api/v1/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search_posts","arguments":{"query":"知光","size":3}}}'
```

客户端配置（MCP Streamable HTTP 类客户端）：

```json
{
  "mcpServers": {
    "zhiguang": { "type": "http", "url": "https://web.chenmilin.xyz/api/v1/mcp" }
  }
}
```

## 七、注意事项与坑

1. 客户端若只发 `Accept: text/event-stream` 且要求 SSE，本服务不提供 SSE 流，会收到普通 JSON 响应；需要 SSE 传输的旧客户端需改用 Streamable HTTP。
2. 工具数量或 `inputSchema` 变更会让 `tools/list` 输出变化，外部客户端可能缓存；改工具后提醒用户重连。
3. `get_post`、`get_post_markdown` 对不存在的知文会以 `isError=true` 返回业务错误文本，而不是 JSON-RPC error。
4. 新增工具必须同步本文件第三节、单测 `McpServiceImplTest`，并保持 `tools/list` 数量断言同步更新。

## 变更记录

- 2026-12-19：新增 MCP 服务（`/api/v1/mcp`）与 7 个公开只读工具。
