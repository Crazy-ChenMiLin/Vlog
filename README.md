# 知光 · 知识社区

<!-- AI:intro -->
知光是一个面向知识内容创作、交流与智能问答的社区项目。仓库采用前后端分离的单仓结构：后端负责认证、内容、关系链、评论、计数、搜索、对象存储、市集交易与 RAG 问答，前端提供知识流、内容详情、发布编辑、个人主页、搜索与 AI 对话等页面。

在常规社区能力之外，这个项目把大模型能力做进了内容链路本身：读者可以围绕单篇内容或全库范围提问，回答以流式方式返回，检索侧叠加了查询改写、混合召回、重排与证据校验。另有一条独立的 Agent 链路——评论里 @知光 会异步调用外部 Agent 运行时，把回答作为机器评论写回。围绕检索与回答质量还有一套可复现的评测工具，用来观察改动带来的变化。

仓库同时是一套完整的工程实践样本：接口契约由注解自动生成并纳入静态检查与流水线门禁，部署、文档生成、数据同步、评测与 AI 辅助开发各自独立成流水线。
<!-- /AI:intro -->

## 仓库结构

<!-- AUTO:structure -->
```text
.
├── .githooks/   # 本地 git 钩子（pre-push 门禁）
├── .github/   # CI/CD、AI 开发链路、运维与数据同步流水线
│   ├── ISSUE_TEMPLATE/
│   ├── scripts/
│   └── workflows/
├── .idea/
├── .workbuddy/
│   └── memory/
├── dsh-zhiguang-ui/
│   └── locale/
├── news_collect/   # 资讯采集：Cloudflare Worker + D1 拉取脚本
│   └── cf-worker/
├── test/   # E2E / 契约 / 集成测试，按业务域分子目录
│   ├── ai/
│   ├── auth/
│   ├── benchmark/
│   ├── botpost/
│   ├── comment/
│   ├── contract/
│   ├── create/
│   ├── detail/
│   └── …（其余 6 个目录省略）
├── zhiguang_be/   # Spring Boot 后端
│   ├── docs/
│   ├── observability/
│   ├── scripts/
│   └── src/
├── zhiguang_cli/
│   ├── examples/
│   ├── lib/
│   └── test/
├── zhiguang_dsh_gateway/   # 原版 DSH Web 的账号授权与实例路由验收原型；不用于生产隔离
│   ├── deploy/
│   ├── dsh/
│   ├── scripts/
│   ├── src/
│   └── test/
├── zhiguang_dsh_worker/
│   └── test/
└── zhiguang_fe/   # React 前端
    ├── docs/
    ├── public/
    └── src/
```
<!-- /AUTO:structure -->

## 能力概览

<!-- AI:features -->
- **账号与登录**：验证码注册登录、JWT 访问令牌与刷新令牌、登录审计；登录渠道由配置驱动，密码、校园 OIDC 与多家 OAuth 渠道共用一套接口，新增一家只需加配置。
- **知识创作**：草稿创建、预签名直传、元数据编辑、发布与可见性控制，发布后写 Outbox 并触发索引、Feed 与 RAG 索引预热。
- **阅读与互动**：首页知识流、内容详情、评论、点赞收藏、关注与粉丝关系。
- **检索**：基于 Elasticsearch 的全文检索、标签过滤与输入联想。
- **AI 问答**：单篇与全库两种范围的 RAG 问答、流式输出、多轮记忆，检索侧含查询改写、混合召回、重排与证据校验。
- **评论触发 Agent**：评论里 @知光 会异步调 AgentOS 取回答，再以机器评论写回；Agent 侧可反向按 ID 只读知文。
- **市集与交易**：知文单篇付费的上架申请、审批网关回调、下单、支付回调与永久阅读权益，含站内消息。
- **会员**：支付宝 Vibe 会员的商品信息与购买权益查询。
- **内容输出**：面向搜索引擎与生成式引擎的 Sitemap、llms.txt、知文 Markdown 与爬虫直出 HTML。
- **资讯**：采集结果落库后以机器帖形式提供公开 Feed 与来源频道。
- **评测体系**：内置 RAG 基准接口与配套脚本，可对多场景问答质量做可复现的对比分析。
- **事件驱动**：Outbox + Canal + Kafka 承担计数聚合、关系变更与搜索索引同步。
<!-- /AI:features -->

