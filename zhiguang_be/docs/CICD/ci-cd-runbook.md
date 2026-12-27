# CI/CD 排障手册

> 这份文件记录的是**实际踩过并修好的**流水线故障，不是通用理论。
> 每条都写清楚：现象长什么样、怎么快速确认、根因是什么、怎么修。
>
> 目的只有一个：下次红灯时，不用再从零开始读日志。

---

## 一、先判断卡在哪一层

不要一上来就翻完整日志。先按下面顺序定位，通常 2 分钟内能缩小到具体环节。

```
1. workflow 有没有被触发？
   → GitHub Actions 页面看这次 push 有没有对应的 run
   → 没有 run = paths-ignore 命中了，或只改了被忽略的路径

2. run 有没有开始跑？
   → run 状态是 queued 且 jobs 为空 = 没有空闲 runner，或 concurrency 组被占

3. 哪个 job 红了？
   → 只看红的那一个，别读全部

4. 那个 job 的哪一步红了？
   → 定位到 step 再读日志
```

### 快速命令（用 PAT）

```bash
# 最近的 run
curl -s -H "Authorization: Bearer $GH_TOKEN" \
  "https://api.github.com/repos/<owner>/<repo>/actions/runs?per_page=5" \
  | jq '.workflow_runs[] | "\(.created_at) \(.name) \(.status)/\(.conclusion) \(.head_sha[0:8])"'

# 某次 run 的 jobs
curl -s -H "Authorization: Bearer $GH_TOKEN" \
  "https://api.github.com/repos/<owner>/<repo>/actions/runs/<run_id>/jobs" \
  | jq '.jobs[] | "[\(.conclusion)] \(.name)"'

# 某个 job 的完整日志（注意：要跟随后重定向）
curl -sSL -H "Authorization: Bearer $GH_TOKEN" \
  "https://api.github.com/repos/<owner>/<repo>/actions/jobs/<job_id>/logs" -o job.log
```

---

## 二、已修问题清单

### 2.1 `paths-ignore` 让 workflow 静默不触发

**现象**：push 成功了，但 GitHub 上找不到对应的 run。

**确认**：对比这次提交改了哪些文件，和 `on.push.paths-ignore` 列表。

**根因**：`paths-ignore` 命中任一模式就整体跳过。曾因改的正是 `.github/scripts/**`（在忽略列表里）而完全没有 run。

**修法**：
- 改流水线本身（`.github/workflows/`）要确认它不在忽略列表
- 需要强制跑一次时用 `workflow_dispatch`，别靠"再推一个空提交"

```bash
curl -sS -X POST \
  -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/<owner>/<repo>/actions/workflows/<file>.yml/dispatches" \
  -d '{"ref":"main"}'
```

**注意**：`workflow_dispatch` 用的是**远端当前 HEAD**，不是你本地的。本地没推上去的提交不会被跑到。

---

### 2.2 `concurrency` 组被卡住的 job 占住，后续部署全排队

**现象**：新的 run 一直 `pending`/`queued`，`jobs` 列表是空的；已经有一个旧 run 长时间 `in_progress`。

**确认**：
```bash
# 找所有未完成的 run
curl -s -H "Authorization: Bearer $GH_TOKEN" \
  "https://api.github.com/repos/<owner>/<repo>/actions/runs?per_page=15" \
  | jq '.workflow_runs[] | select(.status != "completed") | "\(.name) \(.status) \(.id)"'
```

**根因**：`concurrency.group` 是串行的（`cancel-in-progress: false`），一个卡死的 job 会堵住整条队列。

**修法**：
1. 短期：取消卡住的 run 释放队列
   ```bash
   curl -sS -X POST -H "Authorization: Bearer $GH_TOKEN" \
     "https://api.github.com/repos/<owner>/<repo>/actions/runs/<run_id>/cancel"
   ```
