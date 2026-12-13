# .github 目录说明

> 本目录 = 知光项目的全部 GitHub 自动化：CI/CD 流水线、AI 开发链路、运维工具、数据同步与评测。
> 本文是整个目录的导览；AI 开发链路单独成节（§3），其余按板块（§2 / §4 / §5）。

## 目录结构

```
.github/
├── README.md               # 本文
├── dependabot.yml          # 依赖自动更新（maven / npm×2 / github-actions）
├── ISSUE_TEMPLATE/         # issue 模板（AI 全自动开发 / AI 开发任务）
├── workflows/              # 17 个流水线，**必须平铺**（GitHub 硬约束），分层靠命名前缀（见 §7）
│   ├── ci-pr-gate.yml          # PR 门禁
│   ├── cd-deploy.yml           # main 正式流水线（CI + E2E + AI Gate + CD）
│   ├── cd-frontend.yml         # 前端发布
│   ├── ai-*.yml                # AI 开发链路（6 个）
│   ├── ops-*.yml               # 运维工具（2 个）
│   ├── data-*.yml              # 数据采集与同步（2 个）
│   ├── eval-*.yml              # 评测与体检（3 个）
│   └── docs-api.yml            # API 文档生成
└── scripts/                # workflow 执行脚本，物理分层
    ├── ai/                 # AI 链路脚本（7 个）
    └── docs/               # 文档生成/提交脚本（4 个）
```

## 〇、分层规范

- **workflows 必须平铺在 `workflows/` 根目录**——GitHub Actions 不执行子目录里的 yml，这是硬约束；分层靠文件名前缀：`ci-` / `cd-` / `ai-` / `ops-` / `data-` / `eval-` / `docs-`。
- **scripts 按板块物理分层**（`ai/`、`docs/`），workflow 里按路径引用，改名时需同步两处：workflow 的 `run:` 命令、以及 `docs-api.yml` 用 GitHub Contents API 下载脚本的 URL。
- **workflow 之间的触发全部基于 workflow 的 `name:`**（如 `workflow_run` 过滤 `CI/CD · Zhiguang`），与文件名无关——重命名文件不影响触发关系，但改 `name:` 字段会。
- 新增流水线时：先选前缀，再在本文对应表格登记一行。

---

## 一、CI/CD 主链路

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `ci-pr-gate.yml`（CI/CD · PR Gate） | `pull_request` | PR 门禁：后端单元测试、前端类型检查+构建+单测、pipeline E2E。全绿是合并的前提之一 |
| `cd-deploy.yml`（CI/CD · Zhiguang） | `push` 到 main（忽略文档路径）、手动 | **正式流水线**：ci-backend → ci-frontend → pipeline-backend → pipeline-e2e → **ai-gate** → cd-backend。AI Gate 从 Nacos 读模型配置、diff 本次提交、调大模型审查，REJECT 直接阻止部署 |

**主流程只有 `cd-deploy.yml` 一条**——其余 16 条 workflow 都是独立触发的辅助工具（PR 门禁、AI 开发链路、文档生成、数据同步、评测），不在主流程上。

### 主流程执行图（Runner 分工）

绿色 = GitHub 托管 Runner（无状态 CI，不占内网服务器）；橙色 = 自托管 runner `chenmilin`（需要内网凭据/测试库/部署权限）。

