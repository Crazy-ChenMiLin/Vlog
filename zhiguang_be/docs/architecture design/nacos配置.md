# AI 问答（RAG）配置排障指南

> AI 问答链路的配置分散在 **4 个地方**，出问题先按本文定位「改哪里、看哪里」。
> 结论先行：**改模型行为去 Nacos 的 `zhiguang-runtime.yaml`；改提示词去 Nacos 的「AI Prompt 管理」；API Key 不在 Nacos 控制台里，在部署机的 `~/.zhiguang/backend-secrets.yml`；没在 Nacos 配过的参数走代码默认值。**

## 一、配置的四个来源（先分清位置）

| # | 位置 | 能改什么 | 怎么访问 | 生效方式 |
| --- | --- | --- | --- | --- |
| ① | **Nacos 配置中心** `zhiguang-runtime.yaml`（namespace `zhiguang-dev`/`zhiguang-prod`，group `ZHIGUANG_GROUP`） | 模型接入点、模型路由、检索开关、rerank、限流、基础设施（⚠️ **dev 命名空间的 API Key 也直接存在本文件里**，`spring.ai.openai.chat.api-key` / `embedding.api-key`，保密） | Nacos 控制台配置管理（查看只需只读账号；**修改需要发布权限账号**） | `@RefreshScope` 热更新，无需重启 |
| ② | **Nacos AI Prompt 管理**（⚠️ 不在 runtime.yaml 里！是另一套） | 8 个环节的 system prompt | Nacos 控制台 AI Prompt 管理（或 API `/nacos/v3/client/ai/prompt`） | 60s 本地缓存，准实时热更新 |
| ③ | **部署机本地** `~/.zhiguang/backend-secrets.yml` | API Key、JWT 密钥、数据库/Redis/ES 密码 | 登录部署机看文件（`ZHIGUANG_SECRETS_IMPORT` 导入） | 仅启动时加载，改了要重启 |
| ④ | **代码默认值**（`RagConfig`、`RagRateLimitProperties` 等） | Nacos 没配的参数的兜底值 | 看代码注释 | 随应用固定 |

⚠️ 排障最常见的坑：**在 Nacos 控制台的 runtime.yaml 里找不到提示词**——它在 ② AI Prompt 管理。API Key 在 dev 命名空间的 runtime.yaml 里能直接看到，prod 走 ③ 本地 secrets 文件。

## 二、AI 问答链路 → 配置对照

```
请求 → ①限流 rag.rate-limit → ②改写 prompt(rag-rewrite-system) + ①模型(rag.llm.rewrite-model)
     → HyDE(rag-hyde-system) → 检索①(rag.retrieval.bm25/graph) → 图谱理解(rag-graph-understanding-system)
     → ①rerank(rag.rerank.*) → 证据检查(rag-evidence-system) → 规划(rag-planner-system)
     → 直答/最终回答(rag-direct-answer-system / rag-final-answer-*-system) + ①模型(rag.llm.final-answer-model)
全程模型接入：① spring.ai.openai.chat.base-url + ③ spring.ai.openai.api-key
```

### ① Nacos runtime.yaml 中的 AI 相关配置项

| 配置 key | 管什么 | 出问题的典型表现 |
| --- | --- | --- |
| `spring.ai.openai.chat.base-url` / `completions-path` | LLM 服务地址 | 所有 AI 请求超时/404 |
| `spring.ai.openai.chat.options.model` | 兜底 chat 模型名 | 模型不存在报错 |
| `spring.ai.openai.chat.options.temperature` | 生成温度 | 回答过随机/过呆板 |
| `spring.ai.openai.embedding.base-url` / `options.model` / `options.dimensions` | 向量模型（dimensions 须与 ES 索引一致，本地 yml 里是 4096） | 向量检索报错/维度不匹配 |
| `rag.llm.{node}-model`（default/planner/graph/evidence/rewrite/hyde/direct-answer/final-answer） | 8 个环节的模型路由；未配的环节回落到 `default-model` | 某一环节用了不存在的模型 |
| `rag.rerank.enabled` / `base-url` / `model` / `path` | 重排服务开关与接入点 | 检索结果排序变差/报错 |
| `rag.retrieval.bm25-enabled` / `graph-enabled` / `candidate-multiplier` / `max-candidates` | 检索通道开关与候选数量（默认：bm25 开、图谱关、候选 20） | 检索为空/太少 |
| `rag.graph.understanding-enabled` | 图谱理解开关 | — |
| `rag.answer.max-tokens` | 回答长度上限（默认 1024） | 回答被截断 |
| `rag.rate-limit.global-qps` / `per-user-window-ms` / `per-user-max-req` | 三道限流闸门（默认 10 QPS / 60s 窗口 / 10 次） | 用户被限流（问答报错） |
| `rag.external.github-official-go.repository` / `base-url` | 外部知识源 | 外部检索失败 |

