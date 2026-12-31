# zhiguang 项目开发规范（AI 编码必读）

> 适用范围：`zhiguang_be`（Spring Boot 后端）与 `zhiguang_fe`（前端）。
> 开发新模块、修改现有模块、新增或修改 HTTP 接口时，必须遵守本文件。
> 事后质检另有《JAVA架构命名规范skills.md》审查 skill（Obsidian），本文件是开发时的事前约束。

## 零、AI 模型分工（本地开发）

- **后端由 Codex 优先负责**：`zhiguang_be` 的业务逻辑、API 契约、数据库、迁移和后端测试交给 Codex，或其他适合后端工程的模型。
- **前端由 Gemini Hydrogen (High) 优先负责**：`zhiguang_fe` 的页面、组件、布局、交互和视觉设计用 Antigravity CLI（`agy`）；先读 [产品设计规范](zhiguang_fe/docs/产品设计/README.md)，复用现有设计体系。不要默认让 GPT 主导视觉设计。
- **全栈任务按职责拆开**：先对齐 API 契约，再分别实现前后端，最后联调验收。不要长期让同一个模型包办。若首选模型不可用，先说明情况，不要静默替换。

在仓库根目录打开 PowerShell，启动前端会话：

```powershell
agy --model gemini-4-hydrogen-high --effort high
```

本节规定分工，不会自动切换模型；启动或委派任务时显式选择相应模型。

### 代码交付：代理通过 `gh` 打通端到端全流程（PR → 评审 → 合并 → 观察部署至成功）

- **全流程由代理闭环，不把收尾步骤甩给用户**：开发走独立分支，不直接推送 `main`。改动通过本地验证后，代理必须通过 `gh` 完整走完以下闭环：
  1. **提交并开 PR**：提交、推送独立分支，并用 `gh pr create --base main` 主动创建指向 `main` 的 PR（已有同分支 PR 则更新），写清改动范围、对照的规范和本地验证结果。
  2. **等待检查与评审**：用 `gh pr checks <pr> --watch` 等待全部必需检查与 `AI · PR 审查（PR Review）` / `PR AI Gate` 完成，再用 `gh pr view <pr> --comments` 读取评审意见；若必需检查失败或存在有效问题，先修复、重新验证并推送，直到检查全绿且无阻断意见，严禁绕过门禁。
  3. **自动合并 PR**：所有必需检查通过且评审无阻断问题后，代理主动执行 `gh pr merge <pr> --merge`（或按仓库默认合并策略）合入 `main`，不把点合并按钮留给用户；仅当仓库配置了强制人工审批、缺少权限或用户明确要求「先只开 PR 别合并」时才暂停等待。
  4. **等待并观察部署直到成功**：合并后立即用 `gh run list --branch main` / `gh run watch` 跟踪该 merge commit 触发的部署流水线（如 `CI/CD · 知光部署（Zhiguang Deploy）` / `cd-frontend.yml`，受 `paths-ignore` 未触发时明确说明），持续观察直到 `conclusion=success` 才算交付完成；若部署失败，先按第六节读 [`docs/ci-cd-runbook.md`](zhiguang_be/docs/CICD/ci-cd-runbook.md) 查日志定位并走新分支 PR 修复，直到线上部署绿灯。
- **区分检查与权限边界**：交付报告中明确区分本地检查、PR GitHub 检查与 `main` 部署结果，并附上 PR 与部署 run 链接；如果缺少 `gh` 登录或写权限，明确报告卡在哪一步，只请用户完成登录或授权，之后由代理继续走完剩余流程。

## 一、后端新模块包结构（固定模板）

按业务模块分包，模块内部固定分层。根包 `com.tongji.<module>/`：

