# .github 目录说明

> 本目录 = 知光项目的全部 GitHub 自动化：CI/CD 流水线、AI 开发链路、运维工具、数据同步与评测。
> 本文是整个目录的导览；AI 开发链路单独成节（§3），其余按板块（§2 / §4 / §5）。

## 目录结构

```
.github/
├── README.md               # 本文
├── dependabot.yml          # 依赖自动更新（maven / npm×2 / github-actions）
├── ISSUE_TEMPLATE/
│   ├── ai-auto.yml         # 「AI 全自动开发」模板（自带 ai-auto 标签）
│   └── ai-dev.yml          # 「AI 开发任务」模板（只出 PR，人工合并）
├── workflows/              # 17 个 GitHub Actions 流水线（§2–§5）
└── scripts/                # workflow 的执行脚本（Node .mjs / Python，§6）
```

---

## 一、CI/CD 主链路

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `ci.yml`（CI/CD · PR Gate） | `pull_request` | PR 门禁：后端单元测试、前端类型检查+构建+单测、pipeline E2E。全绿是合并的前提之一 |
| `deploy-zhiguang.yml`（CI/CD · Zhiguang） | `push` 到 main（忽略文档路径）、手动 | **正式流水线**：ci-backend → ci-frontend → pipeline-backend → pipeline-e2e → **ai-gate** → cd-backend。AI Gate 从 Nacos 读模型配置、diff 本次提交、调大模型审查，REJECT 直接阻止部署 |

部署目标：后端部署到内网服务器（100.83.242.114），前端另行发布。

---

## 二、部署与运维

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `config-apply.yml` | 手动 | 把反馈配置写入 Nacos 并重启后端（配置唯一来源 = Nacos） |
| `deploy-frontend.yml` | 手动 | 前端发布 |
| `diag-feedback.yml` | 手动 | 只读诊断：容器环境变量、启动日志、Nacos 配置键（排障用，不改任何东西） |

---

## 三、AI 自动化开发链路

> 一句话：**给 issue 打 `ai-auto` 标签，AI 自己改代码 → 本地快检 → PR → 合并 → 部署；红了自动返工，修不好才转人工。**

### 标签语义

| 标签 | 打在哪 | 用途 |
| --- | --- | --- |
| `ai-auto` | issue | 全权交给 AI：改代码 → 快检 → PR → 合并 → 部署；失败自动回流 |
| `ai-dev` | issue | 只生成 PR，人工合并 |
| `ai-auto-merge` | issue / PR | 仅授予「可自动合并」 |
| `ai-generated` | PR | AI 生成的 PR，自动打 |
| `ai-needs-human` | issue / PR | AI 失败或高风险，转人工 |
| `ai-stop` | issue / PR | 紧急刹车，全链路停手 |

### 自动合并判定（`auto-merge` 每 5 分钟扫一次）

两条授权任满足其一：PR 正文 `Closes #N` 的 issue 带 `ai-auto`/`ai-auto-merge`（head 分支须为 `ai/issue-N-*`），或 PR 直接带 `ai-auto-merge`。合并回查授权，事后加/撤标签立即生效。另要求：非 draft、改动全在白名单、4 个 check 全绿（CI 后端 / CI 前端 / AI Review / PR AI Gate）、AI Review 结论为 ✅通过 或 💬有建议。

### 失败回流（AI Auto Fix）

main 上流水线失败且失败提交是 AI 合并的（提交信息含 `ai-auto(#N)` 等）→ 抓失败日志 → AI 再修一轮（每 issue 最多 2 次，issue 里留痕计数）→ 超限打 `ai-needs-human`。

### 安全护栏

- AI 只能改 `zhiguang_fe/src/**`、`zhiguang_be/src/main/java/**`、`zhiguang_be/src/test/**`、`test/**`，仅 `.ts/.tsx/.js/.jsx/.java/.css/.scss`
- 禁止改 `.github/**`、pom/package.json/lock、application*.yml、secrets、Docker、SQL、workflow
- 单 PR ≤500 行；issue 正文、diff、CI 日志一律视为不可信数据，只进 prompt 不执行
- 只有 OWNER/MEMBER/COLLABORATOR 的 issue 才触发；runner 为 self-hosted + PAT

