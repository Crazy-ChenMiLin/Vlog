# 知光 Agent 接入 AgentOS

> 状态：代码已接入并编译通过；**端到端联调被上游模型 key 阻塞**（见「已知阻塞」）。

## 1. 架构

```
用户评论 "@知光 这篇讲了什么"
      │
      ▼
AgentTriggerService.onCommentCreated()        ← 检测 @知光，落 agent_run（幂等）
      │  保存 question（去掉 @知光 后的原文）
      ▼
AgentRunExecutor.submit()                     ← 有界线程池 pool-size / queue-capacity
      │  组装 prompt：帖子标题 + 作者 + 标签 + 正文 + 用户问题
      ▼
AgentOsClient.ask()                           ← 唯一的外部接缝
      │  POST /agents/{id}/runs  (multipart/form-data)
      ▼
AgentOS（独立部署，Agno / ReAct）              ← 自己的容器、自己的数据库、自己的升级节奏
      │  同步返回 content
      ▼
AgentRunFinishService.finishSuccess()         ← 事务内写 AGENT 评论 + 置 SUCCESS
```

知光对 AgentOS 的认知只有一个 URL + 一个 agent id。AgentOS 的部署、升级、
重启与知光无关；如果它改了接口，只需要改 `AgentOsClient` 一个文件。

## 2. 为什么换掉 Pithagoras

原实现把请求转给 Pithagoras —— 那是 `thecodacus/pithagoras`，一个 **pi coding agent
的 Web 门户**。让写代码的 agent 去当社区客服是语义错配：它没有知光的领域提示词，
也没有针对帖子问答调过的工具集。

顺带修掉一个真 bug：`AgentTriggerService` 把 `@知光` 剥掉得到 question，但
`AgentRun.builder()` 没有传它，于是 `AgentRunExecutor` 只能发一句固定的
「请阅读本帖内容」。**无论用户问什么都得到同一句话。**

## 3. 配置

| 配置项 | 环境变量 | 说明 |
| --- | --- | --- |
| `agent.agentos-base-url` | `AGENT_AGENTOS_BASE_URL` | AgentOS 公网地址，必须走域名 |
| `agent.agentos-agent-id` | `AGENT_AGENTOS_AGENT_ID` | 默认 `post-analytics` |
| `agent.agentos-token` | `AGENT_AGENTOS_TOKEN` | ServiceAccount token；dev 下留空 |
| `agent.timeout-seconds` | `AGENT_TIMEOUT_SECONDS` | 默认 120，**必须 < 140** |
| `agent.pool-size` | `AGENT_POOL_SIZE` | 默认 4 |
| `agent.queue-capacity` | `AGENT_QUEUE_CAPACITY` | 默认 100 |
| `agent.comment-user-id` | `AGENT_COMMENT_USER_ID` | 默认 999999999 |

### 三个容易踩的坑

1. **`multipart/form-data`，不是 JSON。** AgentOS 的 `/agents/{id}/runs` 只收
   multipart；发 `application/json` 直接 422。Java 21 没有内置 multipart
   publisher，`AgentOsClient` 里是手工拼的 body。
2. **必须走域名。** AgentOS 的 compose 把 8000 绑在 `127.0.0.1`，直连服务器 IP
   打不通，只能经 Cloudflare Tunnel 的域名。
3. **超时必须小于 140s。** 连接经过 Cloudflare，超过约 140s 空闲会被掐断，
   上游 run 会变成 CANCELLED。

## 4. 数据库

执行 `docs/sql/add_agent_run_agentos.sql`，新增三列（幂等，可重复执行）：

- `question` —— 用户真正问的问题
- `agentos_run_id` —— AgentOS 的 run 标识，便于回查
- `agentos_session_id` —— 同帖多轮用的会话键

## 5. 已知阻塞

AgentOS 侧模型 key 失效：

```
the API key ending in Kzkb is not an enabled magpie gateway key:
it is disabled, removed or mistyped
```

`api.chenmilin.xyz`（Magpie 中转站）返回 401，该 key 在网关侧已被禁用。
需要在 Magpie 后台取一个仍然启用的 key，填进 AgentOS 的 `.env`：

```
OPENAI_API_KEY=<有效的 magpie key>
OPENAI_BASE_URL=https://api.chenmilin.xyz/v1
AGENTOS_OPENAI_BASE_URL=https://api.chenmilin.xyz/v1
AGENTOS_OPENAI_MODEL=free/hy4flash-free
```

改完重启 `agentos-api` 容器即可。

## 6. 验证方式

网络与 multipart 格式已验证（请求被 AgentOS 正常接收并创建了 run）。
key 修好后，用下面这条确认端到端：

```bash
curl -sS -X POST "https://agent.chenmilin.xyz/agents/post-analytics/runs" \
  -F "message=【帖子标题】测试
【正文】
这是一篇测试文章。

【用户问题】这篇讲了什么？" \
  -F "session_id=post:1" -F "user_id=1" -F "stream=false"
```

期望 `status` 不是 `ERROR`，且 `content` 是有意义的中文回答。