## 技术栈

<!-- AUTO:stack -->
后端 Java 21，共 32 个 Maven 依赖；版本号直接读自 `zhiguang_be/pom.xml` 与 `zhiguang_fe/package.json`。

**后端**

| 组件 | 版本 |
| --- | --- |
| Spring Boot | `3.2.4` |
| Spring AI | `1.0.3` |
| Spring Cloud Alibaba / Nacos | `2023.0.1.0` |
| MyBatis | `3.0.3` |
| MySQL 驱动 | `9.5.0` |
| Redisson | `3.52.0` |
| Elasticsearch Java Client | `9.2.1` |
| Caffeine | `3.1.8` |
| Spring Kafka | `（由 BOM 管理）` |
| 支付宝 SDK | `4.40.1084.ALL` |
| Neo4j | `（由 BOM 管理）` |

**前端**

| 依赖 | 版本 |
| --- | --- |
| `@coze/api` | `^1.3.8` |
| `clsx` | `^2.0.0` |
| `react` | `^18.2.0` |
| `react-dom` | `^18.2.0` |
| `react-markdown` | `^10.1.0` |
| `react-router-dom` | `^6.21.0` |
| `remark-gfm` | `^4.0.1` |
| `@vitejs/plugin-react` | `^4.3.4` |
| `autoprefixer` | `^10.4.16` |
| `postcss` | `^8.4.32` |
| `typescript` | `^5.2.2` |
| `vite` | `^5.0.0` |
| `vitest` | `^1.6.0` |
| `jsdom` | `^25.0.1` |
| `@testing-library/react` | `^16.1.0` |
| `@testing-library/jest-dom` | `^6.6.3` |
| `@testing-library/user-event` | `^14.5.2` |
<!-- /AUTO:stack -->

## 后端模块

<!-- AUTO:backend-modules -->
共 26 个业务包、27 个 Controller、423 个 Java 文件。