```
com.tongji.<module>/
├── api/                        # 控制层：Controller 只做参数校验、鉴权信息提取、调 Service、组装返回
│   ├── XxxController.java
│   └── dto/
│       ├── XxxCreateRequest.java     # 入参（带 @Valid 校验注解），独立类，不内嵌在 Controller
│       └── XxxCreateResponse.java    # 出参
├── service/
│   ├── XxxService.java               # 接口
│   └── impl/
│       └── XxxServiceImpl.java       # 业务逻辑：限流、状态流转、报文/正文组装都在这层
├── mapper/                     # MyBatis Mapper 接口（有库表时）
├── model/                      # 数据库对象，和表一一对应；只在 service/mapper 层使用，不返回给前端
├── config/
│   └── XxxProperties.java      # @ConfigurationProperties 配置类
├── enums/
│   └── XxxEnum.java            # 状态/类型→语义（如 GitHub label）的映射用枚举，不写散落 switch
├── constant/
│   └── XxxConstant.java        # Redis key 前缀、TTL、魔法值；final 类 + 私有构造
├── external/
│   └── XxxClient.java          # 第三方 HTTP/RPC 调用；Client 供 Service 调用，Controller 不感知
└── evaluator/                  # 纯算分、无状态、无副作用的计算器（可选，有大量计算逻辑时建）
```

正面案例：`com.tongji.feedback`（已按此标准改造，可对照参考）。

## 二、硬性规则

1. **调用方向单向**：`Controller → Service → Mapper/External`。Controller 禁止 import mapper、
   禁止直接操作 Redis/第三方客户端；Mapper 不许反向调 Service。
2. **Controller 不写业务逻辑**：限流、状态判断、报文拼接、类型映射一律放 `ServiceImpl`。
3. **对象职责**：入参用 `Request`，出参用 `Response`；数据库对象（model/entity）不出
   service/mapper 层，返回前端一律转 Response；Service 返回给 Controller 的中间数据用 `DTO`。
4. **类名后缀见名知意**：Controller / Service / ServiceImpl / Mapper / Request / Response /
   DTO / Enum / Config / Properties / Constant / Client / Evaluator / Listener / Handler / Assembler。
5. **方法名**小驼峰、动词开头：查询 `get/query/list/count`，新增 `create/add/save`，
   修改 `update`，删除 `delete/remove`，布尔返回 `is/has/can`。
6. **包名全小写**，无下划线、无大写、无数字后缀。
7. **前端严禁自造 UI 冗余说明小字，禁止导语/卡片文案重复**：按钮、Tab、筛选项、统计卡片等元素旁，禁止私自添加“说明书式”的解释小字、引导副标题或操作旁白（如「支持按…筛选」「点开…可直接…」「实时聚合」等）。**同一信息只讲一次**：页头副标题、hero 标题/说明、卡片标题/说明、按钮/链接之间不得换句话重复同一信息；标题、命令或按钮已说明的内容不再补一句解释。部署流水线（`cd-deploy.yml`）与 pre-push 的 `check-fe-ui-bloat.mjs` 会拦截新增小字及首屏/卡片导语重复，`AI · PR 审查（PR Review）` 再检查语义重复。
8. **复用优先**：限流、缓存、工具类先找 `common` / `limit` / `cache` 包，能复用不重写；
   新的跨模块公共能力沉到 `common`。
9. **OpenAPI 注解必写**：每个 Controller 类必须加 `@Tag`，每个映射方法（`@GetMapping` /
   `@PostMapping` / `@PutMapping` / `@DeleteMapping` / `@PatchMapping`）必须加 `@Operation`。
   否则 `/v3/api-docs` 与站点顶部 `<>` 入口打开的 Swagger UI 会退化成 `xxx-controller` 自动分组、说明为空。
   具体要求见第三节「OpenAPI 注解」小节；`test/contract/check_swagger_annotations.py` 会在 PR 门禁、
   pre-push、部署流水线与每日 `Contract / API · Swagger 注解与文档巡检` 中静态检查注解完整性及与
   `openapi.json` 的一致性。
