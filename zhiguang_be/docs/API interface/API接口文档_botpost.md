# 资讯模块（botpost）API 接口文档

抓取资讯（机器人帖子）的公开接口。资讯来自 Telegram 公开频道采集，入库到独立表 `know_posts_bot`，与用户知文 `know_posts` 完全隔离：数据不混用、接口不混用、前端独立 tab 展示。

## 认证与权限

- 资讯为公开只读内容，`GET /api/v1/botposts/feed` 与 `GET /api/v1/botposts/channels` 无需登录（`SecurityConfig` 已放行）。
- 资讯由采集器（`news_collect/` + 后端 ingest）自动发布，无人工发帖入口。

## 资讯 Feed 查询

- 方法与路径：`GET /api/v1/botposts/feed`
- 鉴权：公开
- 查询参数：

| 参数 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| `page` | int | 否 | 页码，从 1 开始，默认 `1` |
| `size` | int | 否 | 每页条数，默认 `20`，最大 `50` |
| `channel` | string | 否 | 来源频道精确筛选（如 `TestFlightCN`），空串或不传表示全部频道，最长 128 字符 |

- 响应体（JSON，200）：

```json
{
  "items": [
    {
      "id": "1234567890123",
      "channel": "TestFlightCN",
      "title": "Home Assistant 发布紧急安全更新",
      "description": "修复所依赖 orjson 库的安全漏洞…",
      "sourceUrl": "https://t.me/s/TestFlightCN/123456",
      "publishedAt": "2025-12-12T08:30:00Z"
    }
  ],
  "page": 1,
  "size": 20,
  "hasMore": true
}
```

- 字段含义：
  - `id`：资讯 ID（雪花 ID，独立于 `know_posts` 的 ID 空间）。
  - `channel`：来源频道名（如 `TestFlightCN`）。
  - `title` / `description`：标题与摘要。
  - `sourceUrl`：原文链接，卡片跳原文用。
  - `publishedAt`：原文发布时间（按它倒序排列，不是入库时间）。
  - `hasMore`：是否还有下一页。

- 可能错误：

| 状态码 | code | 场景 |
| --- | --- | --- |
| 400 | `400 BAD_REQUEST` | `page` < 1 或 `size` 超出 1~50（服务端自动收敛，仅极端非法值触发） |

- 示例：

```bash
curl "http://localhost:8080/api/v1/botposts/feed?page=1&size=20"
curl "http://localhost:8080/api/v1/botposts/feed?page=1&size=20&channel=TestFlightCN"
```

## 资讯来源频道列表

- 方法与路径：`GET /api/v1/botposts/channels`
- 鉴权：公开
- 请求体：无
- 响应体（JSON，200）：

```json
{
  "channels": [
    {
      "channel": "TestFlightCN",
      "count": 42
    },
    {
      "channel": "AI前沿速递",
      "count": 18
    }
  ]
}
```

- 字段含义：
  - `channels`：已发布资讯的来源频道列表，按资讯条数倒序、频道名升序排列。
  - `channel`：来源频道名。
  - `count`：该频道当前已发布的资讯总条数。
- 可能错误：无特定业务错误，异常走全局 500。
- 示例：

```bash
curl "http://localhost:8080/api/v1/botposts/channels"
```

## 缓存说明

- 页面缓存：`botfeed:public:{size}:{page}:{channelScope}:v1`（`channelScope` 为 `all` 或 `ch:<Base64Url(channel)>`），TTL 30s + 随机抖动（0–10s）。
- 频道列表缓存：`botfeed:public:channels:v1`，TTL 60s + 随机抖动（0–10s）。
- 资讯无用户维度状态（无 liked/faved），缓存可直接整页返回，无回源覆盖逻辑。
- 新资讯入库后最长约 40s 出现在 Feed。

## 数据表（`know_posts_bot`）

- 与 `know_posts` 完全独立，便于对抓取数据做单独分析/二次加工。
- 去重键：`(channel, message_id)` 唯一；采集器用 `INSERT IGNORE` 幂等入库。
- 状态：`published` / `deleted`（软删除）。
- 建表脚本：`zhiguang_be/docs/sql/create_know_posts_bot.sql`。

## 资讯批量入库（内部接口）

- 方法与路径：`POST /api/internal/botpost/ingest`
- 鉴权：内部令牌 `X-Agent-Internal-Token`（环境变量 `AGENT_INTERNAL_TOKEN`，过滤器 `AgentInternalTokenAuthenticationFilter` 同时保护 `/api/internal/agent/**` 与 `/api/internal/botpost/**`）；仅 `ROLE_AGENT_INTERNAL` 可访问，普通用户 JWT 不可调用。
- 调用方：`news_collect/d1_pull.py`（从 Cloudflare D1 拉取采集结果后批量提交），不对外公开。
- 请求体（JSON）：

```json
{
  "items": [
    {
      "channel": "TestFlightCN",
      "messageId": "10123",
      "title": "Home Assistant 发布紧急安全更新",
      "description": "修复所依赖 orjson 库的安全漏洞…",
      "content": "完整正文（Markdown/纯文本）",
      "sourceUrl": "https://t.me/TestFlightCN/10123",
      "publishedAt": "2025-12-12T08:30:00Z"
    }
  ]
}
```

- 字段规则：

| 字段 | 必填 | 上限 | 行为 |
| --- | --- | --- | --- |
| `channel` | 是 | 128 | 首尾空白自动 trim |
| `messageId` | 是 | 64 | 去重键之一 |
| `title` | 是 | 300 | 超长截断 |
| `description` | 否 | 1000 | 空串存为 NULL |
| `content` | 否 | 60000 | 空串存为 NULL |
| `sourceUrl` | 否 | 1024 | 空串存为 NULL |
| `publishedAt` | 否 | — | 缺省用入库时间 |

- 响应体（JSON，200）：

```json
{ "received": 20, "inserted": 18, "skipped": 2 }
```

- 字段含义：`received` 本批提交条数；`inserted` 实际新增；`skipped` 因 `(channel, message_id)` 已存在被忽略。
- 服务端行为：
  - 逐条 `INSERT IGNORE`，单条重复不影响整批；
  - 幂等：同一批重复提交只会在第一次产生新增；
  - 本批 `inserted > 0` 时用 `SCAN botfeed:public:*` 清除 Feed 页面缓存，新资讯无需等待 30–40s TTL。
- 可能错误：

| 场景 | 状态码 | 说明 |
| --- | --- | --- |
| 令牌错误 | 401 | `Invalid Agent internal credential` |
| 后端未配置 `AGENT_INTERNAL_TOKEN` | 503 | `Agent internal credential is not configured` |
| 字段校验失败（如 `items` 为空、`channel` 超长） | 400 | 标准 Bean Validation 报文 |
- 示例：

```bash
curl -X POST http://localhost:8080/api/internal/botpost/ingest \
  -H "X-Agent-Internal-Token: $AGENT_INTERNAL_TOKEN" \
  -H "Content-Type: application/json; charset=utf-8" \
  -d '{"items":[{"channel":"TestFlightCN","messageId":"101","title":"示例标题","description":"摘要","content":"正文","sourceUrl":"https://t.me/TestFlightCN/101","publishedAt":"2025-12-12T08:30:00Z"}]}'
```