| 包 | Java 文件 | 职责 | 对外路径前缀 |
| --- | --- | --- | --- |
| `admin` | 8 | 管理员后台接口：知文商品分页检索与软删除 | `/api/v1/admin/know-posts` |
| `agent` | 12 | 「@知光」评论触发的 Agent Run：调 AgentOS 取回答后以 AGENT 评论写回，另提供内部只读帖子接口 | `/api/internal/agent` |
| `agentworkspace` | 34 | 个人 Agent 会话与消息的账号隔离、受限 DSH 调用和管理员只读审计 | `/api/v1/agent-workspace` |
| `auth` | 62 | 注册登录、JWT 签发与刷新、验证码、OAuth/OIDC 多渠道登录、登录审计 | `/api/v1/auth`<br>`/api/v1/auth/campus`<br>`/api/v1/auth/github`<br>`/api/v1/auth/oauth` |
| `benchmark` | 8 | RAG 评测内部接口，供评测脚本与 CI 调用固定 Gold 题 | `/api/internal/rag-benchmark` |
| `botpost` | 17 | 资讯机器帖：采集结果落库与公开 Feed 读取 | `/api/v1/know-posts-bot`<br>`/api/internal/know-posts-bot` |
| `cache` | 3 | 本地 Caffeine + Redis 二级缓存与热点 Key 探测 | — |
| `comment` | 7 | 帖子评论的创建与分页查询（Agent 回复也落在这张评论表，authorType 区分） | `/api/v1/comments` |
| `common` | 9 | 跨模块公共能力：统一响应体、异常处理、ID 服务、Outbox 解析 | — |
| `config` | 7 | 全局基础设施配置：ES 客户端、Redisson、线程池、OpenAPI 等 | — |
| `counter` | 22 | 点赞/收藏位图与 SDS 定长计数：Lua 原子 toggle + Kafka 增量聚合 | `/api/v1/counter`<br>`/api/v1/action` |
| `feedback` | 9 | 站内反馈提交，按用户限流后转成 GitHub issue | `/api/v1/feedback` |
| `geo` | 2 | 面向搜索引擎与生成式引擎的公开内容端点：Sitemap、llms.txt、知文 Markdown 与爬虫直出 HTML | `/api/v1`<br>`/llms.txt`<br>`/sitemap.xml` |
| `knowpost` | 23 | 知文核心域：草稿、预签名直传确认、元数据、发布状态机、详情与列表、首页 Feed | `/api/v1/knowposts` |
| `limit` | 2 | AI 问答三道限流：Redisson 全局令牌桶 + 分布式信号量 + 每用户滑动窗口 | — |
| `llm` | 69 | 大模型与 RAG 全部能力：Agent 式编排、混合召回与 RRF 融合、HyDE、查询改写、多轮记忆、图谱增强、证据校验 | — |
| `market` | 8 | 知文单篇付费市集：上架申请 → 审批网关回调 → 上架 → 下单 → 支付回调 → 永久阅读权益，含站内消息 | `/api/v1` |
| `mcp` | 3 | MCP（模型上下文协议）服务：公开只读工具，供外部 AI 客户端检索知文、读取详情/Markdown、Feed 与资讯 | `/api/v1/mcp` |
| `payment` | 2 | 支付宝 Vibe 会员：商品信息与当前用户购买权益查询 | `/api/v1/payment` |
| `profile` | 5 | 用户资料与头像 | `/api/v1/profile` |
| `recommendation` | 10 | 首页知文推荐：按关注关系、收藏标签、热度和发布时间排序，按批次分页 | `/api/v1/knowposts/feed` |
| `relation` | 10 | 关注/取关、粉丝与关注列表，Outbox + Canal + Kafka 异步同步 | `/api/v1/relation` |
| `search` | 8 | Elasticsearch 索引、全文检索与输入联想，索引由 canal-outbox 事件驱动 | `/api/v1/search` |
| `sites` | 7 | 站长生态站点目录：分类、数量与关键词搜索（公开只读） | `/api/v1/sites` |
| `storage` | 5 | 对象存储预签名直传：按 scene 决定对象路径与 Content-Type，URL 10 分钟有效 | `/api/v1/storage` |
| `user` | 8 | 用户与第三方身份持久化：账号查询创建、角色、user_identity 绑定 | — |
<!-- /AUTO:backend-modules -->

## 对外接口

<!-- AUTO:api-groups -->
契约由 `@Tag` / `@Operation` 注解自动生成，实时页面 `/swagger-ui/index.html`；下表只是索引。