10. **前端改动先读产品设计规范，禁止凭感觉发挥**：改动 `zhiguang_fe/src/` 下任何页面、组件、交互或样式前，必须先读 `zhiguang_fe/docs/产品设计/README.md` 及其中指向的相关规范（表单 / 上传 / 列表与页面 / 导航栏 / 查询），按规范实现。规范已有明确做法时不得另起一套；规范未覆盖的新设计，在提交 / PR 说明中写清设计依据，并同步补充规范。AI 自动开发 / 审查链路会自动注入对应规范（`.github/scripts/ai/product-design.mjs`），人工与本地 agent 以本规则为准。
11. **AI 临时产物与废弃文件统一进 `trash/`，禁止入库**：AI 产生的临时脚本、日志、截图、测试输出、构建残留、下载缓存和废弃文件一律放到仓库根目录 `trash/`（可按日期或任务建子目录），不要散落在根目录、源码目录或其他项目目录；`trash/` 已加入 `.gitignore`，严禁 `git add -f`、提交或推送到远端。需要保留的成果走正常源码/文档变更流程。

## 三、接口文档（契约自动生成，人只写契约表达不了的知识）

**分三层，各管一件事，严禁互相抄：**

| 层级 | 载体 | 谁产出 | 内容 |
| --- | --- | --- | --- |
| ① 契约 | `/v3/api-docs`、Swagger UI、`openapi.json` | **注解自动生成** | 路径、方法、参数、请求/响应字段、校验约束、鉴权、分组、一句话说明 |
| ② 模块说明 | `docs/API interface/模块说明_<模块>.md`（前后端各一份） | 人手写 | 错误码矩阵、限流/配额、状态机与时序、服务端内部行为、配置项、curl 示例、坑 |
| ③ 决策记录 | `docs/architecture design/<主题>.md` | 人手写 | 为什么这么设计、放弃了什么、遗留问题 |

决策背景与取舍见 `zhiguang_be/docs/architecture design/接口文档策略.md`。

### 3.1 契约：注解就是文档（唯一真相来源）

`/v3/api-docs` 由 springdoc 反射 Controller 生成，站点顶部 `<>` 入口（站内 `/developers/api`，iframe 内嵌
`/swagger-ui/index.html?embed=1`；静态页 `/swagger-ui/index.html` 仍保留）与
`docs/API interface/openapi.json` 直接渲染它。注解负责「路径、参数、Schema、分组、一句话说明」，
模块说明负责「错误码语义、服务端行为、curl 示例」，两者不可互相替代。

| 位置 | 注解 | 要求 |
| --- | --- | --- |
| Controller 类 | `@Tag(name = "中文分组", description = "一句话职责")` | 分组名必须是中文业务语义（如「市集 · 商品与订单」），禁止留 `xxx-controller` 自动名 |
| 每个映射方法 | `@Operation(summary = "动词短句 ≤20 字", description = "鉴权要求 + 关键业务规则")` | 内部接口以「内部 · 」开头，评测接口以「评测 · 」开头 |
| 出参 / 入参 DTO 字段（可选） | `@Schema(description = "…")` | 字段含义不直观时补 |

```java
@Tag(name = "市集 · 商品与订单", description = "商品申请、下单、订单状态流转")
@RestController
@RequestMapping("/api/v1/market")
public class MarketController {

    @Operation(summary = "创建商品申请", description = "需登录；同一商品重复申请会复用未完成记录")
    @PostMapping("/applications")
    public MarketApplicationResponse apply(...) { ... }
}
```

- 契约快照由 `.github/workflows/docs-api.yml` 每日抓取，自动更新
  `zhiguang_be/docs/API interface/openapi.json`、`自动生成_API接口总览.md` 与
  `zhiguang_fe/public/openapi.json`；**这三份文件由流水线生成，禁止手工编辑**。
- 页面入口、配置项与已知限制见 `zhiguang_be/docs/API interface/API文档页面说明.md`。
- 前端入口：顶部栏 `<>` 图标打开站内 `/developers/api`（`AppLayout` 左侧导航保留，iframe 嵌入
  `/swagger-ui/index.html?embed=1`）；顶部插头图标打开 `/developers`（CLI / MCP 开发者文档）。静态
  Swagger 文件 `/swagger-ui/index.html` 仍保留；文档页与快照不要放 `/api*` 下——会被 Vite 的
  `/api` 代理前缀吞掉。

### 3.2 模块说明：只写契约表达不了的内容

