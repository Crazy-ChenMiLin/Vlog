# OpenAPI definition 接口文档

> 本文件由 `Docs · API` 流水线自动生成，请勿手工编辑。

- 版本：`v0`
- 服务地址：http://127.0.0.1:18080
- 生成时间：2026-12-12 17:32:11 UTC

共 **74** 个路径，**71** 个数据模型。

## admin-product-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/admin/products` | — |
| `DELETE` | `/api/v1/admin/products/{id}` | — |

### GET /api/v1/admin/products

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

### DELETE /api/v1/admin/products/{id}

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## agent-internal-post-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/internal/agent/posts/{id}` | — |

### GET /api/internal/agent/posts/{id}

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## auth-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/auth/login` | — |
| `POST` | `/api/v1/auth/logout` | — |
| `GET` | `/api/v1/auth/me` | — |
| `POST` | `/api/v1/auth/password/reset` | — |
| `POST` | `/api/v1/auth/register` | — |
| `POST` | `/api/v1/auth/send-code` | — |
| `POST` | `/api/v1/auth/token/refresh` | — |

### POST /api/v1/auth/login

**请求体**：`LoginRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/logout

**请求体**：`LogoutRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/me

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/password/reset

**请求体**：`PasswordResetRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/register

**请求体**：`RegisterRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/send-code

**请求体**：`SendCodeRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/auth/token/refresh

**请求体**：`TokenRefreshRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## benchmark-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/internal/rag-benchmark/single-case` | — |

### POST /api/internal/rag-benchmark/single-case

**请求体**：`BenchmarkSingleCaseRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## bot-post-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/botposts/channels` | — |
| `GET` | `/api/v1/botposts/feed` | — |

### GET /api/v1/botposts/channels

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/botposts/feed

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

## bot-post-ingest-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/internal/botpost/ingest` | — |

### POST /api/internal/botpost/ingest

**请求体**：`BotPostIngestRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## campus-o-auth-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/campus/callback` | — |
| `GET` | `/api/v1/auth/campus/login-url` | — |

### GET /api/v1/auth/campus/callback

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

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## comment-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/comments` | — |
| `POST` | `/api/v1/comments` | — |

### GET /api/v1/comments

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

**请求体**：`CreateCommentRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## counter-read-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/counter/{etype}/{eid}` | — |

### GET /api/v1/counter/{etype}/{eid}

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

## counter-write-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/action/fav` | — |
| `POST` | `/api/v1/action/like` | — |
| `POST` | `/api/v1/action/unfav` | — |
| `POST` | `/api/v1/action/unlike` | — |

### POST /api/v1/action/fav

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/action/like

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/action/unfav

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/action/unlike

**请求体**：`CounterWriteRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## feedback-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/feedback/issues` | — |

### POST /api/v1/feedback/issues

**请求体**：`FeedbackCreateRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## geo-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/geo/llms.txt` | — |
| `GET` | `/api/v1/geo/posts/{id}.md` | — |
| `GET` | `/api/v1/geo/render/post/{id}` | — |
| `GET` | `/api/v1/geo/sitemap.xml` | — |
| `GET` | `/llms.txt` | — |
| `GET` | `/sitemap.xml` | — |

### GET /api/v1/geo/llms.txt

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/geo/posts/{id}.md

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/geo/render/post/{id}

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/geo/sitemap.xml

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /llms.txt

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /sitemap.xml

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## git-hub-o-auth-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/github/callback` | — |
| `GET` | `/api/v1/auth/github/login-url` | — |

### GET /api/v1/auth/github/callback

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/github/login-url

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## know-post-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `PATCH` | `/api/v1/knowposts/{id}` | — |
| `DELETE` | `/api/v1/knowposts/{id}` | — |
| `POST` | `/api/v1/knowposts/{id}/content/confirm` | — |
| `POST` | `/api/v1/knowposts/{id}/publish` | — |
| `PATCH` | `/api/v1/knowposts/{id}/top` | — |
| `PATCH` | `/api/v1/knowposts/{id}/visibility` | — |
| `GET` | `/api/v1/knowposts/detail/{id}` | — |
| `POST` | `/api/v1/knowposts/drafts` | — |
| `GET` | `/api/v1/knowposts/feed` | — |
| `GET` | `/api/v1/knowposts/mine` | — |

### PATCH /api/v1/knowposts/{id}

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

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/{id}/content/confirm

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

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**请求体**：`KnowPostVisibilityPatchRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/detail/{id}

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/drafts

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/feed

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/mine

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## know-post-rag-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/knowposts/{id}/qa/debug` | — |
| `GET` | `/api/v1/knowposts/{id}/qa/stream` | — |
| `POST` | `/api/v1/knowposts/{id}/rag/reindex` | — |
| `POST` | `/api/v1/knowposts/qa/chat/stream` | — |
| `GET` | `/api/v1/knowposts/qa/debug` | — |
| `GET` | `/api/v1/knowposts/qa/stream` | — |

