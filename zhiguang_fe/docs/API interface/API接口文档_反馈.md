# 反馈模块接口文档（前端对接）

> 契约源头：`zhiguang_be/docs/API interface/API接口文档_反馈.md`，内容冲突以后端文档为准。
> 前端只需调用一个接口，GitHub 相关细节（token、仓库、label）全部由服务端处理，前端不感知。

## 调用方式

- 请求头：`Authorization: Bearer <access_token>`（登录态必需，未登录应引导登录而不是调接口）。
- `Content-Type: application/json`。

## 创建反馈

- 契约源头：zhiguang_be/docs/API interface/API接口文档_反馈.md#创建反馈
- 方法与路径：`POST /api/v1/feedback/issues`

### 请求体构造

```json
{
  "title": "输入框里的短标题",
  "body": "详细描述，问题现象 + 实际结果",
  "kind": "bug",
  "pageUrl": "window.location.href",
  "expectation": "期望行为（选填）",
  "steps": "复现步骤（选填）"
}
```

- `title` / `body` / `kind` / `pageUrl` / `expectation` / `steps` 含义见契约源头；`pageUrl` 由前端自动取当前页面地址，用户不可编辑。
- `expectation` / `steps` 是选填项：用户不填就传空串（后端按未提供处理），不要在前端拼进 `body` 里重复描述。

### 前端校验镜像（提交前本地校验，与后端规则一致，避免白白消耗限流次数）

| 字段 | 校验规则 | 不通过时提示 |
| --- | --- | --- |
| `title` | 必填，4–120 字符 | 标题请输入 4–120 个字符 |
| `body` | 必填，10–4000 字符 | 描述请输入 10–4000 个字符 |
| `kind` | 单选：bug / feature / other，允许不选（后端按 other 处理） | — |
| `pageUrl` | 自动填充，无需校验 | — |
| `expectation` | 选填，≤1000 字符（`maxLength` 限制） | — |
| `steps` | 选填，≤1000 字符（`maxLength` 限制） | — |

### 成功处理

- 响应 `{"number": 42, "url": "https://github.com/..."}`。
- UI 行为：关闭反馈弹窗，toast 提示「反馈已提交，感谢！」；可选择性展示 `url` 供用户跟踪进度。

### 错误处理

| 状态码 | 前端行为 |
| --- | --- |
| 400 | 读取 `message` 展示（服务端返回首个字段错误提示）；一般本地校验已拦截，出现即视为前端校验遗漏，需修复 |
| 401 | 跳登录/刷新 token，不展示原始 message |
| 429 | toast 提示「反馈提交过于频繁，请稍后再试」；建议同时禁用提交按钮至下一个整点 |
| 502 | toast 提示「反馈提交失败，请稍后重试」；可重试，但注意 429 上限 |
| 503 | toast 提示「反馈通道暂未开放」；建议隐藏反馈入口 |

### 联调注意

1. **限流是按用户按小时计数**（每小时 5 次，桶随整点切换）：联调时连续提交超过 5 次会 429，测试可通过 Nacos 调大 `feedback.per-hour`，不要前端绕过。
2. **429 计数发生在校验之后**：即使请求因 GitHub 故障失败（502），本次提交仍消耗次数，重试要有节流。
3. **`kind` 不传或传非法值都会成功**（按 other 处理），前端不必为了「纠正」kind 做二次请求。
4. 该接口无需轮询/重试队列：失败就让用户手动重发，不要自动重试造成限流。