**禁止**在模块说明里重复：接口列表、请求体/响应体 JSON、逐字段含义表——这些 Swagger 里实时可查，抄一份必然漂移。

**必须**写：错误码矩阵（HTTP + code + 场景 + 前端建议处理）、限流/配额、状态机与时序、幂等与一致性窗口、服务端内部行为（如 GitHub issue 正文格式、label 映射）、配置项（Nacos / 环境变量）、2~3 个关键流程 curl、踩过的坑。

后端模板（`docs/API interface/模块说明_<模块>.md`）：

```markdown
# <模块> 模块说明

> 接口契约由注解自动生成，实时页面：Swagger UI `/swagger-ui/index.html`；原始契约：`docs/API interface/openapi.json`。
> 本文件只记录契约表达不了的内容：错误码、限流、状态机、服务端行为、配置项、示例与坑。

## 一、鉴权与限流
## 二、错误码
| HTTP | code | 触发场景 | 前端建议处理 |
## 三、状态机 / 时序
## 四、契约外的业务规则
## 五、服务端配置项
## 六、示例（curl）
## 七、注意事项与坑
## 变更记录
```

前端模板（`docs/API interface/模块说明_<模块>.md`）：

```markdown
# <模块> 模块说明（前端对接视角）

> 契约源头：Swagger UI `/swagger-ui/index.html` 与 `openapi.json`（由后端注解自动生成，不要手抄字段）。
> 本文件只记录前端怎么调、错了怎么提示、联调要注意什么。

## 一、调用入口
## 二、错误码 → UI 行为
## 三、提交前本地校验
## 四、时序、幂等与边界
## 五、联调坑
## 变更记录
```

按实际内容裁剪小节，没有内容的小节直接删掉，不要留空标题。

### 3.3 公共约定与快照

- 跨模块约定（鉴权头、统一错误体、分页、时间/ID 格式、幂等）：`zhiguang_be/docs/API interface/公共约定.md`。
- 错误响应体统一为 `{"code": "<错误码或状态码>", "message": "<提示>"}`（见 `GlobalExceptionHandler`）。
- 页面与入口说明：`zhiguang_be/docs/API interface/API文档页面说明.md`。

### 3.4 契约测试（静态四项，已进 PR 门禁、部署流水线、pre-push 与每日巡检）

新增/修改接口后，以下四项必须通过（`bash test/contract/run.sh`，秒级、无需启动后端）：

| 检查 | 工具 | 拦住什么 |
| --- | --- | --- |
| 规范质量 | Spectral | `oas3-schema` 非法（如 `(?i)` 正则）、缺 `operationId` / `tag` / `summary`、路径前缀违规 |
| 路由与 Swagger 注解对齐 | `test/contract/check_route_alignment.py` + `check_swagger_annotations.py` | 代码里有、契约里没有（文档没刷新）；契约里有、代码已删；Controller 缺 `@Tag`、映射方法缺 `@Operation`；源码 `tag` / `summary` / `description` 与快照不一致 |
| 生成类型 | `openapi-typescript` + `tsc` | `types/generated/openapi.d.ts` 过期；手写类型多字段 / 少字段（ExactKeys 断言） |
| 破坏性变更 | `oasdiff`（本地缺失时降级为内置比较器） | 删路径 / 删接口 / 新增必填参数 / 删字段 / 改类型 / 删枚举值 |

规则：

1. **字段校验一律走 Bean Validation**，不要写 `(?i)` 这类 Java 专属正则——它会原样写进 openapi.json，而 OpenAPI 要求 ECMA-262 正则。
2. 前端**不要手写请求体类型后直接发**：在 `zhiguang_fe/src/types/contract-conformance.ts` 加一行 `ExactKeys` 断言，多一个后端不认的字段就编译不过（2026-12 编辑资料「手机号」事故即此类）。
3. 一时无法消除的契约漂移，登记到 `test/contract/route-allowlist.json` 并写原因；恢复一致后脚本会提示删除。
4. **契约快照新鲜度是前提**：第 1/3/4 项测的是 `openapi.json`，没刷新就测的是旧数据；第 2 项中「源码注解完整性」不依赖快照，但「源码注解 ↔ 快照的 tag / summary / description 对比」同样需要快照先刷新，否则会报不一致。
5. 本地临时跳过：`SKIP_CONTRACT=1 git push`（不推荐，仅紧急用）。