### GET /api/v1/knowposts/{id}/qa/debug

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

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/knowposts/qa/chat/stream

**请求体**：`RagChatStreamRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/knowposts/qa/debug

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

## market-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/knowposts/{postId}/apply-lines` | — |
| `GET` | `/api/v1/market/application-rules` | — |
| `POST` | `/api/v1/market/listings/{listingId}/order-lines` | — |
| `PATCH` | `/api/v1/market/listings/{listingId}/status` | — |
| `GET` | `/api/v1/market/my-applications` | — |
| `GET` | `/api/v1/market/my-applications/pending-count` | — |
| `GET` | `/api/v1/market/my-orders` | — |
| `GET` | `/api/v1/market/my-works` | — |
| `GET` | `/api/v1/market/notices` | — |
| `GET` | `/api/v1/market/order-lines/{orderNo}` | — |
| `POST` | `/api/v1/market/order-lines/{orderNo}/refresh` | — |
| `POST` | `/api/v1/webhooks/approval-gateway` | — |

### POST /api/v1/knowposts/{postId}/apply-lines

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

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/market/listings/{listingId}/order-lines

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `listingId` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### PATCH /api/v1/market/listings/{listingId}/status

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `listingId` | path | 是 |  |

**请求体**：`ListingStatusRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/my-applications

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

### GET /api/v1/market/my-applications/pending-count

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/my-orders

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

### GET /api/v1/market/my-works

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `page` | query | 否 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/notices

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `after` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/market/order-lines/{orderNo}

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orderNo` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/market/order-lines/{orderNo}/refresh

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `orderNo` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/webhooks/approval-gateway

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

## o-auth-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/oauth/{provider}/callback` | — |
| `GET` | `/api/v1/auth/oauth/{provider}/login-url` | — |
| `GET` | `/api/v1/auth/oauth/providers` | — |

### GET /api/v1/auth/oauth/{provider}/callback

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

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `provider` | path | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/auth/oauth/providers

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## profile-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `PATCH` | `/api/v1/profile` | — |
| `POST` | `/api/v1/profile/avatar` | — |

### PATCH /api/v1/profile

**请求体**：`ProfilePatchRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/profile/avatar

**请求体**：内联对象

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## relation-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/relation/counter` | — |
| `POST` | `/api/v1/relation/follow` | — |
| `GET` | `/api/v1/relation/followers` | — |
| `GET` | `/api/v1/relation/following` | — |
| `GET` | `/api/v1/relation/status` | — |
| `POST` | `/api/v1/relation/unfollow` | — |

### GET /api/v1/relation/counter

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `userId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/relation/follow

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `toUserId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/relation/followers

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

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `toUserId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### POST /api/v1/relation/unfollow

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `toUserId` | query | 是 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## search-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/search` | — |
| `GET` | `/api/v1/search/suggest` | — |

### GET /api/v1/search

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `q` | query | 是 |  |
| `size` | query | 否 |  |
| `tags` | query | 否 |  |
| `after` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/search/suggest

**参数**

| 名称 | 位置 | 必填 | 说明 |
| --- | --- | --- | --- |
| `prefix` | query | 是 |  |
| `size` | query | 否 |  |

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## storage-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/v1/storage/presign` | — |

### POST /api/v1/storage/presign

**请求体**：`StoragePresignRequest`

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## vibe-pay-controller

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/payment/consult` | — |
| `GET` | `/api/v1/payment/product` | — |

### GET /api/v1/payment/consult

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

### GET /api/v1/payment/product

**响应**

| 状态码 | 说明 | 类型 |
| --- | --- | --- |
| 200 | OK | — |

## 数据模型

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
| `authorType` | string | 否 |  |
| `content` | string | 否 |  |
| `nickname` | string | 否 |  |
| `avatar` | string | 否 |  |
| `createTime` | string | 否 |  |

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

### FeedbackCreateRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 是 |  |
| `body` | string | 是 |  |
| `kind` | string | 否 |  |
| `pageUrl` | string | 否 |  |

### FeedbackCreateResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `number` | integer | 否 |  |
| `url` | string | 否 |  |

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

### FeedPageResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `items` | array | 否 |  |
| `page` | integer | 否 |  |
| `size` | integer | 否 |  |
| `hasMore` | boolean | 否 |  |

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

### MarketApplyRequest

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `requestedPriceFen` | integer | 是 |  |
| `requestedTotalStock` | integer | 否 |  |
| `applyReason` | string | 是 |  |
| `attachmentUrl` | string | 是 |  |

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

### OAuthLoginUrlResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | integer | 否 |  |
| `message` | string | 否 |  |
| `loginUrl` | string | 否 |  |

### OAuthProvidersResponse

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `code` | integer | 否 |  |
| `message` | string | 否 |  |
| `providers` | array | 否 |  |

### OAuthProviderView

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `type` | string | 否 |  |
| `name` | string | 否 |  |
| `icon` | string | 否 |  |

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