2. 长期：给每个 job 加 `timeout-minutes`，给可疑的长步骤加 `timeout` 命令。
   **没有超时 = 没有保护**。`timeout-minutes: 360` 等于 GitHub 的上限，实际就是无限等。

```yaml
jobs:
  bench:
    timeout-minutes: 45          # 正常 10 分钟，45 就是挂了
    steps:
      - run: |
          timeout --signal=TERM --kill-after=60s 25m \
            python scripts/run_benchmark.py
```

---

### 2.3 git 访问路径探测失真（curl 通过但 git 卡死）

**现象**：`checkout` 或 `fetch` 报
```
Failed to connect to <mirror> port 443 after 129229 ms: Connection timed out
```

**根因**：用 `curl -fsS -m 8 .../info/refs?service=git-upload-pack` 判断镜像可用。
curl 拿到一个 HTTP 响应就算通过，但 git 还要走多轮 smart-HTTP 交互。**探测的协议和实际使用的协议不是一回事。**

**修法**：探测必须用**真实要执行的那个操作**，并且窗口要够。

```bash
# 正确：用 git 自己探测
timeout 60 git ls-remote "https://github.com/<owner>/<repo>.git" HEAD >/dev/null 2>&1
```

实测数据（某国内出口的 runner）：

| 路径 | 结果 |
| --- | --- |
| 直连 github.com | **2.4 秒成功** |
| 直连（8 秒窗口） | 误判不可用 |
| 直连（20 秒窗口） | 误判不可用 |
| ghfast.top 镜像 | 探测通过，git fetch 卡 129 秒 |

**结论**：上述通用检出样本中，短探测窗口可能误判，且探测成功不等于能拉取目标提交。

**部署 AI 门禁的检出策略**：推送事件以 `event.before` 为基线，缺失或全零时阻断审批。手动部署沿用选定提交的第一父提交，从目标提交的原始头读取父 SHA，跨浅克隆边界也能精确获取。检出步骤确认目标与基线两个 commit 及其树后，把完整基线 SHA 传给审批；推送跨多个提交时仍比较事件指定的两个端点。

工作副本中两个对象都存在时会记录 `AI checkout cache hit`，无需访问网络。缺对象时，直连和镜像第一轮各限时 12 秒，全失败后第二轮分别给直连 45 秒、镜像 15 秒。`GIT_AI_GATE_DIRECT_TIMEOUT` 和 `GIT_AI_GATE_MIRROR_TIMEOUT` 只覆盖首轮对应线路。重试轮使用 `GIT_AI_GATE_DIRECT_RETRY_TIMEOUT` 和 `GIT_AI_GATE_MIRROR_RETRY_TIMEOUT` 独立配置。四次网络调用的默认超时合计 84 秒，另有终止宽限、轮间等待和本地导入耗时。检出步骤随审批作业共用 10 分钟上限。网络 Git 使用空环境和临时裸仓库，拉到的对象通过本地文件导入。成功线路按仓库以原子替换方式记在当前工作副本的 Git 目录。缺少精确对象或检出 SHA 不符时阻断审批。

