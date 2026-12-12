# AI 自动化开发链路

## 目标

```text
Issue(ai-auto) → AI 分析 + 改代码 + 本地快检
  → PR(ai-generated) → 直接 squash 合并（本地快检通过时）
  → CI/CD · Zhiguang 正式流水线（CI + E2E + AI Gate + CD）
  → 失败：AI Auto Fix 读失败日志再修一轮（最多 2 次尝试）
  → 仍失败：ai-needs-human，转人工
```

一句话：**用户只打一个 `ai-auto` 标签，AI 自己把需求做完、合并、部署；红了自动回头修，修不好才找人。**

## 标签

| 标签 | 打在哪 | 用途 |
| --- | --- | --- |
| `ai-auto` | issue | 全权交给 AI：改代码 → 本地快检 → PR → 合并 → 部署；失败自动回流 |
| `ai-dev` | issue | 只让 AI 生成 PR，人工合并（PR CI 负责验证） |
| `ai-auto-merge` | issue 或 PR | 仅授予“可自动合并”权限（兼容旧用法；PR 上打可直接授权） |
| `ai-generated` | PR | AI 生成的 PR，自动打 |
| `ai-needs-human` | issue / PR | AI 失败或高风险，转人工 |
| `ai-stop` | issue 或 PR | 紧急刹车，AI 全链路停手 |

## 触发方式

1. 用 **AI 全自动开发（ai-auto）** 模板建 issue（模板自带 `ai-auto`）——提交即开跑。
2. 或给任意 issue 加 `ai-auto` 标签。
3. 只想拿 PR、自己合并：用 **AI 开发任务（ai-dev）** 模板 / 加 `ai-dev`。
4. 紧急停止：给 issue 或 PR 加 `ai-stop`。

> 仓库里如果还没建 `ai-auto` 标签，GitHub 会忽略模板里的标签。此时标题以 `[AI Auto]` 开头的 issue
> 也能被识别（模板标题固定带这个前缀），agent 与 auto-merge 都把它当作 `ai-auto` 授权。
> 建议第一次用前先在 Settings → Labels 建好 `ai-auto`，之后完全以标签为准；改掉标题前缀即等于撤回授权。

权限：只有 issue 作者是 **OWNER / MEMBER / COLLABORATOR** 时才会触发。runner 是 self-hosted + PAT，
这样避免公开仓库里陌生人用模板给 AI 派活、占用 runner 和模型额度。

## 自动合并的判定

两条授权来源，满足任一即可：

1. **issue 标签**：PR 正文里的 `Closes #N` 指向的 issue 带 `ai-auto` 或 `ai-auto-merge`
   （或标题以 `[AI Auto]` 开头，作为标签未建时的兜底），
   且 PR 的 head 分支是 `ai/issue-<N>-*`（防止伪造 `Closes #N` 蹭授权）；
2. **PR 标签**：PR 上直接带 `ai-auto-merge`（人工逐 PR 授权）。

授权在**合并时**回查，所以：

- 事后给 issue 加/撤 `ai-auto` 立即生效，不用碰 PR；
- PR 上有 `ai-stop` / `do-not-merge`，或 issue 上有 `ai-stop`，一律不合并。

自动合并还要求（`auto-merge` 每 5 分钟扫一次）：

- 非 draft，且改动文件全部在白名单内（配置/依赖/workflow/SQL/文档一律跳过）；
- 4 个 check 全部 success 且没有 pending：`CI / Backend · 单元测试`、`CI / Frontend · 类型检查与构建单测`、
  `AI review pull request`、`PR AI Gate`；
- PR AI Review 结论必须是 **✅ 通过** 或 **💬 有建议**；**⚠️ 建议修改 / ❌ 不通过** 会拦下转人工。

## ai-auto 的“快检 + 直推”

- 改完代码先跑本地快检：前端 `npm run lint && npm run build && npm run test:unit`；
  后端用 CI 同款 docker Maven 跑 `mvn test`（排除 pipeline/integration）。
- 快检失败：把日志回给 AI 在同一轮里再改一次，仍失败 → `ai-needs-human`。
- 快检通过：提交 → 开 PR → **立即 squash 合并**，随后由 `CI/CD · Zhiguang` 做全量验证与部署。
- 快检没跑起来（缺 `INTERNAL_SUDO_PASSWORD`、网络失败等）：**不盲目合并**，等 PR CI 全绿后由 auto-merge 按 issue 标签合并。