```mermaid
flowchart LR
    push(["push main / 手动触发"]):::trigger

    subgraph HOSTED ["GitHub 托管 Runner"]
        direction LR
        cib["CI Backend · 单元测试<br/>mvn test + maven 缓存"]:::hosted
        cif["CI Frontend · 类型检查构建单测<br/>npm ci + npm 缓存"]:::hosted
    end

    subgraph SELF ["自托管 runner · chenmilin"]
        direction TB
        gate["Gate · AI 审批<br/>diff + 大模型，REJECT 阻止上线"]:::self
        pipe["Pipeline Backend · 交易全链路<br/>zhiguang_auth_test"]:::self
        e2e["Pipeline E2E · 双角色交易闭环"]:::self
        cdb["CD Backend · 容器发布<br/>部署到内网服务器"]:::self
        cdf["CD Frontend · 静态发布"]:::self
        cdv["CD Verify · 线上巡检"]:::self
    end

    push --> cib
    push --> cif
    cib --> gate
    cif --> gate
    cif --> pipe
    cib --> pipe
    gate --> cdb
    pipe --> e2e
    e2e --> cdb
    e2e --> cdf
    gate --> cdf
    cdb --> cdv
    cdf --> cdv
    cdv --> done(["部署完成 / 按需 Benchmark"]):::trigger

    classDef trigger fill:#e8eaf6,stroke:#3f51b5
    classDef hosted fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef self fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

依赖关系（`needs`）已经设计了并行：`ai-gate` 与 `pipeline-backend` 可同时跑、`cd-backend` 与 `cd-frontend` 可同时跑。当前实际串行的原因是**自托管 runner 只有一个**，四个内网 job 在排队——再加一个 runner 即可解锁。

部署目标：后端部署到内网服务器（100.83.242.114），前端另行发布。

---

## 二、部署与运维（ops-）

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `ops-config-apply.yml` | 手动 | 把反馈配置写入 Nacos 并重启后端（配置唯一来源 = Nacos） |
| `ops-diag-feedback.yml` | 手动 | 只读诊断：容器环境变量、启动日志、Nacos 配置键（排障用，不改任何东西） |

前端发布：`cd-frontend.yml`（手动触发）。

---

## 三、AI 自动化开发链路（ai-）

> 一句话：**给 issue 打 `ai-auto` 标签，AI 自己改代码 → 本地快检 → PR → 合并 → 部署；红了自动返工，修不好才转人工。**

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `ai-dev-agent.yml` | issues（标签） | issue → AI 修改 → 本地快检 → PR →（ai-auto 模式）合并 |
| `ai-auto-merge.yml` | 定时 5 分钟 | 扫描可自动合并的 AI PR（4 check 全绿 + AI Review ✅/💬 + 白名单内） |
| `ai-pr-review.yml` | pull_request | PR AI 审查（✅ / 💬 / ⚠️ / ❌） |
| `ai-pr-gate.yml` | pull_request | 阻断式 AI 门禁 |
| `ai-auto-fix.yml` | workflow_run | main 流水线失败 → 日志回流 → AI 修一轮（每 issue 最多 2 次） |
| `ai-ci-triage.yml` | workflow_run | 非 AI 提交的部署失败 → 汇总建 issue |

### 标签语义

| 标签 | 打在哪 | 用途 |
| --- | --- | --- |
| `ai-auto` | issue | 全权交给 AI：改代码 → 快检 → PR → 合并 → 部署；失败自动回流 |
| `ai-dev` | issue | 只生成 PR，人工合并 |
| `ai-auto-merge` | issue / PR | 仅授予「可自动合并」 |
| `ai-generated` | PR | AI 生成的 PR，自动打 |
| `ai-needs-human` | issue / PR | AI 失败或高风险，转人工 |
| `ai-stop` | issue / PR | 紧急刹车，全链路停手 |

### 自动合并判定

两条授权任满足其一：PR 正文 `Closes #N` 的 issue 带 `ai-auto`/`ai-auto-merge`（head 分支须为 `ai/issue-N-*`），或 PR 直接带 `ai-auto-merge`。合并回查授权，事后加/撤标签立即生效；`ai-stop` 一律拦下。

### 安全护栏

- AI 只能改 `zhiguang_fe/src/**`、`zhiguang_be/src/main/java/**`、`zhiguang_be/src/test/**`、`test/**`，仅 `.ts/.tsx/.js/.jsx/.java/.css/.scss`
- 禁止改 `.github/**`、pom/package.json/lock、application*.yml、secrets、Docker、SQL、workflow
- 单 PR ≤500 行；issue 正文、diff、CI 日志一律视为不可信数据，只进 prompt 不执行
- 只有 OWNER/MEMBER/COLLABORATOR 的 issue 才触发；runner 为 self-hosted + PAT

