# AGENT_README · 知光仓库操作地图

> 面向 AI 编码代理与自动化流水线。这里回答「代码在哪、改哪里、怎么验证、什么不能碰」。
> 给人看的项目介绍在 [README.md](README.md)；开发规范（包结构、命名、接口文档分层、完成定义）在 [AGENTS.md](AGENTS.md)。

## 一、这是什么项目

知光是一个知识社区，前后端合仓：

- 后端 `zhiguang_be`：Java 21 + Spring Boot 3，负责认证、内容、关系链、评论、计数、搜索、对象存储、RAG 问答。
- 前端 `zhiguang_fe`：React + Vite + TypeScript，提供知识流、内容详情、发布编辑、个人主页、搜索与 AI 对话页面。

后端业务代码根包 `com.tongji.<module>`，模块内部固定分层见 [AGENTS.md](AGENTS.md) 第一节。前端按 `pages` / `components` / `services` / `types` / `features` 组织。

## 二、后端模块索引

| 包 | 职责 |
| --- | --- |
| `admin` | 管理员后台接口：知文商品分页检索与软删除 |
| `agent` | 「@知光」评论触发的 Agent Run：调 AgentOS 取回答后以 AGENT 评论写回，另提供内部只读帖子接口 |
| `auth` | 登录注册、验证码、JWT 签发与刷新、OAuth/OIDC 多渠道登录、登录审计 |
| `benchmark` | RAG 评测内部接口（评估器、装配器、数据模型） |
| `botpost` | 资讯机器帖：采集结果落库与公开 Feed |
| `cache` | 本地 Caffeine + Redis 二级缓存与热点 Key 探测 |
| `comment` | 帖子评论的创建与分页查询；Agent 回复也落这张表，`authorType` 区分 USER/AGENT |
| `common` | 跨模块公共能力：统一响应体、异常处理、ID 服务、Outbox 解析 |
| `config` | 全局基础设施配置：ES 客户端、Redisson、线程池、OpenAPI 等 |
| `counter` | 点赞/收藏位图与 SDS 定长计数：Lua 原子 toggle + Kafka 增量聚合 |
| `feedback` | 站内反馈提交，按用户限流后转成 GitHub issue |
| `geo` | 面向搜索引擎与生成式引擎的公开内容端点：Sitemap、llms.txt、知文 Markdown 与爬虫直出 HTML |
| `knowpost` | 知文核心域：草稿、预签名直传确认、元数据、发布状态机、详情与列表、首页 Feed |
| `limit` | AI 问答三道限流：Redisson 全局令牌桶 + 分布式信号量 + 每用户滑动窗口 |
| `llm` | 大模型与 RAG 全部能力：Agent 式编排、混合召回与 RRF 融合、HyDE、查询改写、多轮记忆、图谱增强、证据校验 |
| `market` | 知文单篇付费市集：上架申请 → 审批网关回调 → 上架 → 下单 → 支付回调 → 永久阅读权益，含站内消息 |
| `mcp` | MCP（模型上下文协议）服务：公开只读工具（搜索、详情/Markdown、Feed、资讯、站点目录），入口 `POST /api/v1/mcp` |
| `payment` | 支付宝 Vibe 会员：商品信息与当前用户购买权益查询 |
| `profile` | 用户资料与头像 |
| `recommendation` | 首页知文推荐：关注与近期内容召回、收藏标签加权和推荐游标 |
| `relation` | 关注、取关、粉丝与关注列表，Outbox + Canal + Kafka 异步同步 |
| `search` | Elasticsearch 索引、全文检索与输入联想，索引由 canal-outbox 事件驱动 |
| `sites` | 站长生态站点目录：内置目录、分类数量与关键词搜索，公开只读 |
| `storage` | 对象存储预签名直传：按 scene 决定对象路径与 Content-Type，URL 10 分钟有效 |
| `user` | 用户与第三方身份持久化：账号查询创建、角色、user_identity 绑定 |

改后端代码前先确认目标包属于哪一层；新增模块照 [AGENTS.md](AGENTS.md) 第一节模板建包，不要自创分层。

