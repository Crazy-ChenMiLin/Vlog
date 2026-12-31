# 知光知识社区 API 接口文档

> 本文件由 `Docs · API` 流水线自动生成，请勿手工编辑。

- 版本：`v1`
- 说明：知光知识社区（zhiguang）后端 HTTP 接口契约，由 springdoc 从 Controller 自动生成。  - 鉴权：除登录、公开 Feed 等少数接口外，均需在请求头携带 `Authorization: Bearer <accessToken>`；   点击右上角 Authorize 填入令牌后，Try it out 会自动附带。 - 错误响应：统一为 `{"code": "<错误
- 服务地址：http://127.0.0.1:18080
- 生成时间：2026-12-31 07:20:06 UTC

共 **93** 个路径，**93** 个数据模型。

## GEO · 内容输出

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/geo/llms.txt` | 输出 llms.txt 站点目录 |
| `GET` | `/api/v1/geo/posts/{id}.md` | 输出知文 Markdown 原文 |
| `GET` | `/api/v1/geo/render/post/{id}` | 输出爬虫直出 HTML |
| `GET` | `/api/v1/geo/sitemap.xml` | 输出站点地图 XML |
| `GET` | `/llms.txt` | 输出 llms.txt 站点目录 |
| `GET` | `/sitemap.xml` | 输出站点地图 XML |

### GET /api/v1/geo/llms.txt

输出 llms.txt 站点目录

公开访问、无需鉴权；按 llmstxt.org 规范输出站点导航与最新公开知文，响应缓存 5 分钟。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/geo/posts/{id}.md

输出知文 Markdown 原文

公开访问、无需鉴权；非公开知文返回 404，付费未解锁仅输出摘要与获取提示。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/geo/render/post/{id}

输出爬虫直出 HTML

公开访问、无需鉴权；服务端渲染语义化 HTML 并内嵌 TechArticle JSON-LD，响应缓存 5 分钟。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/geo/sitemap.xml

输出站点地图 XML

公开访问、无需鉴权；仅收录已公开发布的知文，响应缓存 5 分钟。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /llms.txt

输出 llms.txt 站点目录

公开访问、无需鉴权；按 llmstxt.org 规范输出站点导航与最新公开知文，响应缓存 5 分钟。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /sitemap.xml

输出站点地图 XML

公开访问、无需鉴权；仅收录已公开发布的知文，响应缓存 5 分钟。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## MCP · 模型上下文协议

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/mcp` | MCP JSON-RPC 入口 |

### POST /api/v1/mcp

MCP JSON-RPC 入口

公开访问、无需鉴权；支持 initialize、ping、tools/list、tools/call，通知类请求返回 202。

**请求体**：`JsonNode`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | JsonNode |

## 内部 · Agent 帖子读取

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/internal/agent/posts/{id}` | 读取知文详情 |

### GET /api/internal/agent/posts/{id}

读取知文详情

需 X-Agent-Internal-Token 内部令牌；付费知文仅返回简介，帖子不存在返回 400。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 内部 · 资讯入库

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/internal/know-posts-bot/ingest` | 批量写入抓取资讯 |

### POST /api/internal/know-posts-bot/ingest

批量写入抓取资讯

由 X-Agent-Internal-Token 内部令牌鉴权；按 (channel, messageId) 去重，重复条目直接跳过。

**请求体**：`BotPostIngestRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 反馈 · 站内反馈

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/feedback/issues` | 提交站内反馈 |

### POST /api/v1/feedback/issues

提交站内反馈

需登录；服务层按用户限流，直接创建 GitHub issue，超限时返回错误提示。

**请求体**：`FeedbackCreateRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 后台 · 商品管理

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/admin/know-posts` | 分页查询知文商品 |
| `DELETE` | `/api/v1/admin/know-posts/{id}` | 删除知文商品 |

### GET /api/v1/admin/know-posts

分页查询知文商品

仅管理员可访问；page 从 1 开始，size 上限 50，keyword 可选模糊过滤。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |
| `keyword` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### DELETE /api/v1/admin/know-posts/{id}

删除知文商品

仅管理员可访问；执行软删除，商品不存在或已删除返回 400。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 存储 · 预签名直传

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/storage/presign` | 生成直传预签名 URL |

### POST /api/v1/storage/presign

生成直传预签名 URL

需登录；postId 必须属于当前用户且未删除，scene 决定对象路径与 Content-Type，URL 有效期 10 分钟。

**请求体**：`StoragePresignRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 市集 · 商品与订单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/knowposts/{postId}/apply-lines` | 提交商品上架申请 |
| `GET` | `/api/v1/market/application-rules` | 获取市集申请规则 |
| `GET` | `/api/v1/market/listing-apply-lines` | 分页查询我的申请 |
| `GET` | `/api/v1/market/listing-apply-lines/pending-count` | 统计待处理申请数 |
| `GET` | `/api/v1/market/listing-order-lines` | 分页查询我的订单 |
| `GET` | `/api/v1/market/listings/mine` | 查询我的市集作品 |
| `POST` | `/api/v1/market/listings/{listingId}/order-lines` | 创建商品订单 |
| `PATCH` | `/api/v1/market/listings/{listingId}/status` | 切换商品上下架 |
| `GET` | `/api/v1/market/notice-reads` | 轮询市集公告 |
| `GET` | `/api/v1/market/notice-reads/page` | 分页查询我的消息 |
| `POST` | `/api/v1/market/notice-reads/read` | 标记消息已读 |
| `GET` | `/api/v1/market/notice-reads/status` | 查询消息未读数 |
| `GET` | `/api/v1/market/order-lines/{orderNo}` | 查询订单详情 |
| `POST` | `/api/v1/market/order-lines/{orderNo}/refresh` | 刷新订单状态 |
| `POST` | `/api/v1/webhooks/approval-gateway` | 接收审批网关回调 |