### ② Nacos AI Prompt 管理中的 8 个 promptKey

| promptKey | 用于 |
| --- | --- |
| `rag-planner-system` | Agent 规划节点 |
| `rag-evidence-system` | 证据检查节点 |
| `rag-final-answer-system` | 最终回答（无历史） |
| `rag-final-answer-with-history-system` | 最终回答（多轮对话） |
| `rag-rewrite-system` | 查询改写 |
| `rag-hyde-system` | HyDE 假设文档 |
| `rag-graph-understanding-system` | 图谱查询理解 |
| `rag-direct-answer-system` | 直接回答节点 |

代码侧读取：`RagPromptService`（`com.tongji.llm.config`），本地缓存 60s（`rag.prompt.cache-ttl-seconds`）。**Nacos 里拉不到 prompt 会直接抛异常**，不会静默降级——如果日志出现 `RAG prompt 'xxx' unavailable from Nacos`，就是 AI Prompt 管理里缺了这个 key，或 `rag.prompt.server-addr/username/password` 连不上。

### ③ 本地 secrets 文件（`~/.zhiguang/backend-secrets.yml`）

> 实测：dev 命名空间的 `spring.ai.openai.chat.api-key` / `embedding.api-key`、`spring.mail.password` 直接写在 runtime.yaml 里；secrets 文件是可选覆盖（prod 建议）。

| key | 管什么 |
| --- | --- |
| `spring.ai.openai.api-key` / `chat.api-key` / `embedding.api-key` | LLM 与向量模型的密钥（401/无权限先查这里：dev 看 runtime.yaml，prod 看 secrets 文件） |
| `rag.rerank.api-key` | 重排服务密钥 |
| `spring.datasource.*` / `spring.data.redis.password` / `spring.elasticsearch.*` / `spring.neo4j.authentication.*` | 基础设施密码 |
| `auth.jwt.private-key` / `public-key` | 签发/校验令牌 |

### ④ 代码默认值（Nacos 未配置时生效）

- `RagConfig`（`com.tongji.llm.config`）：`rag.answer.max-tokens=1024`、`rag.retrieval.bm25-enabled=true`、`graph-enabled=false`、`candidate-multiplier=2`、`max-candidates=20`、`rag.graph.understanding-enabled=true`、`rag.rerank.enabled=true`、`graph-relation-boost=0.35`
- `RagRateLimitProperties`（`com.tongji.limit`）：`global-qps=10`、`per-user-window-ms=60000`、`per-user-max-req=10`

## 三、症状速查表

| 症状 | 先查（顺序） |
| --- | --- |
| 所有问答请求报错/超时 | ① `spring.ai.openai.chat.base-url` 是否可达 → ③ api-key 是否有效（401）→ 服务日志 |
| 回答质量差/答非所问 | ② 对应环节的 prompt → ① `rag.llm.*-model` 该环节是不是换了弱模型 → ① `rag.retrieval` 候选数量 |
| 某个环节报「模型不存在」 | ① `rag.llm.{node}-model` 或 `default-model` 写错模型名 |
| 检索结果为空 | ① `rag.retrieval.bm25-enabled/graph-enabled` → ES/Neo4j 连通性（①/③ 基础设施段）→ `spring.ai.openai.embedding` 维度与 ES 索引一致 |
| 用户反馈「被限流」 | ① `rag.rate-limit.*` 三道闸门；日志关键字 `rate limited` / `per-user limit` |
| 日志出现 `RAG prompt 'xxx' unavailable` | ② AI Prompt 管理缺该 key → `rag.prompt.server-addr` 连通性 → 账号密码（默认取 `NACOS_USERNAME/PASSWORD`） |
| 排序突然变差 | ① `rag.rerank.enabled` 是否被关 → rerank 服务地址/③ `rag.rerank.api-key` |
| 改了 Nacos 没生效 | ① 带 `@RefreshScope` 的才热更新；③ secrets 改了必须重启；② prompt 有 60s 缓存等一会 |
| 外部检索（GitHub）失败 | ① `rag.external.github-official-go.*` → ③ `rag.external.github-official-go.token` |