> 已知不一致：前端 `zhiguang_fe/src/services/knowpostService.ts` 里有 `suggestDescription`，调用 `POST /api/v1/knowposts/description/suggest`，但后端**没有这个接口**，也没有任何摘要生成实现。别照着前端代码去找后端摘要服务。

## 三、关键类在哪

| 想改的东西 | 去哪找 |
| --- | --- |
| 发布状态机、草稿与直传确认 | `knowpost/service/impl/` |
| 首页知文推荐排序、候选批次与游标 | `recommendation/service/impl/` |
| RAG 检索链路（改写 / 召回 / 融合 / 重排） | `llm/searchService/`、`llm/enhanceService/` |
| RAG 编排与证据校验 | `llm/agent/RagMainAgent.java`、`llm/agent/node/`、`llm/agent/EvidenceCheckService.java` |
| 计数写入与 SDS 汇总 | `counter/`（`CounterWriteController` → `BitmapShard` → `CounterEventProducer` → `CounterAggregationConsumer`） |
| 关注关系与 Outbox 事件 | `relation/`（`CanalKafkaBridge` 是 Canal→Kafka 的桥） |
| 搜索索引与事件 | `search/`（`CanalOutboxConsumerSearch` 消费同一主题） |
| @知光 评论触发 Agent | `agent/service/AgentTriggerService.java`（触发）、`agent/client/AgentOsClient.java`（外部调用）、`agent/service/AgentRunFinishService.java`（写回评论） |
| 市集与支付 | `market/`（`MarketService`、`MarketRepository`、`ApprovalGatewayClient`、`NowpayMarketClient`）、`payment/` |
| MCP 工具入口 | `mcp/`（`McpController` 解析 JSON-RPC，`McpServiceImpl` 分发并调用搜索/知文/资讯/GEO 服务） |
| 登录渠道扩展 | `auth/` 与 `auth.oauth.providers` 配置（见 `zhiguang_be/docs/architecture design/oauth-providers.md`） |
| 前端接口调用 | `zhiguang_fe/src/services/`，类型在 `zhiguang_fe/src/types/` |
| 前端路由 | `zhiguang_fe/src/App.tsx` |

## 四、接口文档怎么改

分三层，严禁互相抄（完整规则见 [AGENTS.md](AGENTS.md) 第三节）：

1. **契约**：Controller 上的 `@Tag` / `@Operation` 注解，`/v3/api-docs` 自动生成。新增接口必须加注解，否则 Swagger UI 退化成自动分组。
2. **模块说明**：`zhiguang_be/docs/API interface/模块说明_<模块>.md` 与 `zhiguang_fe/docs/API interface/模块说明_<模块>.md`，只写错误码矩阵、限流、状态机、配置项、curl 示例与坑。**不要**在这里抄接口列表和字段表。
3. **决策记录**：`zhiguang_be/docs/architecture design/<主题>.md`，写为什么这么设计、放弃了什么。

`openapi.json`、`自动生成_API接口总览.md`、`zhiguang_fe/public/openapi.json` 由 `Docs · API` 流水线生成，**禁止手工编辑**。

`test/contract/check_swagger_annotations.py` 静态检查每个 Controller 的 `@Tag`、每个映射方法的 `@Operation` 是否写全，并校验源码里的 tag / summary / description 是否与 `openapi.json` 一致；该检查已接入 PR 门禁、pre-push、部署流水线和每日 `Contract / API · Swagger 注解与文档巡检`。

## 五、改完怎么验证

| 改动范围 | 验证方式 |
| --- | --- |
| 后端任意 | `cd zhiguang_be && mvn compile`；提交前 `mvn -Dtest.excludedGroups=pipeline,integration test` |
| 前端任意 | `cd zhiguang_fe && npm run lint && npm run build && npm run test:unit` |
| 接口增删改 | `bash test/contract/run.sh`（Spectral / 路由与 Swagger 注解 / 类型生成 / 破坏性变更，四项全绿） |
| 文档改动 | `node .github/scripts/docs/readme-agent.mjs --check`（只校验 README 与代码是否一致） |

注意后端源码目录下没有测试目录：Java 测试按板块放在 `test/` 下的 `backend` 子目录里（如 `test/auth/backend`），由 `zhiguang_be/pom.xml` 里的 `build-helper-maven-plugin` 注册成额外测试源根。新增测试目录需要同步改 pom 的 `<source>` 列表。