### POST /api/v1/knowposts/{postId}/apply-lines

提交商品上架申请

需登录；为指定知文提交上架市集的申请并返回申请视图。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `postId` | path | 是 |  |

**请求体**：`MarketApplyRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/application-rules

获取市集申请规则

需登录访问，返回上架商品需遵循的申请规则说明。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/listing-apply-lines

分页查询我的申请

需登录；可按审批状态、上架状态与关键词筛选，默认第 1 页、每页 20 条。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `approvalStatus` | query | 否 |  |
| `listingStatus` | query | 否 |  |
| `keyword` | query | 否 |  |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/listing-apply-lines/pending-count

统计待处理申请数

需登录；返回本人待处理上架申请的条数。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/listing-order-lines

分页查询我的订单

需登录；可按订单状态与关键词筛选，默认第 1 页、每页 20 条。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `status` | query | 否 |  |
| `keyword` | query | 否 |  |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/listings/mine

查询我的市集作品

需登录；不传 page/size 时返回数组，传分页参数时返回分页结果。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/market/listings/{listingId}/order-lines

创建商品订单

需登录；对指定商品下单并返回订单视图。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `listingId` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### PATCH /api/v1/market/listings/{listingId}/status

切换商品上下架

需登录；仅支持在 ON_SALE 与 OFF_SALE 之间切换。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `listingId` | path | 是 |  |

**请求体**：`ListingStatusRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/notice-reads

轮询市集公告

需登录；按 after 游标增量返回公告，供外部轮询（前端已改为只读消息页）。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `after` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/notice-reads/page

分页查询我的消息

需登录；倒序返回市集消息，支持按消息类型、未读状态与关键词筛选，含总条数、未读数与已读位置。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `event` | query | 否 |  |
| `unreadOnly` | query | 否 |  |
| `keyword` | query | 否 |  |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/market/notice-reads/read

标记消息已读

需登录；传 lastReadId 推进到指定消息，不传则全部标记为已读。

**请求体**：`MarkNoticesReadRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/notice-reads/status

查询消息未读数

需登录；返回未读消息数与已读位置，用于导航红点。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/order-lines/{orderNo}

查询订单详情

需登录；按订单号返回本人订单视图。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orderNo` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/market/order-lines/{orderNo}/refresh

刷新订单状态

需登录；按订单号重新拉取最新订单状态。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orderNo` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/webhooks/approval-gateway

接收审批网关回调

公开回调；校验时间戳与签名请求头，重复回调按幂等处理。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `X-Approval-Timestamp` | header | 是 |  |
| `X-Approval-Signature` | header | 是 |  |

**请求体**：内联对象

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 推荐 · 知文发现

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/knowposts/feed/recommended` | 查询推荐知文流 |
| `GET` | `/api/v1/knowposts/{id}/related` | 查询知文相关推荐 |

### GET /api/v1/knowposts/feed/recommended

查询推荐知文流

需登录；结合关注关系、收藏标签、热度和发布时间排序，游标仅适用于同一账号和筛选条件。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `size` | query | 否 |  |
| `priceType` | query | 否 |  |
| `cursor` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 410 | 游标已失效，请从第一页重新加载 | — |
| 200 | 推荐知文页 | — |

### GET /api/v1/knowposts/{id}/related

查询知文相关推荐

需登录；按当前知文和收藏偏好推荐公开知文，游标仅适用于同一账号、知文与页大小。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |
| `size` | query | 否 |  |
| `cursor` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 410 | 游标已失效，请从第一页重新加载 | — |
| 200 | 相关推荐页 | — |
| 401 | 需要登录 | — |
| 503 | 推荐暂不可用 | — |
| 404 | 当前知文不存在或不可见 | — |

## 搜索 · 全文检索

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/search` | 关键词检索知文 |
| `GET` | `/api/v1/search/suggest` | 查询检索联想建议 |

### GET /api/v1/search

关键词检索知文

公开访问、无需鉴权；支持标签过滤、priceType（all/free/paid）筛选与 Base64URL 游标分页，登录后按已解锁付费内容返回。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `q` | query | 是 |  |
| `size` | query | 否 |  |
| `tags` | query | 否 |  |
| `after` | query | 否 |  |
| `priceType` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/search/suggest

查询检索联想建议

公开访问、无需鉴权；基于 Completion Suggester 按前缀返回联想词，size 默认 10。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `prefix` | query | 是 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 支付 · 权益查询

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/payment/consult` | 查询当前用户购买权益 |
| `GET` | `/api/v1/payment/product` | 查询 Vibe 商品信息 |

### GET /api/v1/payment/consult

查询当前用户购买权益

需登录；按当前用户查询支付宝权益决策，待购买时附带购买链接或二维码。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/payment/product

查询 Vibe 商品信息

需登录（access 令牌）；透传支付宝商品名称、能力状态与计费模式，支付未配置时返回 503。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 智能工作台 · 会话

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/agent-workspace/admin/conversations` | 分页查询工作台会话 |
| `GET` | `/api/v1/agent-workspace/admin/conversations/{id}` | 查询工作台会话详情 |
| `GET` | `/api/v1/agent-workspace/conversations` | 列出个人会话 |
| `POST` | `/api/v1/agent-workspace/conversations` | 创建个人会话 |
| `GET` | `/api/v1/agent-workspace/conversations/{id}` | 查询个人会话 |
| `POST` | `/api/v1/agent-workspace/conversations/{id}/messages` | 发消息并等待回复 |

### GET /api/v1/agent-workspace/admin/conversations

分页查询工作台会话

仅管理员可访问并记录审计；页码从 1 开始，可按用户 ID 筛选。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `ownerId` | query | 否 |  |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/agent-workspace/admin/conversations/{id}

查询工作台会话详情

仅管理员可跨用户只读访问并记录审计。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/agent-workspace/conversations

列出个人会话

需访问令牌；仅返回当前用户会话，按最近更新排序。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/agent-workspace/conversations

创建个人会话

需访问令牌；创建空会话，不调用工作进程。

**请求体**：`ConversationCreateRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 201 | Created | — |