## 四、为什么觉得乱 + 整改建议

**根因**：AI 配置横跨 4 处，且 ② 与 ① 在 Nacos 控制台里是两个不同页面，③ 压根不在 Nacos。

可选整改（按性价比排序，未实施）：

1. **把 prompt 的 8 个 key 名单写进 runtime.yaml 注释区**（零风险）：在 runtime.yaml 顶部加注释块「提示词不在本文件，去 AI Prompt 管理改这 8 个 key」，排障时第一眼就不会找错地方。
2. **runtime.yaml 内部分区注释**：把 `spring.ai.openai.* / rag.llm.* / rag.rerank.* / rag.rate-limit.* / 基础设施` 用注释块隔开，改哪段一目了然。
3. **拆 dataId**：`zhiguang-runtime.yaml` 拆成 `infra.yaml`（数据库/Redis/Kafka，改了要重启）+ `rag.yaml`（AI 相关，@RefreshScope 热更新），互不误伤。需要同步改 `application.yml` 的 import 和 `nacos-runtime.py`，工作量中等。
4. **加一个 `/actuator` 配置回显端点**（脱敏）：运行时一键确认「当前生效的 rag.* 值到底是什么」，排查「改了没生效」类问题。需要新代码，注意脱敏 api-key。

## 五、Nacos 配置全量清单（按板块归纳）

> 依据 `scripts/deploy/nacos-runtime.py` 的 `RUNTIME_KEYS` / `SECRET_KEYS` 与 `RagPromptService` 的 promptKey 常量整理。**A/B 两个板块是 AI 问答出问题时优先看的。**

### A. AI 问答（RAG）板块 —— 出问答问题先看这里

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| 模型接入 | ① runtime | `spring.ai.openai.chat.base-url` / `completions-path` / `options.model` / `options.temperature`；`spring.ai.openai.embedding.base-url` / `options.model` / `options.dimensions` |
| 密钥 | ③ secrets | `spring.ai.openai.api-key` / `chat.api-key` / `embedding.api-key` |
| 模型路由 | ① runtime | `rag.llm.{default,planner,graph,evidence,rewrite,hyde,direct-answer,final-answer}-model`（8 个） |
| 检索/重排/图谱开关 | ① runtime（脚本未纳管，手动维护） | `rag.retrieval.bm25-enabled` / `graph-enabled` / `candidate-multiplier` / `max-candidates`；`rag.graph.understanding-enabled`；`rag.answer.max-tokens` |
| Rerank | ① runtime + ③ secrets | `rag.rerank.{enabled,base-url,model,path}` + `rag.rerank.api-key` |
| 外部知识源 | ① runtime + ③ secrets | `rag.external.github-official-go.{repository,base-url}` + `.token` |
| 限流 | ① runtime（脚本未纳管，手动维护） | `rag.rate-limit.{global-qps,per-user-window-ms,per-user-max-req}` |
| 提示词 | ② AI Prompt 管理 | 8 个 promptKey：`rag-planner-system`、`rag-evidence-system`、`rag-final-answer-system`、`rag-final-answer-with-history-system`、`rag-rewrite-system`、`rag-hyde-system`、`rag-graph-understanding-system`、`rag-direct-answer-system` |

### B. 基础设施板块 —— 改了要重启，别和 A 混着动

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| 应用端口 | ① runtime | `server.port` |
| 数据库 | ① runtime + ③ secrets | `spring.datasource.url` + `username` / `password` |
| Redis | ① runtime + ③ secrets | `spring.data.redis.host` / `port` + `password` |
| Kafka | ① runtime | `spring.kafka.bootstrap-servers` |
| Elasticsearch | ① runtime + ③ secrets | `spring.elasticsearch.uris` + `username` / `password` |
| Neo4j | ① runtime + ③ secrets | `spring.neo4j.uri` + `authentication.username` / `authentication.password` |
| 邮件 | ① runtime + ③ secrets | `spring.mail.host` / `port` / `properties.*` + `username` / `password` |
| 向量索引 | ① runtime | `spring.ai.vectorstore.elasticsearch.index-name` |