对照 [部署 #166](https://github.com/Crazy-ChenMiLin/Vlog/actions/runs/51907238743) 与 [#169](https://github.com/Crazy-ChenMiLin/Vlog/actions/runs/51920066267)：AI 门禁的 checkout 分别为 10 秒和 135 秒，模型审批为 4 秒和 6 秒。合并后在成功部署里对照同一个 job 的 checkout 耗时和 `cache hit` / `fetch` 日志，不把本地验证当作线上提速数据。其他 jobs 暂不改。

---

### 2.4 步骤执行顺序：`before checkout` 的步骤不能读仓库文件

**现象**：
```
bash: .github/scripts/foo.sh: No such file or directory
##[error]Process completed with exit code 127.
```

**根因**：这一步排在 `actions/checkout` **之前**（比如它要决定 checkout 走哪条路径），那时工作目录里还没有仓库内容。

**修法**：这类逻辑必须**内联**在 workflow 里，不能调用仓库里的脚本。

```yaml
- name: Pick git mirror      # 在 checkout 之前
  run: |
    # 内联，不能 bash .github/scripts/xxx.sh
    ...
- name: Checkout
  uses: actions/checkout@v4
```

---

### 2.5 compose 部署丢环境变量（`COMPOSE_DISABLE_ENV_FILE=1`）

**现象**：CD 部署后应用能启动，但某个功能报 401/500，本地或手工部署却正常。

**确认**：对比容器里的变量和 `.env` 文件。
```bash
docker exec <container> sh -c 'env | grep ^MY_PREFIX_ | sort'
grep '^MY_PREFIX_' /path/to/runtime/.env
```

**根因**：部署脚本为了可控性用了 `COMPOSE_DISABLE_ENV_FILE=1`，compose 不读 `.env`；而 `docker-compose.prod.yml` 只转发了它显式列出的变量。**没列出的变量不会进容器。**

**修法**：两处都要改，缺一不可。

```yaml
# docker-compose.prod.yml：显式声明，带默认值
environment:
  MY_PREFIX_URL: ${MY_PREFIX_URL:-https://default.example.com}
  MY_PREFIX_TOKEN: ${MY_PREFIX_TOKEN:-}
```

```bash
# 部署脚本：从 runtime/.env 读出来传进去
local extra=()
for key in MY_PREFIX_URL MY_PREFIX_TOKEN; do
  value="$(sudo sed -n "s/^${key}=//p" "$RUNTIME/.env" 2>/dev/null | head -1)"
  [[ -n "$value" ]] && extra+=("$key=$value")
done
sudo env -u COMPOSE_ENV_FILES COMPOSE_DISABLE_ENV_FILE=1 \
  "${extra[@]}" docker compose -f ... up -d
```

**排查口诀**：容器里 `env | grep` 看不到的变量，就是 compose 没转发的变量。

---

### 2.6 密钥只在 `.env` 里，容器读不到

**现象**：变量在 `.env` 里明明有值，容器里是空。

**根因**：生产 compose 用 `secrets:` 挂载敏感值，`.env` 里的同名变量**不会**自动注入。

**修法**：把密钥同时写进 `secrets` 引用的文件（如 `runtime/backend-secrets.yml`），并确认 compose 的 `environment` 没把它覆盖成空。

```yaml
secrets:
  - source: backend-secrets
    target: zhiguang-backend.yml   # 应用侧通过 SPRING_CONFIG_IMPORT 读
```

**排查顺序**：
1. `.env` 里有吗
2. compose `environment` 转发了吗
3. `secrets` 文件里有吗
4. 容器里 `env | grep` 能看到吗

四步里任一步断了，容器里就是空。

---

### 2.7 AI 审批（gate）失败要分清三种情况

gate 红了不等于代码有问题。先看日志判断是哪一类：

| 日志关键字 | 含义 | 处理 |
| --- | --- | --- |
| `AI 审批结论为 REJECT` + 具体理由 | 模型真的觉得有问题 | **读理由**，可能是真 bug，也可能它看漏了上下文 |
| `LLM 返回 HTTP 502` / `429` / 超时 | 上游网关抖动 | 重跑；若反复出现再看网关 |
| `bash: ... No such file` / `exit code 127` | gate 自己的步骤坏了 | 修 gate，不是修代码 |

**关于 REJECT 的判断**：模型只看 diff，看不到"同一次提交里其它文件也改了"。曾因"删除脚本"被拒，实际同提交已把所有调用点改成内联。这种情况下：

- 要么把改动做成模型能看懂的形态（保留文件 + 注释说明）
- 要么人工确认后重跑

**不要**为了让 gate 通过而回退真实修复。

---

### 2.8 提交不完整：改了文件但没进 commit

**现象**：本地文件是对的，远端跑出来还是旧的。

**根因**：改了多个文件，`git add` 只加了一部分。

**修法**：提交后**立刻验证远端内容**，不要只看 `git push` 成功。

```bash
# 提交前：确认改动文件齐全
git status --short
git diff --stat

# 提交后：确认远端真的是新内容
git show --stat HEAD
git show HEAD:<path> | head -20

# 或者直接查远端文件
curl -s -H "Authorization: Bearer $GH_TOKEN" \
  "https://api.github.com/repos/<owner>/<repo>/contents/<path>?ref=<sha>" \
  | jq -r '.content' | base64 -d | head -20
```

**教训**：`git push` 返回 0 只代表推送成功，不代表内容是你以为的那份。

---

### 2.9 bot 提交带 `[skip ci]` 时，它自己就是最后一道检查

**现象**：一个只改了文档的 push 被契约检查拦住，报
`zhiguang_fe/src/types/generated/openapi.d.ts 已过期`——而这个文件它根本没碰。

**根因链**（2026-12-16 实际发生）：

```
Docs · API bot 更新 openapi.json
  → 提交信息带 [skip ci]，所有检查不运行
  → 但它没有同步重新生成 openapi.d.ts
  → main 带着「spec 与类型不一致」的脏状态
  → 下一个无关 push 被契约检查拦住，看起来像那个 push 的问题
```

**修法**：派生文件必须和源文件出自**同一次提交**。`docs-api.yml` 现在在提交前用
`openapi-typescript`（版本与 `test/contract/package.json` 一致）生成类型，并把
`zhiguang_fe/src/types/generated/openapi.d.ts` 加进 `DOCS_FILES`；生成失败就中止
整个提交——文档晚一天可恢复，脏契约进 main 会挡住别人的工作。

**通用原则**：任何带 `[skip ci]` 的自动提交，绕过了所有后续检查，所以它必须
在提交前自己完成并内含全部派生产物。写这类 bot 时问一句：
"这次提交会不会让某个'必须与它一致'的文件过期？"

**自检方法**：怀疑契约脏时，直接重新生成并 diff——

```bash
cd test/contract && npm run gen:types:to-fe
git diff --stat -- zhiguang_fe/src/types/generated/openapi.d.ts
# 有输出 = spec 与类型确实不同步；无输出 = 是别的问题
```

注意：Windows 下 `gen:types:to-fe` 里的 `cp` 不可用，手动复制
`test/contract/src/openapi.d.ts` → `zhiguang_fe/src/types/generated/openapi.d.ts`。

---

## 三、发布前自检清单

跑一遍，能挡掉今天遇到的大部分问题。

- [ ] `git status --short` 看有没有漏提交的文件
- [ ] `git show --stat HEAD` 确认改动文件齐全
- [ ] 改了 workflow 时：YAML 能解析（`python -c "import yaml; yaml.safe_load(open(...))"`）
- [ ] 改了 `.env` 相关时：确认 compose 转发了新变量
- [ ] 改了部署脚本时：确认 `COMPOSE_DISABLE_ENV_FILE` 下变量仍能进去
- [ ] 改了长任务（benchmark/评测类）：确认 `timeout-minutes` 和步骤级 `timeout` 都有
- [ ] 改了契约或被 bot 改了契约：`git diff --stat -- zhiguang_fe/src/types/generated/openapi.d.ts` 无过期
- [ ] bot 自动提交：确认它内含全部派生产物（见 2.9）
- [ ] 推送后确认远端内容（`git show HEAD:<path>`）
- [ ] 触发后盯到 `CD / Backend` 出结论，不要只看"run 已创建"

---

## 四、定位工具：1Panel 远程执行（服务器无 SSH 时）

服务器 SSH 不通、只有 1Panel 时，可以用 1Panel 的 cron 接口跑命令。**仅用于排障，不要用它部署。**

```bash
# 1Panel token 算法（注意是 1panel 前缀 + md5）
TS=$(date +%s)
TOKEN=$(printf "1panel%s%s" "$API_KEY" "$TS" | md5sum | cut -d' ' -f1)

# 创建一次性任务
curl -sS -X POST "http://<host>:8080/api/v2/cronjobs" \
  -H "1Panel-Token: $TOKEN" -H "1Panel-Timestamp: $TS" \
  -H "Content-Type: application/json" \
  -d '{"name":"tmp_diag","type":"shell","spec":"0 0 1 1 *","specCustom":true,
       "executor":"bash","scriptMode":"input",
       "script":"#!/bin/bash\nexec > /tmp/diag.log 2>&1\nyour-command-here\n",
       "retainCopies":3,"timeout":300,"ignoreErr":true,"status":"Enable"}'

# 执行
curl -sS -X POST "http://<host>:8080/api/v2/cronjobs/handle" \
  -H "1Panel-Token: $TOKEN" -H "1Panel-Timestamp: $TS" \
  -H "Content-Type: application/json" -d '{"id":<cron_id>}'

# 读结果
curl -sS -X POST "http://<host>:8080/api/v2/files/content" \
  -H "1Panel-Token: $TOKEN" -H "1Panel-Timestamp: $TS" \
  -H "Content-Type: application/json" -d '{"path":"/tmp/diag.log"}'
```

**限制**：
- `files/save` 只能改**已存在**的文件，不能新建
- `files/create` 接口不存在（404）
- `cronjobs/search` 的 `orderBy` 只接受 `name` 等少数值，`created_at` 会报校验错误

---

## 五、可复用的判断原则

这几条比具体命令更有用。

1. **探测必须和实际执行用同一个协议。** 用 curl 探 git 会失真，用 HTTP 探 WebSocket 会失真。
2. **任何长任务都要有超时。** 没有超时的 job 迟早会堵住整条队列。
3. **顺序决定能读到什么。** checkout 之前的步骤读不到仓库文件。
4. **环境变量有四道关**：`.env` → compose `environment` → `secrets` → 容器。任何一道断了都是空。
5. **`push` 成功 ≠ 内容正确。** 提交后要验证远端。
6. **gate 红了先分类。** 代码问题、网关抖动、gate 自身故障，处理方式完全不同。
7. **直连优先于代理。** 加速器是历史遗留，现在往往更慢更不稳。

---

## 六、成功部署记录与优化复盘

**原则：只有 `main` 上 CD 全绿的成功部署才做性能反思与优化；失败部署只做修复（CI Triage / Auto Fix），不在失败态叠加性能改动。**

- 触发：`AI · 部署复盘（CD Reflect）` 在 `CI/CD · 知光部署（Zhiguang Deploy）` success 后运行，记录到 issue「[CD Reflect] CI/CD 成功部署记录与优化复盘」；脚本只读 Actions 耗时数据并写 issue，不改代码。
- 复盘数据来源：GitHub Actions API 的 run `updated_at - run_started_at`、各 job/step 的 `started_at/completed_at`，以及最近成功部署趋势。记录 run ID、commit、总耗时与最慢 5 个步骤。

### 2026-12-19 成功部署基线（实测）

| UTC 时间 | run | commit | 总耗时 | 说明 |
| --- | --- | --- | --- | --- |
| 12-19 11:04 | 50479608923 | a4e8fb70 | 685s（11m25s） | 优化前基线（约 11 分钟） |
| 12-19 12:12 | 50485869059 | 17fd5b47 | 655s（10m55s） | 优化前，Release Playwright 加重试 |
| 12-19 13:49 | 50495080510 | b1689d91 | 353s（5m53s） | 自托管去 actions/本地前端复用/并行探测/GEO 并发/AI 审批提前后 |
| 12-19 15:03 | 50502476143 | ee7a7ea6 | 459s（7m39s） | 站点导航前后端任务；后端启动健康等待 155s（往常 60s），E2E/后端 pipeline 同 runner 串行 |

> 120 秒级以上的波动主要来自后端容器启动/健康检查（Spring Boot）与 runner 调度；看趋势至少对比 2~3 次成功 run，不要用单次波动当结论。

### 下次优化的检查清单

- [ ] 拉最近 5~10 次**成功** CD run 的 jobs/steps 耗时，找出最慢步骤（见本文档顶部快速命令）
- [ ] 分类耗时：排队/runner、依赖与 action 下载、跨 runner 传输、checkout/网络、构建、真实测试、部署启动健康等待
- [ ] 当前已知瓶颈：后端部署+健康检查 60~155s、UI 回归 Playwright 约 40s、E2E 与 backend pipeline 同 runner 时串行约 60s、checkout 受 GitHub 网络抖动影响
- [ ] 每次只改一个瓶颈，记录改动前/后成功 run 的 run ID 与耗时；改动必须走 PR 并通过 AI 审批、契约、E2E、UI 回归
- [ ] 不跳过任何质量闸门；不把失败 run 当成优化基线；AI 反思建议只作为候选，落地前需验证与评审

## 七、契约模糊巡检的回归交付

[契约模糊测试](../../../.github/workflows/contract-fuzz.yml)独立于部署运行。只允许白名单内的公开 GET，且第一版只自动跟踪应用自己返回的 HTTP 500（`INTERNAL_ERROR`）。同一接口的正常对照请求必须成功，候选输入须在健康检查正常时连续复现两次。超时、网关错误、环境不可用、无法重测和无法安全提取的输入只保留巡检报告，不开代码 PR。

- 原因不明、AI 不可用或红绿验证不通过：开一个人工定位 Issue；不给 `ai-dev`/`ai-auto` 标签。
- 根因明确：AI 只给限定模块的 Java 修复和新加的 JUnit 用例。GitHub 托管 runner 在隔离容器中验证：固定基线只加用例时必须是指定用例的断言失败；同一用例加修复后通过；现有后端单测也通过。编译失败、缺测试报告和测试环境故障不算「红」。
- 只为已验证的结果发布草稿 PR。使用已有 `AUTO_DEV_TOKEN`（该仓库的 Contents、Pull requests 写权限）创建分支和草稿；未配置则转 Issue。使用仓库默认 AI Nacos 配置生成候选，生成和发布不执行候选代码。
- 同一接口、同一应用 500 类别只建立一个跟踪项。若原项已关闭，Actions 摘要标记「疑似再次回归」并链接旧记录，不重复建单、不自动重开或覆盖分支；不同根因由人工区分。每次巡检最多跟踪一个**新的**候选，已跟踪项不会挡住其他接口。不能构造同路由正常对照的无参数接口仅留报告。
- 草稿等人工看完再标为可审阅，仍须通过正常 PR 检查。`ai/contract-regression/` 分支始终不参与自动合并，不改部署门禁。
- 在 Actions 的契约模糊测试页面可手动运行 `main` 或临时停用该工作流。巡检报告在 `api-fuzz-report-<尝试次数>`（14 天），红绿结果在 `regression-verify` 日志。验证和发布是不同 job；前者仅能读仓库基线，不获取 Nacos 凭证和写 token，候选代码只在断网容器运行。
- 链路判定分别位于 [复现脚本](../../../test/contract/fuzz_followup.py)、[红绿验证](../../../test/contract/verify_fuzz_regression.py) 和 [发布脚本](../../../.github/scripts/ai/fuzz-regression.mjs)。发布若报 401/403，检查仓库 Actions secrets 中 `AUTO_DEV_TOKEN` 的有效期与权限，然后在有效期内重跑失败作业。若出现未交付的同名分支，不强制覆盖；先确认有没有关联 PR 或人工改动，再处理。