| 中文分组 | 路径前缀 | Controller | 一句话职责 |
| --- | --- | --- | --- |
| `内部 · Agent 帖子读取` | `/api/internal/agent` | AgentInternalPostController | Agent 运行时按 ID 读取知文详情与正文的内部只读接口 |
| `内部 · 资讯入库` | `/api/internal/know-posts-bot` | BotPostIngestController | 采集器写入抓取资讯的内部接口，由内部令牌鉴权 |
| `评测 · RAG 基准` | `/api/internal/rag-benchmark` | BenchmarkController | 供评测脚本与 CI 调用的固定 Gold 题单次 RAG 基准接口 |
| `市集 · 商品与订单` | `/api/v1` | MarketController | 知文商品的上架申请、订单与审批回调接口 |
| `计数 · 互动写入` | `/api/v1/action` | CounterWriteController | 登录用户对实体的点赞、取消点赞、收藏、取消收藏写入接口 |
| `后台 · 商品管理` | `/api/v1/admin/know-posts` | AdminProductController | 管理员对知文商品的分页检索与删除接口 |
| `智能工作台 · 会话` | `/api/v1/agent-workspace` | WorkspaceConversationController | 管理个人智能工作台会话与管理员只读审计查询 |
| `智能工作台 · 项目` | `/api/v1/agent-workspace` | WorkspaceProjectController | 管理个人工作台项目和文本产物，支持管理员只读审计查询 |
| `认证 · 登录与令牌` | `/api/v1/auth` | AuthController | 验证码、注册、登录、令牌刷新/登出与当前用户信息查询 |
| `认证 · 校园账号登录` | `/api/v1/auth/campus` | CampusOAuthController | CQUT-Auth OIDC 校园账号授权登录（兼容旧接口） |
| `认证 · GitHub 登录` | `/api/v1/auth/github` | GitHubOAuthController | GitHub OAuth 授权登录（兼容旧接口，新渠道请用通用 OAuth 接口） |
| `认证 · 第三方登录` | `/api/v1/auth/oauth` | OAuthController | 按配置动态暴露第三方渠道列表、授权页地址与回调换令牌 |
| `评论 · 帖子评论` | `/api/v1/comments` | CommentController | 帖子评论的创建与按帖子分页查询 |
| `计数 · 指标读取` | `/api/v1/counter` | CounterReadController | 按实体类型与实体 ID 读取汇总计数（SDS） |
| `反馈 · 站内反馈` | `/api/v1/feedback` | FeedbackController | 站内反馈提交，服务层按用户限流后创建 GitHub issue |
| `资讯 · 抓取 Feed` | `/api/v1/know-posts-bot` | BotPostController | 机器人抓取资讯的公开 Feed 与来源频道列表 |
| `知文 · 创作与发布` | `/api/v1/knowposts` | KnowPostController | 知文草稿、内容确认、元数据、发布与详情查询接口 |
| `知文 · RAG 问答` | `/api/v1/knowposts` | KnowPostRagController | 知文检索增强问答、检索调试与向量索引重建接口 |
| `推荐 · 知文发现` | `/api/v1/knowposts/feed` | RecommendationController | 首页个性化知文推荐与分页 |
| `MCP · 模型上下文协议` | `/api/v1/mcp` | McpController | 面向外部 AI 客户端的 MCP 服务：知文搜索、详情、Markdown、Feed 与资讯读取 |
| `支付 · 权益查询` | `/api/v1/payment` | VibePayController | 支付宝 Vibe 商品信息与当前用户购买权益的查询接口 |
| `用户资料 · 个人主页` | `/api/v1/profile` | ProfileController | 当前登录用户资料的部分更新与头像上传 |
| `用户关系 · 关注与粉丝` | `/api/v1/relation` | RelationController | 关注/取消关注、关系三态、关注与粉丝列表及用户维度计数 |
| `搜索 · 全文检索` | `/api/v1/search` | SearchController | 知文关键词检索与输入联想建议 |
| `站点 · 矩阵导航` | `/api/v1/sites` | SiteController | 站长生态站点目录：分类、数量与关键词搜索 |
| `存储 · 预签名直传` | `/api/v1/storage` | StorageController | 为知文正文、图片、视频与附件生成对象存储直传预签名 URL |
| `GEO · 内容输出` | `/api/v1` | GeoController | 面向搜索引擎与生成式 AI 引擎的公开内容端点，输出 Sitemap、llms.txt 与知文 Markdown/HTML |
<!-- /AUTO:api-groups -->

接口契约由注解自动生成，实时页面为后端 `/swagger-ui/index.html`，原始契约与机器可读总览由 `Docs · API` 流水线每日同步到 `zhiguang_be/docs/API interface/`。手写文档只记录契约表达不了的内容（错误码矩阵、限流、状态机、配置项、坑），分层约定见 [AGENTS.md](AGENTS.md) 第三节。

## 前端页面

