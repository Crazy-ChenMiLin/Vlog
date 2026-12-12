# AI 自动化开发链路

## 目标

```text
Issue(ai-dev) → AI Dev Agent → PR(ai-generated)
  → PR CI + PR AI Review + PR AI Gate
  → Auto Merge(ai-auto-merge) → main
  → 现有部署流水线 → CD Verify
  → 失败时 CI Failure Triage 自动建 issue
```

## 触发方式

1. 用 **AI 开发任务** 模板建 issue（模板会自动带 `ai-dev` 标签）。
2. 或手动给 issue 加 `ai-dev` 标签。
3. 要自动合并：再给 issue 加 **`ai-auto-merge`**；agent 会在 PR 上带同名标签。
4. 紧急停止：
   - 给 issue/PR 加 `ai-stop`
   - 或移除 `ai-auto-merge`

## 标签

| 标签 | 用途 |
| --- | --- |
| `ai-dev` | 触发 AI Dev Agent |
| `ai-generated` | AI 生成的 PR |
| `ai-auto-merge` | 允许通过门禁后自动合并 |
| `ai-needs-human` | AI 失败/高风险，转人工 |
| `ai-stop` | AI 自动化总开关 |

## 必需配置

### 1. `AUTO_DEV_TOKEN`

GitHub Actions 用 `GITHUB_TOKEN` push/merge 时**不会触发下游 workflow**。所以全自动必须配一个 fine-grained PAT：

- 名称：`AUTO_DEV_TOKEN`
- 权限：
  - Contents: Read and write
  - Pull requests: Read and write
  - Issues: Read and write
  - Actions: Read
  - Workflows: Read and write（如果以后让 AI 改 workflow 才需要）
- 存到仓库 **Settings → Secrets and variables → Actions → New repository secret**。

没有配置时：

- AI Dev Agent 仍可用 `GITHUB_TOKEN` 生成分支/PR，但 PR CI 可能不会自动触发。
- Auto Merge 会直接跳过。

### 2. 现有 AI 配置

复用 `zhiguang-ai-review.json`（Nacos）：

- base-url / api-key / model
- `NACOS_USERNAME` / `NACOS_PASSWORD` secrets 已存在

## 安全护栏

- AI 只能改：
  - `zhiguang_fe/zhiguang_fe-main/src/**`
  - `zhiguang_be/src/main/java/**`
  - `zhiguang_be/src/test/**`
  - `test/**`
  - 仅 `.ts/.tsx/.js/.jsx/.java/.css/.scss`
- AI 禁止改：
  - `.github/**`
  - `pom.xml` / `package.json` / lock 文件
  - `application*.yml` / secrets / Docker / SQL / YAML
- 单 PR 最多 6 个文件、500 行改动。
- AI PR 必须通过：
  - CI / Backend
  - CI / Frontend
  - PR AI Review（结论必须 ✅ 通过）
  - PR AI Gate
  - 所有 check 无 failure/pending
- Auto Merge 只对带 `ai-auto-merge` 的 PR 生效。
- Auto Merge 只使用 `AUTO_DEV_TOKEN`，保证 merge 能触发 main 部署。

## 当前阶段

- **Phase 1**：Issue → PR（默认人工合并）+ PR Review + PR AI Gate
- **Phase 2**：低风险 PR 自动合并（`ai-auto-merge`）
- **Phase 3**：部署失败自动 triage → 反馈给 AI 继续修

## Workflows

| 文件 | 作用 |
| --- | --- |
| `.github/workflows/ai-dev-agent.yml` | issue → AI patch → PR |
| `.github/workflows/pr-ai-review.yml` | PR 测试覆盖/安全/配置审查 |
| `.github/workflows/pr-ai-gate.yml` | PR 阻断式 AI 门禁 |
| `.github/workflows/auto-merge.yml` | 定时扫描可自动合并的 AI PR |
| `.github/workflows/ci-triage.yml` | 部署失败自动建 issue |

## 注意

- 默认**不自动合并**：只有 `ai-auto-merge` 才进入 Auto Merge。
- 自动合并后 main 部署仍会跑现有 AI Gate；如果部署失败，CI Failure Triage 会建 issue。
- 高风险目录（workflow、依赖、配置）不会自动合并，需人工。
- 门禁误判时可在提交信息中加 `[skip-ai-gate]` 显式放行：workflow 会传入 `COMMIT_MESSAGE`，脚本也会回退用 `git log` 读取当前提交信息，因此给门禁本身加能力的提交也能靠自身标记通过。跳过会写入 Job Summary 留痕，需人工复核该改动。