### C. 认证登录板块

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| JWT | ③ secrets | `auth.jwt.private-key` / `public-key` |
| 邮件验证码开关 | ① runtime | `auth.mail.enabled` / `auth.mail.from` |
| GitHub OAuth | ① runtime + ③ secrets | `github.redirect-uri` + `client-id` / `client-secret` |
| 校园 OAuth | ① runtime + ③ secrets | `campus.{redirect-uri,authorization-endpoint,token-endpoint,jwks-uri,scopes}` + `client-id` / `client-secret` |
| 内部令牌 | ③ secrets（原样 key） | `BENCHMARK_TOKEN`、`AGENT_INTERNAL_TOKEN` |

### D. 存储（OSS/MinIO）板块

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| 接入点 | ① runtime | `oss.endpoint` / `bucket` / `video-bucket` / `public-domain` / `presign-endpoint` |
| 密钥 | ③ secrets | `oss.access-key-id` / `access-key-secret` |

⚠️ 迁移兼容：环境变量 `MINIO_*` 与 `OSS_*` 是同一批配置的两套别名。

### E. 数据同步（Canal）板块

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| 同步通道 | ① runtime | `canal.{enabled,host,port,destination,filter,batch-size,interval-ms}` |
| 密钥 | ③ secrets | `canal.username` / `password` |

### F. Agent 板块

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| 接入 | ① runtime | `agent.agentos-base-url` / `agent.agentos-agent-id` / `timeout-seconds` / `pool-size` / `queue-capacity` / `comment-user-id` |
| 密钥 | ③ secrets | `agent.agentos-token` |

### G. 支付板块

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| VibePay | ① runtime（原样 key） | `VIBE_PAY_PRODUCT_ID`、`VIBE_PAY_CALLBACK_URL` |
| 支付宝 | ③ secrets（原样 key） | `ALIPAY_APP_ID`、`ALIPAY_PRIVATE_KEY`、`ALIPAY_PUBLIC_KEY` |

### H. 其他板块（缓存 / 计数 / 市场 / 可观测）

| 子块 | 位置 | 配置 |
| --- | --- | --- |
| H1 缓存热点 | ① runtime（实测存在） | `cache.hotkey.{segment-seconds,window-seconds,level-*,extend-*-seconds}` |
| H2 计数重建 | ① runtime（实测存在） | `counter.rebuild.{enabled,backoff.*,lock.*,rate.*}` |
| H3 市场交易 | ① runtime（实测存在） | `market.{enabled,approval-*,frontend-base-url,listing-status-enabled,max/min-price-fen}` |
| H4 可观测 | ① runtime | `logging.logstash.host` / `port`（dev 实测未配置，脚本键位表保留） |

### 已知的偏差与历史包袱（归纳时发现的）

1. **`NACOS_USERNAME/PASSWORD` 双重用途**：既用于后端连 Nacos，又被映射成 `rag.prompt.username/password` 给 prompt 客户端——改一个等于改两个，容易误伤。
2. **`VIBE_PAY_*` / `ALIPAY_*` 没有转成属性路径**，是 runtime.yaml 里的"原样 key"，和其他板块风格不一致。
3. **`rag.rate-limit.*`、`rag.retrieval.*` 等热更配置不在 `nacos-runtime.py` 键位表里**，属于手动往 runtime.yaml 里加的，迁移脚本不管它们，新环境部署容易漏。
4. **`oss` 有 MINIO_*/OSS_* 两套环境变量别名**，是 MinIO→通用 OSS 迁移的残留。

## 六、板块分区注释：已生成，待发布

runtime.yaml 已按本文八大板块生成注释分区版（106 个 key 经 flatten 校验与线上完全一致，**仅新增注释行，不改任何值**）。发布时被拒：`nacos/nacos` 账号只有只读权限（HTTP 403），需要**有写权限的 Nacos 账号**重新发布。

- 分区版文件（本地）：`%TEMP%\zhiguang-runtime-sectioned.yaml`
- 发布前原版备份：`%TEMP%\zhiguang-runtime-before-sections.yaml`
- 发布方式二选一：① 在执行机设置 `NACOS_USERNAME/NACOS_PASSWORD`（有写权限的账号）重跑分区脚本；② 在 Nacos 控制台手动粘贴分区版内容
- 发布成功标志：配置顶部出现「板块索引」注释块，各顶层 key 前有 `# ── X. XX板块 ──` 注释行


