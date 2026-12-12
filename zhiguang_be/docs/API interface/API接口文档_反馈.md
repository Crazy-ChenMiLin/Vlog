# 反馈模块 API 接口文档

站内反馈接口：登录用户提交产品反馈（bug / 功能建议 / 其他），服务端代为创建 GitHub issue。GitHub token 只在服务端持有，前端不感知 GitHub 的存在。

## 认证与权限

- 需要登录：请求头携带 `Authorization: Bearer <access_token>`；未认证返回 `401 Unauthorized`。
- 限流：每用户每小时 5 次（`feedback.per-hour` 可配），按「日期 + 小时」分桶计数；超出返回 `429 Too Many Requests`。
- 安全策略：`/api/v1/feedback/**` 属于受保护接口，无公开访问路径。

## 创建反馈

- 方法与路径：`POST /api/v1/feedback/issues`
- 鉴权：需要 Bearer 令牌
- 请求体（JSON）：

```json
{
  "title": "搜索结果排序异常",
  "body": "在首页搜索「测试」时，第二页结果与第一页大量重复，疑似分页参数未生效……",
  "kind": "bug",
  "pageUrl": "https://zhiguang.example.com/search?q=%E6%B5%8B%E8%AF%95",
  "expectation": "第二页应继续展示与第一页不同的结果",
  "steps": "1. 首页搜索「测试」 2. 滚动到第二页"
}
```

- 字段校验：

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| `title` | string | 是 | 4–120 字符 |
| `body` | string | 是 | 10–4000 字符 |
| `kind` | string | 否 | 枚举：`bug` \| `feature` \| `other`；缺省按 `other` 处理 |
| `pageUrl` | string | 否 | ≤500 字符，提交反馈时所在页面地址 |
| `expectation` | string | 否 | ≤1000 字符，期望行为 / 验收标准；空串按未提供处理 |
| `steps` | string | 否 | ≤1000 字符，复现步骤；空串按未提供处理 |

- 响应体（JSON，200）：

```json
{
  "number": 42,
  "url": "https://github.com/Crazy-ChenMiLin/Vlog/issues/42"
}
```

- 字段含义：
  - `number`：创建的 GitHub issue 编号。
  - `url`：issue 的页面地址。

- 服务端行为：
  - `kind` → GitHub label 映射：`bug` → `bug`，`feature` → `enhancement`，`other` / 缺省 → `feedback`。
  - issue 标题格式：`[<label>] <title>`。
  - issue 正文结构：`### 来自站内反馈` + 描述；`expectation` 非空时追加 `### 期望行为`；`steps` 非空时追加 `### 复现步骤`；
    最后是分隔线 + 用户 ID、反馈类型、页面地址、提交时间。
  - 追加结构化的「期望行为 / 复现步骤」是为了让 AI 自动修复时拿到明确验收标准（AI 只读标题与正文，不读评论）。
  - 通道未配置（`feedback.enabled=false` 或 token / repo 缺失）时拒绝创建。

- 可能错误（响应体统一为 `{"code": "<状态码>", "message": "<提示>"}`）：

| 状态码 | code | 场景 |
| --- | --- | --- |
| 400 | `400 BAD_REQUEST` | 字段校验失败（缺失、超长等），message 为首个字段错误提示 |
| 401 | `401 UNAUTHORIZED` | 未认证或令牌无效 |
| 429 | `429 TOO_MANY_REQUESTS` | 反馈提交过于频繁（每小时 5 次），message：反馈提交过于频繁，请稍后再试 |
| 502 | `502 BAD_GATEWAY` | GitHub 返回非 2xx 或创建 issue 失败 |
| 503 | `503 SERVICE_UNAVAILABLE` | 反馈通道尚未配置（enabled=false 或 token/repo 缺失），message：反馈通道尚未配置 |

- 示例：

```bash
curl -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"搜索结果排序异常","body":"第二页结果与第一页大量重复……","kind":"bug","pageUrl":"https://zhiguang.example.com/search","expectation":"第二页应展示不同结果","steps":"1. 搜索测试 2. 翻到第二页"}' \
  http://localhost:8080/api/v1/feedback/issues
```

## 服务端配置项（`feedback.*`，Nacos / 环境变量）

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `feedback.enabled` | `false` | 反馈通道开关 |
| `feedback.repo` | `Crazy-ChenMiLin/Vlog` | 目标 GitHub 仓库 |
| `feedback.token` | 无 | GitHub PAT，只在服务端，前端永远拿不到 |
| `feedback.labels` | `feedback` | 附加 label（逗号分隔，在 kind 映射 label 之外） |
| `feedback.per-hour` | `5` | 每用户每小时提交上限（限流桶 TTL 3 小时） |