### 3.5 什么变更该动哪一层

| 变更 | ① 注解 | ② 模块说明 | ③ ADR |
| --- | --- | --- | --- |
| 新增接口 / 改路由 / 改字段 | ✅ 必改 | 有新的错误码或时序才增量 | — |
| 改校验规则 | ✅ 用 Bean Validation，别写死在 Service | 规则有业务语义（默认值、空串语义、单位）时补一句 | — |
| 新增错误码 | ✅ 可选 `@ApiResponse` | ✅ 进错误码表 | — |
| 改跨接口流程 / 一致性 / 缓存策略 | — | ✅ 状态机与时序 | — |
| 引入新的架构取舍 | — | — | ✅ |

## 四、完成定义（DoD）

一个新模块/新接口算完成，必须同时满足：

1. 包结构符合第一节模板，命名符合第二节规则；
2. 分层干净：Controller 无业务逻辑、无跨层调用、无数据库对象泄露；
3. `mvn compile` 通过；
4. **契约完整**：所在 Controller 有 `@Tag`、每个映射方法有 `@Operation`，部署后 `/v3/api-docs` 能查到对应中文分组与说明（见 3.1）；漏标注解等于没写文档；
5. **知识增量**：涉及新错误码、新状态流转、新配置项或跨接口时序时，`模块说明_<模块>.md` 已补对应小节（见 3.2）；纯字段调整不用动模块说明；
6. **取舍留痕**：有架构层面的取舍时，`docs/architecture design/` 下补一份决策记录（见 3.5）。
7. **契约测试通过**：`bash test/contract/run.sh` 四项全绿（Spectral / 路由与 Swagger 注解 / 生成类型 / 破坏性变更，见 3.4）。
8. **README 不因本次改动失准**：新增/重命名后端模块时，同步在 `.github/scripts/docs/readme-notes.json` 的 `backendModules` 里补一句职责说明；新增 `@Tag` 分组、前端路由、workflow、脚本目录同理。README 的表格会自动重算，但「一句话说明」需要人给。
9. **前端 UI 改动对照产品设计规范自检**：按 `zhiguang_fe/docs/产品设计/README.md` 找到本次改动对应的规范并逐项核对；提交 / PR 说明写明本次对照的规范与关键取舍（见第二节第 10 条）。
10. **MCP 服务与 CLI 工具登记**：新增或下线 MCP Worker / CLI 工具时，同步在 `zhiguang_fe/src/data/mcpServices.ts` / `zhiguang_fe/src/data/cliTools.ts` 登记或移除条目（站点 `/mcp`、`/cli`），并更新对应 Worker / CLI 的 `README.md`。

## 五、两份 README 的分工

仓库里有三份面向不同读者的说明文件，**不要互相抄**：

| 文件 | 读者 | 内容 |
| --- | --- | --- |
| `README.md` | 人（新读者、外部访客） | 这是什么项目、能干什么、技术栈、怎么跑起来、目录导览 |
| `AGENT_README.md` | AI 编码代理、自动化流水线 | 代码在哪、改哪里、怎么验证、什么不能碰、核心链路速查 |
| `AGENTS.md`（本文件） | 开发时的 AI | 包结构模板、命名规则、接口文档分层、完成定义 |
| `docs/ci-cd-runbook.md` | 被流水线红灯挡住的人 | 定位顺序、已修故障的现象/根因/修法、发布前自检、无 SSH 排障通道 |

`README.md` 内含受管区块，规则如下：

- `<!-- AUTO:xxx -->` 与 `<!-- /AUTO:xxx -->` 之间由 `Docs · README` 流水线从代码生成，**禁止手工编辑**。改了会被 `node .github/scripts/docs/readme-agent.mjs --check` 判为不一致。
- `<!-- AI:xxx -->` 之间是 AI 维护的叙述，可以改，但提交前建议跑一次 `--check`。
- 标记之外的正文是人工内容，流水线永远不碰。