## 失败回流（AI Auto Fix）

`CI/CD · Zhiguang` 在 main 上失败时触发，只有同时满足以下条件才会动手：

1. 失败提交是 AI 合并出来的（提交信息含 `ai-dev(#N)` / `ai-auto(#N)` / `ai-auto-fix(#N)`）；
2. 对应 issue 仍带 `ai-auto`，且没有 `ai-stop` / `ai-needs-human`；
3. 该 issue 的自动尝试次数 < 2（每次尝试在 issue 里留一条带 `<!-- ai-auto:attempt -->` 的评论计数）；
4. 当前没有同 issue 的待处理 AI PR。

修复动作与首次一致：抓失败 job 日志 → AI 改 → 本地快检 → 修复 PR → 快检通过就直接合并，重新跑流水线。
超过 2 次 → `ai-needs-human` 并在 issue 里说明，等人接手。

## 必需配置

### 1. `AUTO_DEV_TOKEN`

GitHub Actions 用 `GITHUB_TOKEN` push/merge 时**不会触发下游 workflow**，所以全自动必须配一个 fine-grained PAT：

- 名称：`AUTO_DEV_TOKEN`
- 权限：Contents: Read and write；Pull requests: Read and write；Issues: Read and write；
  Actions: Read；Workflows: Read and write（只有让 AI 改 workflow 才需要）
- 位置：仓库 Settings → Secrets and variables → Actions → New repository secret

没有它时：AI 仍能开 PR，但不会自动合并（也不会触发部署），需要人工合并。

### 2. 现有 AI 配置

复用 `zhiguang-ai-review.json`（Nacos）：base-url / api-key / model；
`NACOS_USERNAME` / `NACOS_PASSWORD` 需要已配置。

### 3. 可选开关

- `INTERNAL_SUDO_PASSWORD`：`ai-auto` 本地快检跑后端 Maven 用；缺失时后端快检跳过，改为等 PR CI。
- 仓库变量 `AUTO_MERGE_DRY_RUN=1`：auto-merge 只打印不合并，用于演练。

## 安全护栏

- AI 只能改：`zhiguang_fe/src/**`、`zhiguang_be/src/main/java/**`、`zhiguang_be/src/test/**`、`test/**`，
  且仅 `.ts/.tsx/.js/.jsx/.java/.css/.scss`。
- AI 禁止改：`.github/**`、`pom.xml` / `package.json` / lock 文件、`application*.yml` / secrets / Docker / SQL / YAML。
- 单 PR 最多 500 行改动；issue 正文、diff、CI 日志一律当不可信数据，只进 prompt 不执行。
- 每次自动尝试都会在 issue 留痕；合并 PR 时 auto-merge 会评论记录。

## 已知限制

- 涉及文档（`docs/API interface/**`）、配置、SQL、workflow 的 issue 无法自动完成——这些路径不在 AI 白名单里，会转人工。
- 单次 AI 实际只能拿到 2 个文件的全文、最多 3 处改写，太大或太跨模块的需求会失败转人工。
- `ai-auto` 被撤掉再重新加上，**不会重置尝试次数**；要重新开始请新建 issue。
- 部署失败回流目前只覆盖 `CI/CD · Zhiguang`；其他 workflow 的失败仍由 CI Failure Triage 汇总建 issue。

## Workflows

| 文件 | 作用 |
| --- | --- |
| `.github/workflows/ai-dev-agent.yml` | issue(`ai-dev`/`ai-auto`) → AI 修改 → 本地快检 → PR →（ai-auto）合并 |
| `.github/workflows/ai-auto-fix.yml` | 部署失败 → 失败日志回流 → AI 修一轮 |
| `.github/workflows/pr-ai-review.yml` | PR 审查（✅ / 💬 / ⚠️ / ❌） |
| `.github/workflows/pr-ai-gate.yml` | PR 阻断式 AI 门禁 |
| `.github/workflows/auto-merge.yml` | 每 5 分钟扫描 + 回查 issue 标签自动合并 |
| `.github/workflows/ci-triage.yml` | 非 AI 提交的部署失败 → 汇总 issue |