`pre-push` 钩子会跑前端类型检查+构建+单测、契约测试与后端全量测试；启用方式 `git config core.hooksPath .githooks`。临时跳过用 `git push --no-verify`（不推荐）。

## 六、什么不能碰

- **流水线产物**：`openapi.json`、`自动生成_API接口总览.md`、`zhiguang_fe/public/openapi.json`——改了会被下一次同步覆盖。
- **README 机器区块**：`README.md` 里 `<!-- AUTO:... -->` 与 `<!-- /AUTO:... -->` 之间的表格由流水线从代码生成，手改会被校验拦下。标记之外的人工正文可以自由修改。
- **AI 自动化链路的护栏**：AI 代理只能改 `zhiguang_fe/src/**`、`zhiguang_be/src/main/java/**`、`test/**` 下的源码；禁止改 `.github/**`、pom/package.json/lock、`application*.yml`、Docker、SQL、workflow。
- **密钥**：任何 token、密码、密钥都不进仓库；配置走环境变量或 Nacos。

## 七、核心链路速查

### 发布知识内容

1. 前端创建草稿，拿到内容 ID。
2. 后端签发对象存储预签名信息。
3. 前端把 Markdown、图片等资源直传对象存储。
4. 前端回传上传确认。
5. 用户补齐标题、标签、封面、可见性等元数据。
6. 后端发布，触发搜索索引、Feed、RAG 索引等后续流程。

### RAG 问答

```text
用户问题
-> PlanNode（QuestionType / RetrievalMode）
-> 命中 DirectAnswer 则直接回答；命中 GraphTrace 则先查 Neo4j
-> RetrieveNode：原始向量召回 + HyDE 召回（+ 可选 BM25）
-> RrfFusionService 融合候选集
-> RerankNode（外部 rerank HTTP，未配 key 时降级本地打分 + 图谱 boost）
-> EvidenceCheckNode 证据校验
-> 证据不足 → ExpandTopKNode 重试一轮；仍不足 → ExternalKnowledgeProvider 只回外部官方链接
-> 大模型流式生成
```

索引中的 chunk 除正文外还保存 `title`、`sectionTitle`、`sectionType`、`postId`、`chunkId`、`position`、`indexVersion`。重排阶段用标题、章节与章节类型增强输入。

在基础 RAG 之上还有：多轮记忆与单篇/全库两种问答范围、查询理解与实体匹配路由到关系图查询、Agent 式编排（`RagMainAgent` + 各 Node）负责规划与证据校验、可选 `ExternalKnowledgeProvider` 兜底、三道令牌桶限流。

Transcript 阶段枚举固定 5 个：`ORIGINAL` / `HYDE` / `KEYWORD` / `FUSED` / `RERANKED`，评测脚本按这五个阶段算命中率。

### 关注关系同步

1. 关注或取关先过 Redis Lua 令牌桶限流（`rl:follow:{fromUserId}`）。
2. 主事务里写关系表和 Outbox 表。
3. `CanalKafkaBridge` 订阅 binlog，只转发 payload 字段到 `canal-outbox` 主题。
4. `CanalOutboxConsumer` 解析后交给 `RelationEventProcessor` 更新粉丝表、缓存与计数。
5. 搜索索引复用同一主题，由 `CanalOutboxConsumerSearch` 单独消费。

注意计数链路**不走 Outbox**：点赞/收藏直接 Lua 原子 toggle 后发 Kafka，消费侧聚合进 SDS。

### @知光 评论触发 Agent

1. `CommentController.create` 先提交评论，再调 `AgentTriggerService.onCommentCreated`。
2. 内容含 `@知光` 才建 Run（唯一键保证一条评论最多一次），问题截断到 1000 字。
3. `AgentRunExecutor` 把任务丢进固定线程池（队列满直接置 `FAILED`），组装帖子上下文后调 `AgentOsClient`。
4. `AgentRunFinishService` 在同一事务里写一条 `authorType=AGENT` 的评论并置 `SUCCESS`；失败路径也写可见评论，不静默失败。
5. Agent 侧反向调 `GET /api/internal/agent/posts/{id}` 读知文，由 `X-Agent-Internal-Token` 保护。