新增后端包、`@Tag`、前端路由、workflow 或脚本目录后，跑一次 `node .github/scripts/docs/readme-agent.mjs --dry-run` 看 README 会怎么变；有变化就等流水线（每周一）或本地跑一次同步。

## 六、CI/CD 红灯怎么查

流水线红了，**先读 [`docs/ci-cd-runbook.md`](zhiguang_be/docs/CICD/ci-cd-runbook.md)**，不要从零翻日志。

那份手册记录的是实际踩过并修好的故障，包含：定位顺序（先判断卡在哪一层，再读那一个 job）、每类故障的现象/根因/修法、发布前自检清单、以及服务器无 SSH 时的排障通道。

以下几条是从故障里总结的、容易反复踩的：

1. **`paths-ignore` 命中就不触发。** push 成功但找不到 run 时，先对比这次改了哪些文件。
2. **`concurrency` 串行，一个卡死的 job 会堵住后续所有部署。** 每个 job 都要有 `timeout-minutes`，长步骤再加 `timeout` 命令；`timeout-minutes: 360` 等于没有保护。
3. **探测要和实际执行用同一个协议。** 用 curl 探镜像可用、实际 git fetch 卡死，是同一类错误。
4. **`checkout` 之前的步骤读不到仓库文件。** 需要在这类步骤里跑的逻辑必须内联，不能调用 `.github/scripts/*.sh`。
5. **环境变量有四道关**：`.env` → compose `environment` → `secrets` → 容器。部署脚本若用 `COMPOSE_DISABLE_ENV_FILE=1`，compose 只转发它显式列出的变量。
6. **`git push` 成功不代表内容正确。** 提交后用 `git show --stat HEAD` 和 `git show HEAD:<path>` 验证，必要时查远端文件内容。
7. **gate 红了先分类**：真 REJECT（读理由）、上游 502（重跑）、gate 自身故障（修 gate）。不要为了让 gate 通过而回退真实修复。
8. **bot 提交带 `[skip ci]` 时，它自己就是最后一道检查。** 派生文件（如 `openapi.d.ts` 之于 `openapi.json`）必须与源文件出自同一次提交，否则 main 会带着脏状态挡住下一个无关 push（见 runbook 2.9）。

改流水线时的额外要求：改完先本地验证 YAML 能解析（`python -c "import yaml; yaml.safe_load(open(...))"`），并在推送后确认远端内容确实是新版。

## 七、CI/CD 成功部署后的复盘与优化

**只有 `main` 上的 `CI/CD · 知光部署（Zhiguang Deploy）` 全绿（conclusion=success）后，才做性能复盘与优化；部署失败时只处理失败**（AI · 失败分诊 / AI · 自动修复），不要在失败状态上叠加性能改动。

- **记录成功部署**：`AI · 部署复盘（CD Reflect）` 在成功部署后读取本次 run 的 job/step 耗时、最慢步骤与最近成功趋势，写入汇总 issue「[CD Reflect] CI/CD 成功部署记录与优化复盘」，并附 AI 优化建议；它不修改代码、不直接开 PR。
- **先量后改**：用 GitHub Actions API 对比前后成功 run 的总耗时与最慢步骤（run ID + 证据），至少看 2~3 次成功样本；不要凭感觉、不要拿失败/异常 run 当基线。
- **优化顺序**：action/依赖下载 → 跨 runner 搬运/传输 → 无谓串行 → runner 排队 → 启动/测试本身；缓存必须用 lock 文件或源码 tree 哈希做失效校验，禁止缓存密钥、盲删 git 锁或绕过质量闸门。
- **红线**：不得跳过或削弱 AI 审批、契约测试、E2E、UI 回归、安全扫描；不得自动直推 main。任何性能改动走分支/PR，必须通过完整部署验证。
- 当前基线与已知瓶颈记录在 [`docs/ci-cd-runbook.md`](zhiguang_be/docs/CICD/ci-cd-runbook.md) 第六节；数字会变，以最近成功 run 为准。