### GET /api/v1/agent-workspace/conversations/{id}

查询个人会话

需访问令牌；他人的会话与不存在的会话均返回 404。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/agent-workspace/conversations/{id}/messages

发消息并等待回复

需访问令牌及会话所有权；同会话一次只处理一条消息，成功后同时保存提问与回复。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`MessageCreateRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 智能工作台 · 项目

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/agent-workspace/admin/projects` | 分页查询工作台项目 |
| `GET` | `/api/v1/agent-workspace/admin/projects/{id}` | 查询工作台项目详情 |
| `GET` | `/api/v1/agent-workspace/admin/projects/{id}/files/{fileId}` | 读取工作台项目文件 |
| `GET` | `/api/v1/agent-workspace/projects` | 列出个人项目 |
| `POST` | `/api/v1/agent-workspace/projects` | 创建个人项目 |
| `GET` | `/api/v1/agent-workspace/projects/{id}` | 查询个人项目 |
| `GET` | `/api/v1/agent-workspace/projects/{id}/files/{fileId}` | 读取个人项目文件 |
| `POST` | `/api/v1/agent-workspace/projects/{id}/tasks` | 运行项目任务 |

### GET /api/v1/agent-workspace/admin/projects

分页查询工作台项目

仅管理员可访问并记录审计；页码从 1 开始，可按所有者 ID 筛选。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `ownerId` | query | 否 |  |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/agent-workspace/admin/projects/{id}

查询工作台项目详情

仅管理员可跨用户只读访问并记录审计。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/agent-workspace/admin/projects/{id}/files/{fileId}

读取工作台项目文件

仅管理员可在指定项目中跨用户只读访问文本产物，并记录审计。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |
| `fileId` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/agent-workspace/projects

列出个人项目

需访问令牌；仅返回当前用户的项目，按最近更新排序。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/agent-workspace/projects

创建个人项目

需访问令牌；创建私有空项目，不调用工作进程。

**请求体**：`ProjectCreateRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 201 | Created | — |

### GET /api/v1/agent-workspace/projects/{id}

查询个人项目

需访问令牌；他人的项目与不存在的项目均返回 404。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/agent-workspace/projects/{id}/files/{fileId}

读取个人项目文件

需访问令牌；仅可读取指定自有项目中的文本产物。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |
| `fileId` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/agent-workspace/projects/{id}/tasks

运行项目任务

需访问令牌及项目所有权；同项目一次只运行一项任务，已受理的失败写入任务状态。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`ProjectTaskCreateRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 用户关系 · 关注与粉丝

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/relation/counter` | 查询用户维度计数 |
| `POST` | `/api/v1/relation/follow` | 关注目标用户 |
| `GET` | `/api/v1/relation/followers` | 分页查询粉丝列表 |
| `GET` | `/api/v1/relation/following` | 分页查询关注列表 |
| `GET` | `/api/v1/relation/status` | 查询关系三态 |
| `POST` | `/api/v1/relation/unfollow` | 取消关注目标用户 |

### GET /api/v1/relation/counter

查询用户维度计数

需 Bearer 令牌；返回关注/粉丝/发文/获赞/获藏计数，SDS 缺失或异常时自动重建，重建失败兜底返回 0。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `userId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/relation/follow

关注目标用户

需 Bearer 令牌；当前登录用户关注 toUserId，返回是否关注成功。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `toUserId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/relation/followers

分页查询粉丝列表

需 Bearer 令牌；limit 会被限制在 1~100，cursor 为空时按 offset 偏移分页。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `userId` | query | 是 |  |
| `limit` | query | 否 |  |
| `offset` | query | 否 |  |
| `cursor` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/relation/following

分页查询关注列表

需 Bearer 令牌；limit 会被限制在 1~100，cursor 为空时按 offset 偏移分页。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `userId` | query | 是 |  |
| `limit` | query | 否 |  |
| `offset` | query | 否 |  |
| `cursor` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/relation/status

查询关系三态

需 Bearer 令牌；返回当前用户与 toUserId 的 following/followedBy/mutual 三个布尔值。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `toUserId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/relation/unfollow

取消关注目标用户

需 Bearer 令牌；当前登录用户取消对 toUserId 的关注，返回是否取消成功。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `toUserId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 用户资料 · 个人主页

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `PATCH` | `/api/v1/profile` | 更新个人资料 |
| `POST` | `/api/v1/profile/avatar` | 上传头像 |

### PATCH /api/v1/profile

更新个人资料

需 Bearer 令牌；请求体支持部分字段更新，用户 ID 从 JWT 解析以避免越权。

**请求体**：`ProfilePatchRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/profile/avatar

上传头像

需 Bearer 令牌；multipart/form-data 上传文件，先写入对象存储再把 URL 回写到资料。

**请求体**：内联对象

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 知文 · RAG 问答

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/knowposts/qa/chat/stream` | 多轮对话问答流 |
| `GET` | `/api/v1/knowposts/qa/debug` | 全库检索调试 |
| `GET` | `/api/v1/knowposts/qa/stream` | 全库问答流 |
| `GET` | `/api/v1/knowposts/{id}/qa/debug` | 单篇知文检索调试 |
| `GET` | `/api/v1/knowposts/{id}/qa/stream` | 单篇知文问答流 |
| `POST` | `/api/v1/knowposts/{id}/rag/reindex` | 重建单篇知文索引 |

### POST /api/v1/knowposts/qa/chat/stream

多轮对话问答流

需登录且具备 VIP 权限；经限流后以 SSE 返回，触发限流时推送 error 事件。

**请求体**：`RagChatStreamRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/qa/debug

全库检索调试