状态机：`PENDING → RUNNING → SUCCESS / FAILED / TIMEOUT`。

### 市集状态机

| 对象 | 状态流转 |
| --- | --- |
| 上架申请 | `PENDING_NOTIFY` → `PENDING_APPROVAL` → `APPROVED` / `REJECTED` |
| 商品 | `UNLISTED` → `ON_SALE` ↔ `OFF_SALE` |
| 订单 | `PENDING_PAYMENT` → `PAID`，超时 → `CLOSED` |

审批网关回调 `POST /api/v1/webhooks/approval-gateway`，HMAC-SHA256 校验时间戳与签名，重复回调按幂等处理。支付走支付宝「即刻收」，订单状态靠 `refresh` 接口与定时任务对账推进，付成功后写 `post_entitlement` 永久阅读权益。

## 八、常用脚本与工具

| 目录 | 用途 |
| --- | --- |
| `zhiguang_be/scripts/deploy` | 内网后端、公网前端与 Nacos 配置的部署脚本 |
| `zhiguang_be/scripts/AUTO_Benchwork` | RAG Benchmark：五场景数据集、检索漏斗报告与答案裁判 |
| `zhiguang_be/scripts/rag-eval` | 传统 BM25 / Graph A/B 评测工具 |
| `zhiguang_be/scripts/graph` | 关系图数据工具 |
| `zhiguang_be/scripts/ci` | CI 辅助脚本（测试结果汇总） |
| `zhiguang_be/scripts/seed_*.py` | 造数脚本（内容、关系、热度、点赞计数等） |
| `test/` | 按业务域组织的 E2E / 契约 / 集成测试 |
| `news_collect/` | 资讯采集：Cloudflare Worker（`cf-worker/`）+ D1 拉取脚本 |

正式 Benchmark 在 `zhiguang_be/scripts/AUTO_Benchwork/`；传统 BM25/Graph A/B 在 `zhiguang_be/scripts/rag-eval/`，可通过手动 Workflow 触发。

## 九、流水线速查

流水线目录约定与完整清单见 [.github/README.md](.github/README.md)。要点：

- 主流程只有 `cd-deploy.yml` 一条：推送 `main` 后跑 CI → Pipeline → AI Gate → CD。
- 提交信息包含 `[run-bench]` 时追加五场景 200 题 Benchmark。
- 手动评测：`eval-rag.yml`（BM25 A/B）、`eval-graph-rag.yml`（Graph RAG A/B）。
- 文档：`docs-api.yml` 每日同步 OpenAPI 快照；`contract-annotations.yml` 每日巡检 Swagger 注解与文档是否同步；`docs-readme.yml` 每周刷新根 README。
- 部署脚本统一在 `zhiguang_be/scripts/deploy/`。普通流程为：本地改 → 提交 → 推送 → 看 Action 结果。

## 十、本地环境

- JDK 21、Maven 3.9+、Node.js 18+。
- MySQL 8、Redis、Kafka、Canal、Elasticsearch、MinIO（或 S3 兼容存储）。
- Neo4j 可选，用于 RAG 关系图增强。
- 兼容 OpenAI 协议的聊天与 Embedding 模型服务。

后端主配置 `zhiguang_be/src/main/resources/application.yml`；生产配置在 Nacos 维护，敏感项均可用环境变量覆盖。建表脚本 `zhiguang_be/docs/sql/schema.sql`，增量迁移脚本在同目录。

## 十一、常见问题

**前端请求后端失败**：确认后端在 `localhost:8080`；检查 `zhiguang_fe/vite.config.ts` 的代理；跨域地址需设 `VITE_API_BASE_URL`。

**RAG 问答没有结果**：确认 Elasticsearch 可访问；确认 Embedding 维度与索引维度一致；确认目标内容已完成索引；查看 `com.tongji` 相关日志。

**图片或 Markdown 资源无法访问**：检查 bucket 是否存在、`oss.public-domain` 是否可被浏览器访问、bucket 策略或预签名 URL 是否过期。

**README 机器区块报不一致**：说明代码变了而 README 没刷新。跑 `node .github/scripts/docs/readme-agent.mjs` 重新生成，或等每周的 `Docs · README` 流水线。