<!-- AUTO:frontend-routes -->
| 路由 | 页面组件 | 访问要求 |
| --- | --- | --- |
| `/` | `HomePage` | 公开 |
| `/search` | `SearchRedirect` | 公开 |
| `/create` | `CreatePage` | 需登录 |
| `/learn` | `LearningPage` | 公开 |
| `/sites` | `SitesPage` | 公开 |
| `/mcp` | `McpServicesPage` | 公开 |
| `/cli` | `CliToolsPage` | 公开 |
| `/developers` | `DeveloperDocsPage` | 公开 |
| `/developers/api` | `ApiDocsPage` | 公开 |
| `/profile` | `ProfilePage` | 需登录 |
| `/profile/edit` | `EditProfilePage` | 需登录 |
| `/post/:id` | `CourseDetailPage` | 公开 |
| `/feedback` | `FeedbackPage` | 需登录 |
| `/apply` | `ApplyPage` | 需登录 |
| `/applications` | `MyApplicationsPage` | 需登录 |
| `/orders` | `MyOrdersPage` | 需登录 |
| `/messages` | `MyMessagesPage` | 需登录 |
| `/my-agent` | `NativeDshEntryPage` | 需登录 |
| `/my-agent/conversations` | `MyAgentPage` | 需登录 |
| `/admin/products` | `AdminProductsPage` | 管理员 |
| `/admin/agent-workspace` | `AdminAgentProjectsPage` | 管理员 |
| `/admin/agent-workspace/conversations` | `AdminAgentWorkspacePage` | 管理员 |
| `/vip` | `VipPage` | 公开 |
| `/login` | `LoginPage` | 公开 |
| `/register` | `RegisterPage` | 公开 |
| `/callback` | `GitHubCallbackPage` | 公开 |
| `/callback/campus` | `CampusCallbackPage` | 公开 |
| `/oauth/callback/:provider` | `OAuthCallbackPage` | 公开 |
| `*` | 重定向 | 公开 |
<!-- /AUTO:frontend-routes -->

## 核心流程

<!-- AI:flows -->
### 发布一篇知识内容

1. 前端创建草稿，拿到内容 ID。
2. 后端签发对象存储预签名信息，前端把 Markdown 与图片直传对象存储，正文不经过应用服务器。
3. 前端回传上传确认，后端校验资源归属。
4. 用户补齐标题、标签、封面与可见性，提交发布。
5. 发布动作触发搜索索引、Feed 分发与 RAG 索引，异步链路消化后续处理。

### RAG 问答

1. 用户围绕单篇内容或全库提问，后端先确认目标内容的向量索引就绪。
2. 查询改写把多轮对话压成独立问题，再用原始向量召回与 HyDE 召回并行取候选。
3. 候选经 RRF 融合后交给重排模型，重排输入带上标题、章节与章节类型。
4. 重排结果按问题意图做轻量校正，截取 TopK 上下文交给大模型流式生成。
5. 答案经证据校验后输出，前端以 SSE 增量渲染。

### 关注关系的异步同步

1. 关注或取关在主事务里同时写关系表与 Outbox 表，保证两者一致。
2. Canal 订阅 binlog，把变更投递到 Kafka。
3. 异步消费者更新粉丝与关注列表、计数与缓存，主链路不被拖慢。

### 工程约束

接口契约以注解为唯一真相来源，`test/contract/` 的四项静态检查在部署流水线与 pre-push 阶段拦截契约漂移。部署、评测、数据同步与 AI 辅助开发各自独立成流水线，互不阻塞主流程。
<!-- /AI:flows -->

## 环境要求

- JDK 21、Maven 3.9+
- Node.js 18+
- MySQL 8、Redis、Kafka、Canal、Elasticsearch
- MinIO 或其他 S3 兼容对象存储
- Neo4j（可选，用于 RAG 关系图增强）
- 兼容 OpenAI 协议的聊天与 Embedding 模型服务

## 快速开始

后端主配置位于 `zhiguang_be/src/main/resources/application.yml`，本地运行前需要按自己的环境填写数据源、中间件、对象存储、JWT 密钥与模型服务等配置项。敏感配置均支持环境变量覆盖，生产配置在 Nacos 维护。

```powershell
# 后端
cd zhiguang_be
mvn spring-boot:run

# 前端
cd zhiguang_fe
npm install
npm run dev
```