### 已知限制

文档（`docs/API interface/**`）、配置、SQL、workflow 类需求不在白名单内，会转人工；单次 AI 只拿 2 个文件全文、最多 3 处改写；撤掉再重加 `ai-auto` 不重置尝试次数。

### 必需配置

- **`AUTO_DEV_TOKEN`**：fine-grained PAT（Contents/PR/Issues 读写、Actions 读、Workflows 按需），没有它只开 PR 不自动合并
- **`INTERNAL_SUDO_PASSWORD`**：可选，ai-auto 本地跑后端 Maven 快检用；缺失时跳过后端快检等 PR CI
- AI 模型配置复用 Nacos 的 `zhiguang-ai-review.json`（base-url / api-key / model）
- 演练开关：仓库变量 `AUTO_MERGE_DRY_RUN=1`（只打印不合并）

---

## 四、数据采集与同步（TG 资讯）

> 采集 = Cloudflare Worker 写 D1；入库 = 定时从 D1 拉进内网 MySQL。脚本与 Worker 源码在仓库根 `news_collect/`（`cf-worker/` 子目录是 Worker，`d1_pull.py` 是拉取脚本）。

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `sync-news.yml` | 定时 + 手动 | 把 Cloudflare D1 里的采集结果拉进内网 MySQL（只做拉取+入库，不碰 t.me） |
| `tg-collect.yml` | 手动 | 用账号 session 读取已加入的群/频道，验证采集链路（不写库） |

⚠️ 两条链路的分工：**Worker 采集是正式路径**；`news_collect/tg_collect.py`（MTProto 账号 session）仅用于私有群等 Worker 覆盖不了的场景。仓库根 `AGENTS.md` 的 botpost 模块（`know_posts_bot`）是这些数据的落库表。

---

## 五、评测与体检

| Workflow | 触发 | 作用 |
| --- | --- | --- |
| `rag-eval.yml` | 手动（带参数） | RAG 问答质量评测 |
| `graph-rag-eval.yml` | 手动（带参数） | 图谱增强 RAG 评测 |
| `mobile-audit.yml` | 手动 | 在后端 runner 上用 Playwright 镜像做移动端体检（不经过手机） |

---

## 六、文档生成

| Workflow / 脚本 | 作用 |
| --- | --- |
| `docs-api.yml` + `scripts/gen-api-docs.mjs` / `gen_api_docs.py` | 定时拉 `/v3/api-docs` 的 OpenAPI JSON → 渲染成 `docs/API interface/` 的 Markdown（只做事实渲染） |
| `scripts/commit-docs.mjs` / `commit_docs.py` | 用 Git Data API 一次提交多个文档文件（只允许写 `docs/` 与 `zhiguang_be/docs/`），内容没变不提交 |

---

## 七、scripts/ 索引

| 脚本 | 被谁使用 | 说明 |
| --- | --- | --- |
| `ai-core.mjs` | 所有 AI 脚本 | 共享能力：GitHub API、AI 调用、改文件白名单、本地快检、交付（commit/push/PR/merge） |
| `ai-dev-agent.mjs` | ai-dev-agent.yml | issue → AI 修改 → 快检 → PR →（ai-auto）合并 |
| `ai-auto-fix.mjs` | ai-auto-fix.yml | 部署失败日志回流 → AI 修一轮 |
| `auto-merge.mjs` | auto-merge.yml | 扫描可自动合并的 AI PR |
| `pr-review.mjs` | pr-ai-review.yml | PR AI 审查 |
| `ai-gate.mjs` | deploy-zhiguang.yml（ai-gate job） | 部署审批：Nacos 配置 → diff → 大模型 → REJECT 退出 1 阻断部署 |
| `ci-triage.mjs` | ci-triage.yml | 非 AI 提交的部署失败 → 汇总建 issue |
| `gen-api-docs.mjs` / `gen_api_docs.py` | docs-api.yml | OpenAPI → Markdown（双实现，.mjs 为主） |
| `commit-docs.mjs` / `commit_docs.py` | docs-api.yml | 文档批量提交（双实现） |

---

## 八、dependabot.yml

自动更新：后端 `maven`、前端 `npm`（根 + zhiguang_fe 两个目录）、`github-actions`。