公开接口，无需登录；返回全库检索命中的调试片段。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `question` | query | 是 |  |
| `topK` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/qa/stream

全库问答流

需登录且具备 VIP 权限；不限定具体知文，以 SSE 流式返回。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `question` | query | 是 |  |
| `topK` | query | 否 |  |
| `evalRunId` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/{id}/qa/debug

单篇知文检索调试

无需登录即可调用，付费知文需已购买；返回检索命中的调试片段。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |
| `question` | query | 是 |  |
| `topK` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/{id}/qa/stream

单篇知文问答流

需登录且具备 VIP 权限，付费知文需已购买；以 SSE 流式返回。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |
| `question` | query | 是 |  |
| `topK` | query | 否 |  |
| `evalRunId` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/{id}/rag/reindex

重建单篇知文索引

手动触发指定知文的分片索引重建，返回本次重建的切片数。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 知文 · 创作与发布

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/knowposts/detail/{id}` | 查询知文详情 |
| `POST` | `/api/v1/knowposts/drafts` | 创建知文草稿 |
| `GET` | `/api/v1/knowposts/feed` | 查询首页知文流 |
| `GET` | `/api/v1/knowposts/mine` | 查询我的已发布知文 |
| `PATCH` | `/api/v1/knowposts/{id}` | 更新知文元数据 |
| `DELETE` | `/api/v1/knowposts/{id}` | 删除知文 |
| `POST` | `/api/v1/knowposts/{id}/content/confirm` | 确认内容上传结果 |
| `POST` | `/api/v1/knowposts/{id}/publish` | 发布知文 |
| `PATCH` | `/api/v1/knowposts/{id}/top` | 设置知文置顶 |
| `PATCH` | `/api/v1/knowposts/{id}/visibility` | 设置知文可见性 |

### GET /api/v1/knowposts/detail/{id}

查询知文详情

需登录；非公开知文仅作者本人可见，响应头禁用缓存。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/drafts

创建知文草稿

需登录；新建草稿并返回其 ID，默认类型为 image_text。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/feed

查询首页知文流

公开接口；返回已发布公开知文的分页流，默认每页 20、最大 50，支持按 priceType（all/free/paid）筛选公开与付费文章。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |
| `priceType` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/mine

查询我的已发布知文

需登录；分页返回当前用户已发布的知文，默认每页 20、最大 50。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### PATCH /api/v1/knowposts/{id}

更新知文元数据

需登录；按字段增量更新标题、标签、可见性、置顶与媒体列表。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`KnowPostPatchRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### DELETE /api/v1/knowposts/{id}

删除知文

需登录；对指定知文做软删除，成功返回 204。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/{id}/content/confirm

确认内容上传结果

需登录；上传成功后回传对象存储信息并写入记录，成功返回 204。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`KnowPostContentConfirmRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/{id}/publish

发布知文

需登录；状态置为 published，携带申请信息时同步提交市集上架申请。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`MarketApplyRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### PATCH /api/v1/knowposts/{id}/top

设置知文置顶

需登录；更新指定知文的置顶状态，成功返回 204。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`KnowPostTopPatchRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### PATCH /api/v1/knowposts/{id}/visibility

设置知文可见性

需登录；更新指定知文的可见性权限，成功返回 204。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`KnowPostVisibilityPatchRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 站点 · 矩阵导航

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/sites` | 搜索或筛选站点 |

### GET /api/v1/sites

搜索或筛选站点

公开访问、无需鉴权；q 匹配站点名称/域名/描述/标签，category 为分类 key（默认 all），返回各分类数量与命中站点列表。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `q` | query | 否 | 搜索关键词，最长 50 字符 |
| `category` | query | 否 | 分类 key：all/cloud/ai/tools/portal/service，默认 all |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 计数 · 互动写入

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/action/fav` | 收藏实体 |
| `POST` | `/api/v1/action/like` | 点赞实体 |
| `POST` | `/api/v1/action/unfav` | 取消收藏实体 |
| `POST` | `/api/v1/action/unlike` | 取消点赞实体 |

### POST /api/v1/action/fav

收藏实体

需登录；幂等写入，changed 表示本次是否真正改变状态，返回 faved 当前状态。

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/action/like

点赞实体

需登录；幂等写入，changed 表示本次是否真正改变状态，返回 liked 当前状态。

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/action/unfav

取消收藏实体

需登录；重复取消不报错，changed 标识状态是否变化，返回 faved 当前状态。

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/action/unlike

取消点赞实体

需登录；重复取消不报错，changed 标识状态是否变化，返回 liked 当前状态。

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 计数 · 指标读取

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/counter/{etype}/{eid}` | 查询实体计数汇总 |

### GET /api/v1/counter/{etype}/{eid}

查询实体计数汇总

需登录；metrics 为逗号分隔指标，缺省返回全部支持指标，未知指标自动忽略。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `etype` | path | 是 |  |
| `eid` | path | 是 |  |
| `metrics` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 认证 · GitHub 登录

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/github/callback` | 用授权码登录 GitHub 账号 |
| `GET` | `/api/v1/auth/github/login-url` | 获取 GitHub 授权页地址 |

### GET /api/v1/auth/github/callback

用授权码登录 GitHub 账号

公开接口；code 必填，换取 JWT 后返回与验证码登录一致的认证响应。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/github/login-url

获取 GitHub 授权页地址