后端默认监听 `8080`，前端开发服务器默认 `5173` 并把 `/api` 代理到后端。建表脚本与增量迁移脚本位于 `zhiguang_be/docs/sql/`，首次启动前执行。前端未配置 `VITE_API_BASE_URL` 时走 Vite 代理。

## 自动化

<!-- AUTO:workflows -->
共 24 条流水线，全部平铺在 `.github/workflows/`（GitHub 硬约束），分层靠文件名前缀 `ci- / cd- / ai- / ops- / data- / eval- / docs-`。

| 文件 | name | 触发 | Runner |
| --- | --- | --- | --- |
| `ai-auto-fix.yml` | AI · 自动修复（Auto Fix） | workflow_run | self-hosted |
| `ai-auto-merge.yml` | AI · 自动合并（Auto Merge） | schedule `*/5 * * * *` / workflow_dispatch | self-hosted |
| `ai-cd-reflect.yml` | AI · 部署复盘（CD Reflect） | workflow_run | self-hosted |
| `ai-ci-triage.yml` | AI · 失败分诊（CI Triage） | workflow_run | self-hosted |
| `ai-dev-agent.yml` | AI · 开发代理（Dev Agent） | issues | self-hosted |
| `ai-pr-gate.yml` | AI · PR 门禁（PR Gate） | pull_request | self-hosted |
| `ai-pr-review.yml` | AI · PR 审查（PR Review） | pull_request | self-hosted |
| `cd-deploy.yml` | CI/CD · 知光部署（Zhiguang Deploy） | push / workflow_dispatch | ubuntu-latest / self-hosted |
| `cd-frontend.yml` | CI/CD · 前端发布（Frontend Only） | workflow_dispatch | self-hosted |
| `ci-pr-gate.yml` | CI/CD · PR 门禁（PR Gate） | pull_request / workflow_dispatch | ubuntu-latest / self-hosted |
| `cli-ci.yml` | CLI · 命令行测试（Test） | pull_request / push / workflow_dispatch | ubuntu-latest |
| `contract-annotations.yml` | Contract / API · Swagger 注解与文档巡检 | schedule `30 20 * * *` / workflow_dispatch | ubuntu-latest |
| `contract-fuzz.yml` | Contract / API · 契约模糊测试（Schemathesis） | schedule `0 20 * * *` / workflow_dispatch | self-hosted / ubuntu-latest |
| `data-news-sync.yml` | Data · 资讯同步（Sync News · CF D1 → MySQL） | schedule `*/15 * * * *` / workflow_dispatch | self-hosted |
| `data-tg-collect.yml` | Data · Telegram 采集（TG Collect） | workflow_dispatch | ubuntu-latest |
| `docs-api.yml` | Docs · API（API 文档同步） | schedule `0 20 * * *` / workflow_dispatch | self-hosted |
| `docs-readme.yml` | Docs · README（README 自动维护） | schedule `30 21 * * 0` / workflow_dispatch | ubuntu-latest |
| `eval-graph-rag.yml` | Eval · Graph RAG 评测（Graph RAG Evaluation） | workflow_dispatch | self-hosted |
| `eval-mobile-audit.yml` | Eval · 移动端体检（Mobile Audit） | workflow_dispatch | self-hosted |
| `eval-rag.yml` | Eval · RAG 评测（RAG Evaluation） | workflow_dispatch | self-hosted |
| `ops-config-apply.yml` | Ops · 应用反馈配置（Apply Feedback） | workflow_dispatch | self-hosted |
| `ops-diag-feedback.yml` | Ops · 反馈诊断（Feedback Diag） | workflow_dispatch | self-hosted |
| `ops-magpie-keys.yml` | Ops · 网关密钥检查（Magpie Keys） | workflow_dispatch | self-hosted |
| `release-cli.yml` | CLI · 发布到 npm（Release） | push / workflow_dispatch / workflow_run | ubuntu-latest |
<!-- /AUTO:workflows -->

