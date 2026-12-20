# CI/CD 升级：自托管 Checkout 共享本地 Git 镜像（ADR）

- 状态：已采纳（实现见 PR #54；合并后以成功部署 run 验证）
- 日期：2026-12-20
- 相关：`.github/workflows/cd-deploy.yml`、`zhiguang_be/docs/CICD/ci-cd-runbook.md`、Issue #53、PR #54
- 影响面：4 个自托管 GitHub Actions job 的 Checkout、部署耗时、runner `$HOME` 缓存

## 一、背景

`CI/CD · 知光部署` 中有 4 个自托管 job 需要同一份代码：

- 后端 pipeline（`pipeline-backend`）
- Playwright E2E（`pipeline-e2e`）
- AI 审批（`ai-gate`）
- CD 发布（`cd-release`）

改造前，每个 job 的 Checkout 都各自从 GitHub（直连或加速镜像）fetch 同一个 commit，再落到自己独立的工作区。Issue #53 记录的成功部署基线（run `50583907451`，commit `481789b2`，总耗时 374s / 6m14s）里，三个自托管 checkout 的耗时约为：

| 步骤 | 耗时 |
| --- | --- |
| AI gate checkout | 2m08s |
| E2E checkout | 2m06s |
| CD release checkout | 1m22s |

问题不在代码体积本身，而在于**同一个 commit 被多台自托管 job 重复走慢网络拉取**。同时，自托管 runner 到 GitHub/加速镜像的网络存在抖动，单次横跨多个候选镜像的 checkout 可能变成整个部署的关键路径。

前置约束：

1. 4 个 job 必须保留各自独立、干净的工作区，不能直接共用一个工作目录或复制构建产物；
2. Checkout 发生在仓库脚本可用之前，按 runbook 2.4，Checkout 之前的逻辑必须内联在 workflow 中，不能调用 `.github/scripts/*`；
3. 任何优化都不能跳过或削弱 AI 审批、契约、E2E、UI 回归等质量闸门，也不能直接推 main。

## 二、决策

采用**单写者更新 + 多读者只读**的本机共享 Git 镜像：

```
GitHub 仓库
   │  prepare-git-mirror job 从远端拉一次（完整历史；每 host、每 commit）
   ▼
runner 本机共享裸镜像 / 缓存（$HOME/.cache/zhiguang/git-mirror/v2/<hash>.git）
   ├── AI 审批 job  ──┐
   ├── E2E job       ──┤  各自从本地镜像 fetch 到独立工作区
   ├── 后端 pipeline ──┤
   └── CD 发布 job   ──┘
```

1. **新增一个 `prepare-git-mirror` job**
   - 在部署 workflow 触发后独立启动，无业务 `if`、无前置 `needs`，与 hosted runner 上的 `changes`/CI 并行；self-hosted。
   - 它负责把目标 commit 拉到 runner 本地共享裸镜像，其他 job 不再各自访问 GitHub。
   - 该 job 的 step 和 job 级都设置 `continue-on-error: true`：镜像预热失败只影响缓存命中，不阻断部署。

2. **镜像只以一个 job 的更新为写者**
   - 镜像路径：`$HOME/.cache/zhiguang/git-mirror/v2/<sha256(GITHUB_SERVER_URL + repo) 前 32 位>.git`；
   - 目标提交固定为 `refs/ci/<完整 SHA>`，不同提交共存于同一镜像，不用分支名作为缓存键；
   - 更新前取得排他 `flock`（最多等待 120s）；读取方使用共享 `flock -s`；读不到锁或锁超时时直接回退直连；
   - 镜像使用**完整历史**（fetch 不带 `--depth`），先在直连和已有加速镜像候选中探测，最多尝试 2 个可达候选；单个 fetch 有超时，job 本身有总超时。

3. **镜像完整性与一致性校验**
   - 更新前/后都检查 `refs/ci/<SHA>` 精确解析到目标 SHA、提交树存在、`git rev-parse --is-shallow-repository` 为 `false`，并在命中已有镜像时也执行 `git fsck --connectivity-only`；
   - 4 个下游 job 的 Checkout 先从本地镜像取代码，再校验取回的 `origin/ci-head` 和工作区 `HEAD` 都等于目标 SHA；
   - 任一校验或本地 fetch 失败都回到原有 3 轮直连/加速镜像逻辑，不会用不确定的提交继续构建。

4. **工作区仍然各自独立、按需浅历史**
   - 下游 job 用 `file://` 本地协议从共享镜像 fetch 指定深度到自己的工作区；本地路径普通 fetch 会忽略 `--depth`，用 `file://` 才能确保镜像完整历史和每个工作区的浅历史同时成立；
   - 每个 job 的 `.git`、构建缓存、未跟踪文件仍隔离在自己的工作区，不共享可变工作目录。

5. **只保留一份镜像更新逻辑**
   - 试做共享镜像时曾考虑在每个 Checkout 脚本中各自做“取锁 → 更新镜像 → 等待/轮询”，但更新逻辑会重复、锁等待和故障路径分散；
   - 现在更新逻辑集中在 `prepare-git-mirror`，下游只增加少量只读镜像代码。因为 Checkout 之前不能读仓库脚本，镜像读取片段仍需内联到 4 个 Checkout 中，原有直连回退代码也保留。

## 三、关键流程

1. 部署 workflow 触发，`prepare-git-mirror` 与 `changes`/hosted CI 同时启动；
2. `prepare-git-mirror` 计算仓库哈希并在 runner 本机取得写锁：
   - 镜像已有目标 commit 且通过校验 → 直接结束；
   - 没有则初始化或复用裸镜像，探测候选源、fetch 完整历史到 `refs/ci/<SHA>`，校验后释放锁；
   - 失败则打印 warning 退出本 job；