公开接口；返回 GitHub 授权页 URL，前端跳转授权后由 GitHub 回调带回 code。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 认证 · 校园账号登录

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/campus/callback` | 用授权码登录校园账号 |
| `GET` | `/api/v1/auth/campus/login-url` | 获取校园授权页地址 |

### GET /api/v1/auth/campus/callback

用授权码登录校园账号

公开接口；code 与 state 均必填，换取令牌后返回与验证码登录一致的认证响应。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | query | 是 |  |
| `state` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/campus/login-url

获取校园授权页地址

公开接口；返回校园认证授权页 URL，前端需跳转该地址发起 OIDC 授权。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 认证 · 登录与令牌

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/auth/login` | 登录获取令牌对 |
| `POST` | `/api/v1/auth/logout` | 登出并撤销刷新令牌 |
| `GET` | `/api/v1/auth/me` | 查询当前登录用户信息 |
| `POST` | `/api/v1/auth/password/reset` | 重置密码 |
| `POST` | `/api/v1/auth/register` | 注册新用户并自动登录 |
| `POST` | `/api/v1/auth/send-code` | 发送短信或邮箱验证码 |
| `POST` | `/api/v1/auth/token/refresh` | 刷新访问令牌 |

### POST /api/v1/auth/login

登录获取令牌对

公开接口；支持密码或验证码两种通道，成功后签发 Access/Refresh Token 并记录客户端审计信息。

**请求体**：`LoginRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/logout

登出并撤销刷新令牌

公开接口；传入合法 Refresh Token 即撤销其白名单记录，成功返回 204 无响应体。

**请求体**：`LogoutRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/me

查询当前登录用户信息

需 Bearer 令牌；从 JWT 解析用户 ID，返回当前用户概要信息。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/password/reset

重置密码

公开接口；验证码校验通过后更新密码哈希，并撤销该用户全部刷新令牌强制下线。

**请求体**：`PasswordResetRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/register

注册新用户并自动登录

公开接口；校验验证码后创建用户，可选密码需通过复杂度校验，成功后直接签发 Access/Refresh Token。

**请求体**：`RegisterRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/send-code

发送短信或邮箱验证码

公开接口；按 identifierType 发送 PHONE/EMAIL 验证码，scene 决定 REGISTER/LOGIN/RESET_PASSWORD 场景，返回过期秒数。

**请求体**：`SendCodeRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/token/refresh

刷新访问令牌

公开接口；校验 Refresh Token 合法性与白名单后签发新令牌对，并撤销旧刷新令牌。

**请求体**：`TokenRefreshRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 认证 · 第三方登录

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/oauth/providers` | 列出可用登录渠道 |
| `GET` | `/api/v1/auth/oauth/{provider}/callback` | 用授权码完成登录 |
| `GET` | `/api/v1/auth/oauth/{provider}/login-url` | 获取指定渠道授权地址 |

### GET /api/v1/auth/oauth/providers

列出可用登录渠道

公开接口；返回 auth.oauth.providers 中已启用的渠道列表，前端据此渲染登录按钮。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/oauth/{provider}/callback

用授权码完成登录

公开接口；code 必填，state 透传给渠道校验，成功后返回与密码登录一致的令牌对。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `provider` | path | 是 |  |
| `code` | query | 否 |  |
| `state` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/oauth/{provider}/login-url

获取指定渠道授权地址

公开接口；provider 需为已启用渠道的 key，返回可直接跳转的授权页 URL。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `provider` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 评测 · RAG 基准

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/internal/rag-benchmark/single-case` | 执行单题 RAG 评测 |

### POST /api/internal/rag-benchmark/single-case

执行单题 RAG 评测

内部接口；默认 JWT 鉴权，CI 可用 X-Benchmark-Token，caseId 不存在返回 404。

**请求体**：`BenchmarkSingleCaseRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 评论 · 帖子评论

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/comments` | 分页查询帖子评论 |
| `POST` | `/api/v1/comments` | 发表评论 |

### GET /api/v1/comments

分页查询帖子评论

公开接口；按 postId 分页返回主评论，并在每条主评论的 replies 中附带 @知光 回复，page 从 1 开始，size 默认 20。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `postId` | query | 是 |  |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/comments

发表评论

需 Bearer 令牌；postId 需为合法数字，评论提交成功后触发 Agent 处理，成功返回 204。

**请求体**：`CreateCommentRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 资讯 · 抓取 Feed

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/know-posts-bot/channels` | 查询资讯来源频道 |
| `GET` | `/api/v1/know-posts-bot/feed` | 分页查询资讯 Feed |

### GET /api/v1/know-posts-bot/channels

查询资讯来源频道

公开访问、无需鉴权；返回已发布资讯的来源频道及各自条数。

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/know-posts-bot/feed

分页查询资讯 Feed

公开访问、无需鉴权；默认每页 20 条、上限 50，可按 channel 筛选。

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |
| `channel` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 数据模型

### AdminConversationPageResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |

### AdminProductItem

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `creatorId` | string | 否 |  |
| `authorNickname` | string | 否 |  |
| `status` | string | 否 |  |
| `visible` | string | 否 |  |
| `publishTime` | string | 否 |  |
| `createTime` | string | 否 |  |

### AdminProductPage

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |

### AdminProjectPageResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |

### AgentPostView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | integer | 否 |  |
| `title` | string | 否 |  |
| `content` | string | 否 |  |
| `authorNickname` | string | 否 |  |
| `tags` | string | 否 |  |

### ApplicationRules

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `available` | boolean | 否 |  |
| `minPriceFen` | integer | 否 |  |
| `maxPriceFen` | integer | 否 |  |

### ApplicationView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `listingId` | string | 否 |  |
| `requestedPriceFen` | integer | 否 |  |
| `requestedTotalStock` | integer | 否 |  |
| `applyReason` | string | 否 |  |
| `attachmentUrl` | string | 否 |  |
| `status` | string | 否 |  |
| `rejectReason` | string | 否 |  |

### AuthResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `user` | AuthUserResponse | 否 |  |
| `token` | TokenResponse | 否 |  |

### AuthUserResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | integer | 否 |  |
| `nickname` | string | 否 |  |
| `avatar` | string | 否 |  |
| `phone` | string | 否 |  |
| `zhId` | string | 否 |  |
| `birthday` | string | 否 |  |
| `school` | string | 否 |  |
| `bio` | string | 否 |  |
| `gender` | string | 否 |  |
| `tagJson` | string | 否 |  |
| `role` | string | 否 |  |
| `permissions` | array | 否 |  |

### BenchmarkSingleCaseRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `runId` | string | 是 |  |
| `caseId` | string | 是 |  |
| `datasetVersion` | string | 否 |  |
| `topK` | integer | 否 |  |

### BotPostChannelResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `channel` | string | 否 |  |
| `count` | integer | 否 |  |

### BotPostChannelsResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `channels` | array | 否 |  |

### BotPostIngestItem

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `channel` | string | 是 |  |
| `messageId` | string | 是 |  |
| `title` | string | 是 |  |
| `description` | string | 否 |  |
| `content` | string | 否 |  |
| `sourceUrl` | string | 否 |  |
| `publishedAt` | string | 否 |  |

### BotPostIngestRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 是 |  |

### BotPostIngestResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `received` | integer | 否 |  |
| `inserted` | integer | 否 |  |
| `skipped` | integer | 否 |  |

### BotPostItemResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `channel` | string | 否 |  |
| `title` | string | 否 |  |
| `description` | string | 否 |  |
| `sourceUrl` | string | 否 |  |
| `publishedAt` | string | 否 |  |

### BotPostPageResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |
| `hasMore` | boolean | 否 |  |

### CampusLoginUrlResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | integer | 否 |  |
| `message` | string | 否 |  |
| `loginUrl` | string | 否 |  |

### CommentResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | integer | 否 |  |
| `postId` | integer | 否 |  |
| `userId` | integer | 否 |  |
| `authorType` | string | 否 | 评论作者类型：USER=普通用户，AGENT=知光 Agent |
| `replyCommentId` | integer | 否 | 所回复的评论 ID（Agent 回复时指向触发评论） |
| `replyToNickname` | string | 否 | 所回复评论的作者昵称 |
| `content` | string | 否 |  |
| `nickname` | string | 否 |  |
| `avatar` | string | 否 |  |
| `createTime` | string | 否 |  |
| `replies` | array | 否 | 挂在该评论下的回复列表（如 @知光 的回复） |

### ConversationCreateRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 是 |  |

### ConversationDetailResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `updatedAt` | string | 否 |  |
| `messages` | array | 否 |  |
| `running` | boolean | 否 |  |

### ConversationSummaryResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `updatedAt` | string | 否 |  |

### CounterReadResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `entityType` | string | 否 |  |
| `entityId` | string | 否 |  |
| `counts` | object | 否 |  |

### CounterWriteRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `entityType` | string | 是 |  |
| `entityId` | string | 是 |  |

### CreateCommentRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `postId` | string | 是 |  |
| `content` | string | 是 |  |

### FeedItemResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `description` | string | 否 |  |
| `coverImage` | string | 否 |  |
| `tags` | array | 否 |  |
| `authorAvatar` | string | 否 |  |
| `authorNickname` | string | 否 |  |
| `tagJson` | string | 否 |  |
| `likeCount` | integer | 否 |  |
| `favoriteCount` | integer | 否 |  |
| `liked` | boolean | 否 |  |
| `faved` | boolean | 否 |  |
| `isTop` | boolean | 否 |  |
| `isPaid` | boolean | 否 |  |
| `priceFen` | integer | 否 |  |
| `hasEntitlement` | boolean | 否 |  |

### FeedPageResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |
| `hasMore` | boolean | 否 |  |

### FeedbackCreateRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 是 |  |
| `body` | string | 是 |  |
| `kind` | string | 否 |  |
| `pageUrl` | string | 否 |  |
| `expectation` | string | 否 |  |
| `steps` | string | 否 |  |

### FeedbackCreateResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `number` | integer | 否 |  |
| `url` | string | 否 |  |

### FileSummaryResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `name` | string | 否 |  |
| `createdAt` | string | 否 |  |

### GitHubLoginUrlResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | integer | 否 |  |
| `message` | string | 否 |  |
| `loginUrl` | string | 否 |  |

### GraphContextDebugDTO

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `matchedEntities` | array | 否 |  |
| `llmEntities` | array | 否 |  |
| `relationIntent` | string | 否 |  |
| `questionType` | string | 否 |  |
| `relations` | array | 否 |  |
| `parentConcepts` | array | 否 |  |
| `expandedTerms` | array | 否 |  |

### GraphEntity

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `name` | string | 否 |  |
| `aliases` | array | 否 |  |

### GraphRelation

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `source` | string | 否 |  |
| `type` | string | 否 |  |
| `target` | string | 否 |  |
| `description` | string | 否 |  |

### ItemResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `updatedAt` | string | 否 |  |
| `ownerId` | string | 否 |  |

### JsonNode

（无字段）

### KnowPostContentConfirmRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `objectKey` | string | 是 |  |
| `etag` | string | 是 |  |
| `size` | integer | 是 |  |
| `sha256` | string | 是 |  |

### KnowPostDetailResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `description` | string | 否 |  |
| `contentUrl` | string | 否 |  |
| `images` | array | 否 |  |
| `videoUrl` | string | 否 |  |
| `tags` | array | 否 |  |
| `authorId` | string | 否 |  |
| `authorAvatar` | string | 否 |  |
| `authorNickname` | string | 否 |  |
| `authorTagJson` | string | 否 |  |
| `likeCount` | integer | 否 |  |
| `favoriteCount` | integer | 否 |  |
| `liked` | boolean | 否 |  |
| `faved` | boolean | 否 |  |
| `isTop` | boolean | 否 |  |
| `visible` | string | 否 |  |
| `type` | string | 否 |  |
| `publishTime` | string | 否 |  |
| `canRead` | boolean | 否 |  |
| `hasEntitlement` | boolean | 否 |  |
| `canApply` | boolean | 否 |  |
| `needsPrivateContent` | boolean | 否 |  |
| `listing` | ListingView | 否 |  |
| `applyLine` | ApplicationView | 否 |  |
| `coverUrl` | string | 否 |  |

### KnowPostDraftCreateResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |

### KnowPostPatchRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 否 |  |
| `tagId` | integer | 否 |  |
| `tags` | array | 否 |  |
| `imgUrls` | array | 否 |  |
| `videoUrl` | string | 否 |  |
| `visible` | string | 否 |  |
| `isTop` | boolean | 否 |  |
| `description` | string | 否 |  |
| `coverUrl` | string | 否 |  |

### KnowPostTopPatchRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `isTop` | boolean | 是 |  |

### KnowPostVisibilityPatchRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `visible` | string | 是 |  |

### ListingStatusRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `status` | string | 是 |  |

### ListingStatusView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `postId` | string | 否 |  |
| `status` | string | 否 |  |
| `updatedAt` | string | 否 |  |

### ListingView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `postId` | string | 否 |  |
| `sellerId` | string | 否 |  |
| `priceFen` | integer | 否 |  |
| `totalStock` | integer | 否 |  |
| `status` | string | 否 |  |

### LoginRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `identifierType` | string | 是 |  |
| `identifier` | string | 是 |  |
| `code` | string | 否 |  |
| `password` | string | 否 |  |

### LogoutRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `refreshToken` | string | 是 |  |

### MarkNoticesReadRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `lastReadId` | string | 否 |  |

### MarketApplyRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `requestedPriceFen` | integer | 是 |  |
| `requestedTotalStock` | integer | 否 |  |
| `applyReason` | string | 是 |  |
| `attachmentUrl` | string | 是 |  |

### MessageCreateRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `content` | string | 是 |  |

### MessageResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `role` | string | 否 |  |
| `content` | string | 否 |  |
| `createdAt` | string | 否 |  |

### MyApplicationItem

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `listingId` | string | 否 |  |
| `postId` | string | 否 |  |
| `title` | string | 否 |  |
| `requestedPriceFen` | integer | 否 |  |
| `requestedTotalStock` | integer | 否 |  |
| `approvalStatus` | string | 否 |  |
| `approvalStatusLabel` | string | 否 |  |
| `rejectReason` | string | 否 |  |
| `listingStatus` | string | 否 |  |
| `listingStatusLabel` | string | 否 |  |
| `finalPriceFen` | integer | 否 |  |
| `createdAt` | string | 否 |  |
| `updatedAt` | string | 否 |  |

### MyApplicationPage

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |

### MyOrderItem

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `orderNo` | string | 否 |  |
| `listingId` | string | 否 |  |
| `postId` | string | 否 |  |
| `title` | string | 否 |  |
| `sellerId` | string | 否 |  |
| `sellerNickname` | string | 否 |  |
| `amountFen` | integer | 否 |  |
| `status` | string | 否 |  |
| `statusLabel` | string | 否 |  |
| `purchaseUrl` | string | 否 |  |
| `purchaseQrCode` | string | 否 |  |
| `alipayTradeNo` | string | 否 |  |
| `expiresAt` | string | 否 |  |
| `paidAt` | string | 否 |  |
| `createdAt` | string | 否 |  |
| `hasEntitlement` | boolean | 否 |  |
| `listingStatus` | string | 否 |  |

### MyOrderPage

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |
| `paidCount` | integer | 否 |  |
| `purchasedCount` | integer | 否 |  |
| `paidTotalFen` | integer | 否 |  |

### Notice

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `postId` | string | 否 |  |
| `title` | string | 否 |  |
| `event` | string | 否 |  |
| `remark` | string | 否 |  |
| `createdAt` | string | 否 |  |

### NoticePage

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |
| `unreadCount` | integer | 否 |  |
| `lastReadId` | string | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |

### NoticeStatus

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `unreadCount` | integer | 否 |  |
| `lastReadId` | string | 否 |  |

### OAuthLoginUrlResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | integer | 否 |  |
| `message` | string | 否 |  |
| `loginUrl` | string | 否 |  |

### OAuthProviderView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `type` | string | 否 |  |
| `name` | string | 否 |  |
| `icon` | string | 否 |  |

### OAuthProvidersResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | integer | 否 |  |
| `message` | string | 否 |  |
| `providers` | array | 否 |  |

### OrderView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orderNo` | string | 否 |  |
| `listingId` | string | 否 |  |
| `buyerId` | string | 否 |  |
| `sellerId` | string | 否 |  |
| `amountFen` | integer | 否 |  |
| `status` | string | 否 |  |
| `purchaseUrl` | string | 否 |  |
| `purchaseQrCode` | string | 否 |  |
| `alipayTradeNo` | string | 否 |  |
| `expiresAt` | string | 否 |  |
| `paidAt` | string | 否 |  |
| `createdAt` | string | 否 |  |
| `hasEntitlement` | boolean | 否 |  |
| `paymentMessage` | string | 否 |  |

### PasswordResetRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `identifierType` | string | 是 |  |
| `identifier` | string | 是 |  |
| `code` | string | 是 |  |
| `newPassword` | string | 是 |  |

### ProfilePatchRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `nickname` | string | 否 |  |
| `bio` | string | 否 |  |
| `gender` | string | 否 |  |
| `birthday` | string | 否 |  |
| `zgId` | string | 否 |  |
| `school` | string | 否 |  |
| `tagJson` | string | 否 |  |

### ProfileResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | integer | 否 |  |
| `nickname` | string | 否 |  |
| `avatar` | string | 否 |  |
| `bio` | string | 否 |  |
| `zgId` | string | 否 |  |
| `gender` | string | 否 |  |
| `birthday` | string | 否 |  |
| `school` | string | 否 |  |
| `phone` | string | 否 |  |
| `email` | string | 否 |  |
| `tagJson` | string | 否 |  |

### ProjectCreateRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 是 |  |

### ProjectDetailResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `updatedAt` | string | 否 |  |
| `files` | array | 否 |  |
| `tasks` | array | 否 |  |

### ProjectFileResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `name` | string | 否 |  |
| `content` | string | 否 |  |
| `createdAt` | string | 否 |  |

### ProjectSummaryResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `title` | string | 否 |  |
| `updatedAt` | string | 否 |  |

### ProjectTaskCreateRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `instruction` | string | 是 |  |

### RagAgentStepTrace

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `stepName` | string | 否 |  |
| `decision` | string | 否 |  |
| `success` | boolean | 否 |  |
| `costMs` | integer | 否 |  |
| `summary` | string | 否 |  |

### RagChatStreamRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `conversationId` | integer | 否 |  |
| `scope` | string | 是 |  |
| `postId` | integer | 否 |  |
| `question` | string | 是 |  |
| `topK` | integer | 否 |  |

### RagRetrievalDebugDTO

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `scope` | string | 否 |  |
| `postId` | integer | 否 |  |
| `question` | string | 否 |  |
| `hypotheticalAnswer` | string | 否 |  |
| `similarityThreshold` | number | 否 |  |
| `graphContext` | GraphContextDebugDTO | 否 |  |
| `originalResults` | array | 否 |  |
| `hydeResults` | array | 否 |  |
| `keywordResults` | array | 否 |  |
| `fusedResults` | array | 否 |  |
| `rerankedResults` | array | 否 |  |
| `answerResults` | array | 否 |  |

### RagTranscriptCandidateDTO

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `rank` | integer | 否 |  |
| `chunkId` | string | 否 |  |
| `postId` | string | 否 |  |
| `score` | number | 否 |  |

### RagTranscriptDTO

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schemaVersion` | string | 否 |  |
| `traceId` | string | 否 |  |
| `scope` | string | 否 |  |
| `originalQuestion` | string | 否 |  |
| `standaloneQuestion` | string | 否 |  |
| `hypotheticalAnswer` | string | 否 |  |
| `topK` | integer | 否 |  |
| `stages` | array | 否 |  |
| `steps` | array | 否 |  |
| `finalAnswer` | string | 否 |  |
| `status` | string | 否 |  |
| `evaluation` | RagTranscriptEvaluationDTO | 否 |  |

### RagTranscriptEvaluationDTO

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `runId` | string | 否 |  |
| `caseId` | string | 否 |  |
| `datasetVersion` | string | 否 |  |
| `questionSource` | string | 否 |  |
| `expectedChunkIds` | array | 否 |  |

### RagTranscriptStageDTO

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `stage` | string | 否 |  |
| `candidates` | array | 否 |  |
| `goldHit` | boolean | 否 |  |
| `goldRanks` | array | 否 |  |

### RecommendedFeedResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `nextCursor` | string | 否 | 下一页游标，列表结束时为空 |

### RegisterRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `identifierType` | string | 是 |  |
| `identifier` | string | 是 |  |
| `code` | string | 是 |  |
| `password` | string | 否 |  |
| `agreeTerms` | boolean | 否 |  |

### RetrievedChunk

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `rank` | integer | 否 |  |
| `postId` | string | 否 |  |
| `chunkId` | string | 否 |  |
| `title` | string | 否 |  |
| `position` | integer | 否 |  |
| `vectorScore` | number | 否 |  |
| `sectionTitle` | string | 否 |  |
| `sectionType` | string | 否 |  |
| `questionIntent` | string | 否 |  |
| `relationIntent` | string | 否 |  |
| `rerankScore` | number | 否 |  |
| `sectionBoost` | number | 否 |  |
| `graphBoost` | number | 否 |  |
| `finalScore` | number | 否 |  |
| `textPreview` | string | 否 |  |

### SearchResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `nextAfter` | string | 否 |  |
| `hasMore` | boolean | 否 |  |

### SendCodeRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `scene` | string | 是 |  |
| `identifierType` | string | 是 |  |
| `identifier` | string | 是 |  |
| `deliveryEmail` | string | 否 |  |

### SendCodeResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `identifier` | string | 否 |  |
| `scene` | string | 否 |  |
| `expireSeconds` | integer | 否 |  |

### ServerSentEventString

（无字段）

### SiteCategoryResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `key` | string | 否 |  |
| `label` | string | 否 |  |
| `icon` | string | 否 |  |
| `count` | integer | 否 |  |

### SiteItemResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `name` | string | 否 |  |
| `domain` | string | 否 |  |
| `url` | string | 否 |  |
| `icon` | string | 否 |  |
| `category` | string | 否 |  |
| `categoryLabel` | string | 否 |  |
| `status` | string | 否 |  |
| `statusText` | string | 否 |  |
| `description` | string | 否 |  |

### SiteListResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `categories` | array | 否 |  |
| `items` | array | 否 |  |
| `total` | integer | 否 |  |

### StoragePresignRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `scene` | string | 是 |  |
| `postId` | string | 是 |  |
| `contentType` | string | 是 |  |
| `ext` | string | 否 |  |

### StoragePresignResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `objectKey` | string | 否 |  |
| `putUrl` | string | 否 |  |
| `publicUrl` | string | 否 |  |
| `headers` | object | 否 |  |
| `expiresIn` | integer | 否 |  |

### SuggestResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |

### TaskResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 否 |  |
| `instruction` | string | 否 |  |
| `status` | string | 否 |  |
| `createdAt` | string | 否 |  |
| `fileId` | string | 否 |  |

### TokenRefreshRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `refreshToken` | string | 是 |  |

### TokenResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `accessToken` | string | 否 |  |
| `accessTokenExpiresAt` | string | 否 |  |
| `refreshToken` | string | 否 |  |
| `refreshTokenExpiresAt` | string | 否 |  |