主流程只有 `cd-deploy.yml` 一条，其余流水线都是独立触发的辅助工具。自托管 runner 目前只有一个，四个内网 job 会排队；云端 runner 承担不依赖内网的单元测试、类型检查与文档生成。流水线目录约定与各脚本用途见 [.github/README.md](.github/README.md)。

## 脚本与测试

<!-- AUTO:scripts -->
| 目录 | 文件数 | 用途 |
| --- | --- | --- |
| `.github/scripts/(根级脚本)` | 1 | — |
| `.github/scripts/ai` | 16 | AI 开发链路脚本：issue→PR、自动修复、PR 审查、部署门禁；成功部署后的耗时复盘（CD Reflect） |
| `.github/scripts/docs` | 9 | 文档生成与提交脚本（OpenAPI 快照、README 事实同步） |
| `news_collect/(根级脚本)` | 6 | D1 拉取入库、TG 会话采集与探活脚本 |
| `news_collect/cf-worker` | 7 | Cloudflare Worker：抓取 TG 频道写入 D1 |
| `test/(根级脚本)` | 4 | Playwright 配置与跨域测试公共件 |
| `test/ai` | 18 | AI 链路的单元测试与夹具 |
| `test/auth` | 7 | 认证域后端测试 |
| `test/benchmark` | 5 | 评测域测试 |
| `test/botpost` | 1 | 资讯机器帖后端测试 |
| `test/comment` | 1 | 评论域后端测试 |
| `test/contract` | 16 | 契约测试：Spectral、路由与 Swagger 注解对齐、类型生成、破坏性变更 |
| `test/create` | 1 | 发布创建流程 E2E |
| `test/detail` | 8 | 内容详情页 E2E 与后端测试 |
| `test/feed` | 1 | 首页 Feed E2E |
| `test/market` | 7 | 市集与支付域测试 |
| `test/pipeline_test` | 3 | 交易全链路集成测试 |
| `test/platform` | 9 | 平台能力测试（缓存、限流、存储、地理） |
| `test/sale-application` | 1 | 商品上架申请 E2E |
| `test/search` | 1 | 搜索 E2E |
| `zhiguang_be/scripts/(根级脚本)` | 4 | 造数脚本：内容、关系、热度、点赞计数等 |
| `zhiguang_be/scripts/AUTO_Benchwork` | 39 | RAG Benchmark：五场景数据集、检索漏斗与答案裁判 |
| `zhiguang_be/scripts/ci` | 6 | CI 辅助脚本（测试结果汇总等） |
| `zhiguang_be/scripts/deploy` | 6 | 内网后端、公网前端与 Nacos 配置的部署脚本 |
| `zhiguang_be/scripts/graph` | 3 | 关系图数据构建与导入工具 |
| `zhiguang_be/scripts/intent-classifier` | 1 | — |
| `zhiguang_be/scripts/rag-eval` | 19 | RAG / Graph A/B 评测工具与题库 |
<!-- /AUTO:scripts -->

## 文档索引