### 必需配置

- **`AUTO_DEV_TOKEN`**：fine-grained PAT（Contents/PR/Issues 读写、Actions 读、Workflows 按需），没有它只开 PR 不自动合并
- **`INTERNAL_SUDO_PASSWORD`**：可选，ai-auto 本地跑后端 Maven 快检用；缺失时跳过后端快检等 PR CI
- AI 模型配置复用 Nacos 的 `zhiguang-ai-review.json`；演练开关：仓库变量 `AUTO_MERGE_DRY_RUN=1`

---

## 四、数据采集与同步（data-）

> 采集 = Cloudflare Worker 写 D1；入库 = 定时从 D1 拉进内网 MySQL。脚本与 Worker 源码在仓库根 `news_collect/`（`cf-worker/` 子目录是 Worker，`d1_pull.py` 是拉取脚本）。

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `data-news-sync.yml` | 定时 + 手动 | 把 Cloudflare D1 里的采集结果拉进内网 MySQL（只做拉取+入库，不碰 t.me） |
| `data-tg-collect.yml` | 手动 | 用账号 session 读取已加入的群/频道，验证采集链路（不写库） |

⚠️ 两条链路的分工：**Worker 采集是正式路径**；`news_collect/tg_collect.py`（MTProto 账号 session）仅用于私有群等 Worker 覆盖不了的场景。仓库根 `AGENTS.md` 的 botpost 模块（`know_posts_bot`）是这些数据的落库表。

---

## 五、评测与体检（eval-）

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `eval-rag.yml` | 手动（带参数） | RAG 问答质量评测 |
| `eval-graph-rag.yml` | 手动（带参数） | 图谱增强 RAG 评测 |
| `eval-mobile-audit.yml` | 手动 | 在后端 runner 上用 Playwright 镜像做移动端体检（不经过手机） |

---

## 六、文档生成（docs-）

| Workflow / 脚本 | 作用 |
| --- | --- |
| `docs-api.yml` + `scripts/docs/gen_api_docs.py` / `commit_docs.py` | 每天 UTC 20:00 拉 `/v3/api-docs` 的 OpenAPI JSON → 渲染成 `docs/API interface/` 的 Markdown 并直接提交 main（脚本用 Contents API 下载，刻意不走 checkout） |
| `scripts/docs/gen-api-docs.mjs` / `commit-docs.mjs` | 同功能的 Node 实现（备用） |

---

## 七、scripts/ 索引

| 脚本 | 被谁使用 | 说明 |
| --- | --- | --- |
| `ai/ai-core.mjs` | ai 脚本共享 | 共享能力：GitHub API、AI 调用、改文件白名单、本地快检、交付（commit/push/PR/merge） |
| `ai/ai-dev-agent.mjs` | ai-dev-agent.yml | issue → AI 修改 → 快检 → PR →（ai-auto）合并 |
| `ai/ai-auto-fix.mjs` | ai-auto-fix.yml | 部署失败日志回流 → AI 修一轮 |
| `ai/auto-merge.mjs` | ai-auto-merge.yml | 扫描可自动合并的 AI PR |
| `ai/pr-review.mjs` | ai-pr-review.yml | PR AI 审查 |
| `ai/ai-gate.mjs` | cd-deploy.yml（ai-gate job） | 部署审批：Nacos 配置 → diff → 大模型 → REJECT 退出 1 阻断部署 |
| `ai/ci-triage.mjs` | ai-ci-triage.yml | 非 AI 提交的部署失败 → 汇总建 issue |
| `docs/gen_api_docs.py` / `docs/gen-api-docs.mjs` | docs-api.yml | OpenAPI → Markdown（py 为主，mjs 备用） |
| `docs/commit_docs.py` / `docs/commit-docs.mjs` | docs-api.yml | 文档批量提交（py 为主，mjs 备用） |

---

## 八、dependabot.yml

自动更新：后端 `maven`、前端 `npm`（根 + zhiguang_fe 两个目录）、`github-actions`。