3. 4 个自托管 job 通过 `needs` 等 `prepare-git-mirror` 结束后执行 Checkout：
   - 持共享锁校验镜像的 target ref、树对象、非 shallow；
   - 用 `file://` + 原有 `DEPTH` 拉到自己干净工作区，校验 ref 与 `HEAD`；
   - 镜像缺失、锁竞争、校验失败、本地 fetch 失败 → 回退原有 3 轮直连/加速 checkout；
4. 后续构建、测试、AI 审批、发布与回滚步骤保持不变。

## 四、取舍与替代方案

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| 保持每 job 各自从 GitHub checkout（基线） | ❌ 不采用 | 同一个 commit 重复走慢网络：Issue #53 中 gate/E2E/CD 合计的 checkout 耗时显著 |
| 4 个 job 共享一个工作目录 / 直接复制工作区 | ❌ 不采用 | 构建缓存、未跟踪文件、`.git` 与并发写入互相污染；无法保证每个 job 独立干净 |
| 每个 job 自己更新共享镜像 + 锁/轮询等待 | ❌ 不采用 | 更新逻辑要在 4 个 job 中各写一份；锁等待、超时和失败路径复杂，难以保证一致性 |
| 浅历史共享镜像 | ❌ 不采用 | 消费者和 AI gate 需要完整对象图/父提交，浅镜像边界容易引入隐式依赖；后续核对也不直观 |
| **单写者 `prepare-git-mirror` + 完整裸镜像 + 每 job 独立浅 checkout** | ✅ 采用 | 每个 commit 每台 runner 只压一次网络；镜像对象不可变、读者只读；下游保留独立工作区；失败可回退 |

**收益**：

- 将“4 个 job 各自从远端拉同一个 commit”收敛为“每台 runner、每 commit 一次远端拉取”；
- 镜像完整历史一次预热后，后续部署只需增量 fetch；
- 下游不再承担复杂的更新逻辑，故障时自动使用原有 checkout 路径。

**成本 / 风险**：

- 首次运行或首次切换时，写完整历史镜像可能比一次浅 checkout 慢；收益需要看稳定后的 2~3 次成功 run，而不是只比较第一次；
- `prepare-git-mirror` 位于下游 Checkout 之前，理论上会拉长关键路径；它已经设为可失败、可回退的缓存预热，但首次部署耗时仍可能不降反升；
- 镜像位于 self-hosted runner 的本机 `$HOME`。如果多个 runner 进程/主机不共享 `$HOME`，每台主机各维护一份镜像，跨主机不会复用；如果 `$HOME` 共享但运行用户不同，还需要确认读写权限与 `safe.directory` 行为；
- 镜像会占用额外磁盘，且目前没有自动淘汰；需要按 runbook 在确认无并发 job 后手工清理；
- `file://`、`flock`、Git 版本等行为依赖自托管 runner 的环境；任意校验失败都会使缓存失效并回退直连，但仍应在真实 runner 上验证首次预热和后续缓存命中的耗时。

## 五、验收标准

本地与 PR 阶段：

1. `cd-deploy.yml` 可解析为 YAML；`prepare-git-mirror` 与 4 个 Checkout 内联脚本通过 `bash -n`；
2. 本地裸仓库模拟：`prepare` 生成完整镜像且非 shallow，目标 ref 精确等于 SHA；两个独立工作区都能从镜像检出文件且保留指定历史深度；镜像缺失时走原有直连回退；
3. PR 的 AI Review、PR AI Gate、后端/前端 CI、契约检查通过；不跳过任何质量闸门。

合并后：

1. 至少成功执行一次完整 CD 部署，然后等镜像预热稳定后再采集 2~3 次成功部署；
2. 在 CD Reflect 记录中对比改造前 Issue #53 基线（run `50583907451`）的总耗时、`Prepare shared git mirror` 耗时和各 Checkout 耗时，并记录 run ID；
3. 确认 4 个自托管 job 的 Checkout 在实际日志中命中本地镜像（或明确知道为何回退）；确认 AI 审批、契约、E2E、UI 回归和发布全部正常；
4. 若首次预热明显拉长关键路径、连续成功 run 无收益，或出现镜像导致的异常，则回滚本改动，只保留原有 checkout 路径。

## 六、回滚与清理

- 回滚代码：撤销本 PR 即可；下游原有的直连/加速镜像 checkout 在代码里保留，不依赖共享镜像存在。
- 清理缓存：确认没有正在运行的部署 job 后，删除 `$HOME/.cache/zhiguang/git-mirror/v2` 下对应仓库的 `.git` 与 `.lock` 文件；不要在有并发 job 时盲删，也不要删除仓库内 git 锁来绕过校验。
- 排查时遵循 `zhiguang_be/docs/CICD/ci-cd-runbook.md` 的 Checkout 共享镜像章节。

## 七、遗留与后续

1. **首次预热成本**：目前没有 CD 之外的定时预热；若后续成功 run 显示首次预热影响明显，可评估在低峰期手动或独立调度预热，而不是延后部署 job。
2. **跨主机共享**：当前设计利用同一 runner 用户/主机的 `$HOME`，不引入网络文件系统；若 runner 扩容到多台主机，应按主机各自预热，只有需要跨主机复用时再评估独立缓存服务。
3. **缓存淘汰**：目前每个 SHA 保留 `refs/ci/<SHA>`，靠镜像 GC/人工清理；后续可评估保留最近 N 个 ref 的策略，但不能在部署运行中自动删对象。
4. **实测验收**：架构文档描述的是设计与风险；真实收益必须以合并后 2~3 次成功部署的 Actions 数据为准，并由 CD Reflect 记录。