<!-- AUTO:docs -->
| 文档 | 标题 |
| --- | --- |
| `zhiguang_be/docs/API interface/API文档页面说明.md` | API 文档页面说明（OpenAPI / Swagger UI） |
| `zhiguang_be/docs/API interface/公共约定.md` | 公共约定 |
| `zhiguang_be/docs/API interface/模块说明_mcp.md` | MCP 模块说明 |
| `zhiguang_be/docs/API interface/模块说明_反馈.md` | 反馈 模块说明 |
| `zhiguang_be/docs/API interface/模块说明_市场.md` | 市场（市集 · 商品与订单）模块说明 |
| `zhiguang_be/docs/API interface/模块说明_推荐.md` | 推荐模块说明 |
| `zhiguang_be/docs/API interface/模块说明_智能工作台.md` | 智能工作台模块说明 |
| `zhiguang_be/docs/API interface/模块说明_用户关系.md` | 用户关系 模块说明 |
| `zhiguang_be/docs/API interface/模块说明_知文.md` | 知文模块说明 |
| `zhiguang_be/docs/API interface/模块说明_站点.md` | 站点 模块说明 |
| `zhiguang_be/docs/API interface/模块说明_计数.md` | 计数 模块说明 |
| `zhiguang_be/docs/API interface/模块说明_认证.md` | 认证 模块说明 |
| `zhiguang_be/docs/API interface/模块说明_资讯.md` | 资讯模块说明 |
| `zhiguang_be/docs/API interface/自动生成_API接口总览.md` | 知光知识社区 API 接口文档 |
| `zhiguang_be/docs/architecture design/Agent接入AgentOS.md` | 知光 Agent 接入 AgentOS |
| `zhiguang_be/docs/architecture design/nacos配置.md` | AI 问答（RAG）配置排障指南 |
| `zhiguang_be/docs/architecture design/oauth-providers.md` | 第三方登录（配置化 OAuth / OIDC） |
| `zhiguang_be/docs/architecture design/RAG多轮记忆改造方案.md` | RAG 多轮记忆改造方案 |
| `zhiguang_be/docs/architecture design/vibe-pay设计方案.md` | Vibe Pay 买断接入 |
| `zhiguang_be/docs/architecture design/接口文档策略.md` | 接口文档策略：注解即契约（ADR） |
| `zhiguang_be/docs/architecture design/智能工作台会话写入一致性.md` | 智能工作台：会话写入一致性 |
| `zhiguang_be/docs/architecture design/用户关系设计方案.md` | 知光APP用户关系模块技术方案 |
| `zhiguang_be/docs/architecture design/知光知识社区_全库RAG问答改造计划.md` | 知光知识社区：全库 RAG 问答改造计划 |
| `zhiguang_be/docs/architecture design/计数系统设计方案.md` | 计数系统设计方案（位图 + 事件聚合 + SDS） |
| `zhiguang_be/docs/architecture design/首页推荐模块边界.md` | 首页推荐模块边界 |
| `zhiguang_be/docs/CICD/ci-cd-runbook.md` | CI/CD 排障手册 |
| `zhiguang_fe/docs/API interface/API文档页面.md` | 前端：API 接口文档与 CLI / MCP 开发者文档入口 |
| `zhiguang_fe/docs/API interface/模块说明_Agent 工作台.md` | Agent 工作台模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_反馈.md` | 反馈 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_市场.md` | 市场（市集 · 商品与订单）模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_推荐.md` | 推荐模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_搜索.md` | 搜索 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_用户关系.md` | 用户关系 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_知文.md` | 知文 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_站点.md` | 站点 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_计数.md` | 计数 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_认证.md` | 认证与验证码 模块说明（前端对接视角） |
| `zhiguang_fe/docs/API interface/模块说明_资讯.md` | 资讯 模块说明（前端对接视角） |
| `zhiguang_fe/docs/产品设计/README.md` | 产品设计规范（前端必读） |
| `zhiguang_fe/docs/产品设计/上传组件设计规范.md` | 上传组件设计规范 |
| `zhiguang_fe/docs/产品设计/列表与页面设计.md` | 列表与页面设计规范 |
| `zhiguang_fe/docs/产品设计/导航栏设计.md` | 导航栏与全局常显入口设计规范 |
| `zhiguang_fe/docs/产品设计/查询规范.md` | 查询规范 |
| `zhiguang_fe/docs/产品设计/表单设计skills.md` | 表单设计规范 |
<!-- /AUTO:docs -->

## 给 AI 协作者

本仓库把「给人看的介绍」和「给 AI 看的操作手册」分成了两份文件：

- 本文件（`README.md`）：面向人的仓库介绍，说明这是什么、能干什么、怎么跑起来。
- [AGENT_README.md](AGENT_README.md)：面向 AI 与自动化代理的操作地图，说明代码在哪、改哪里、怎么验证、什么不能碰。

开发规范（包结构、命名、接口文档分层、完成定义）见 [AGENTS.md](AGENTS.md)。

本 README 中标注为机器生成的区块由 `Docs · README` 流水线每周从代码刷新，请勿手工编辑这些区块内部的表格；标记之外的正文可以自由修改。
