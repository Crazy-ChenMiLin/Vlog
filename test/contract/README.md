# 静态契约测试（contract）

四项**纯静态**检查（后续会加「动态契约」，见文末路线），不启动后端、不连数据库，秒级完成。本地 pre-push 与 CI（PR 门禁 `ci-pr-gate.yml`、部署流水线 `cd-deploy.yml` 的 `contract` job、每日文档流水线、每日 Swagger 注解巡检）共用同一套脚本，避免多处行为不一致。

```bash
cd test/contract && npm install     # 首次
bash test/contract/run.sh           # 全量跑（Windows 用 git bash）
```

| # | 检查 | 工具 | 管什么 | 抓不到什么 |
|---|---|---|---|---|
| 1 | 规范质量 | Spectral（`@stoplight/spectral-cli`） | `oas3-schema` 合法性、`operationId` 唯一、tag/summary 必填、路径前缀约定、正则是否 ECMA-262 合法 | 业务语义对不对 |
| 2 | 路由与 Swagger 注解对齐 | `check_route_alignment.py` + `check_swagger_annotations.py`（自研，无依赖） | Controller 注解 ↔ `openapi.json` paths 双向一致；每个 Controller 有 `@Tag`、每个映射方法有 `@Operation`，且源码 tag / summary / description 与快照一致 | 字段级漂移；运行后才装配的路径 |
| 3 | 生成类型 | `openapi-typescript` + 前端 `tsc` | ① `zhiguang_fe/src/types/generated/openapi.d.ts` 是否是最新生成物 ② 手写类型与契约字段完全一致（`contract-conformance.ts` 的 ExactKeys 断言） | 运行时取值 |
| 4 | 破坏性变更 | `oasdiff`（CI 用官方二进制；本地无二进制时用内置精简比较器） | 删路径/删接口/新增必填参数/删字段/改类型/删枚举值/删响应字段 | 语义破坏（如把字段含义改了） |

> 以上四项是**纯静态**的。运行时那一层见下面「第五项」。
>
> 其中第 2 项拆成两个脚本：`check_route_alignment.py` 管「源码路由 ↔ 契约 paths」，`check_swagger_annotations.py` 管「`@Tag` / `@Operation` 是否写全、summary 是否超长、源码 tag/summary/description 是否与快照一致」。两者都在 `run.sh` 里执行。
>
> 另外有独立的每日巡检 workflow `contract-annotations.yml`（`Contract / API · Swagger 注解与文档巡检`，北京时间 04:30），只跑这两个脚本，用于发现文档流水线之外的源码注解漂移。

## 运行时模糊测试（第 5 项，可选）

```bash
# 需要后端已在本地起着（cd zhiguang_be && docker compose up -d）
# 并安装：python -m pip install 'schemathesis==4.35.3'
bash test/contract/fuzz.sh            # 非阻断，只提示
bash test/contract/fuzz.sh --strict   # 有 failure 返回 1
```

拿 `openapi.json` 生成大量边界值发**真请求**，只查「接口有没有被打成 5xx」。默认白名单（`FUZZ_PATHS`）只含公开、GET、无副作用的接口：`comments` / `search` / `search/suggest` / `know-posts-bot/feed` / `know-posts-bot/channels` / `knowposts/feed`；并且 `--exclude-method` 兜底，不会打到 POST/PATCH/DELETE。**不要**把下单、`/feedback/issues`、RAG 流式接口加进白名单——它们会写数据或烧额度。

- 本地：`pre-push` 会调它，后端没起就自动跳过（不卡 push）。
- CI：`cd-deploy.yml` 的 `api-fuzz` job，在 `CD / Verify` 之后跑刚发布的 build，当前 `continue-on-error: true` 只报告不阻断；稳定后删掉这一行即变成门禁。
- 报告：`.tmp/api-fuzz/{junit.xml,html/index.html,run.log}`。

## 为什么需要「契约测试」而不是只写单元测试

- 单元测试把 HTTP 层 mock 掉了 → 路由写错、字段多传都测不出来；
- E2E 常常把 `/api/v1/**` 全部 mock 掉，且与后端同源 → 跨域/预检问题测不出来；
- 契约测试直接拿 **openapi.json** 当唯一事实来源，检查「代码、文档、前端类型」三者是否一致。

## 真实战果（2026-12-13 接入当天）

1. **Spectral** 抓到 `ProfilePatchRequest.gender` 的 `(?i)MALE|FEMALE|...`：Java 正则支持 `(?i)`，但写进 OpenAPI 后不是合法 ECMA-262，`oas3-schema` 直接报错，代码生成器也可能失败。已改成大小写等价类。
2. **路由对齐** 抓到 3 条代码里有、契约里没有的接口（`/api/v1/market/notice-reads/{page,status,read}`）——快照是从旧的 dev 实例抓的，代码已前进。已登记在 `test/contract/route-allowlist.json`，等下次部署后由流水线补齐并删除豁免。
3. **类型断言** 复现了「编辑资料保存失败」的根因：前端 `ProfileUpdateRequest` 多出 `phone`，后端 `ProfilePatchRequest` 没有该字段。把 `phone` 加回去，`tsc` 立刻报 `Type 'false' does not satisfy the constraint 'true'`。

## 豁免清单

`test/contract/route-allowlist.json`：一时无法消除的已知漂移。**每条必须写原因**；当代码与契约重新一致后，脚本会提示该条目已失效，请删除，避免清单腐烂。

## 破坏性变更的正确使用姿势

- **部署流水线**（`cd-deploy.yml` 的 `contract` job）：push 到 main 时跑，baseline 取 `HEAD~1`，
  与 `pipeline-*`、`cd-*` job 并行/前置，失败即阻断部署。
- **本地 pre-push**：baseline 优先取 `origin/main`（更能发现破坏性变更），退回 `HEAD`。
  ⚠️ 前提是 `openapi.json` 已刷新（否则比对的是同一份旧快照，等于没比）。
- **每日文档流水线**（推荐主战场）：那边的 `openapi.json` 是**从运行中的后端新抓的**，baseline 取仓库上次提交的版本，最能反映真实变化。
- 判定为「有意变更」时：升级 `info.version`、在 PR 描述写清影响面、确认前端已适配。

## 已知边界

1. **契约新鲜度是整条链路的前提**：快照没刷新，1/3/4 三项测的都是旧数据。2 号检查里的「源码注解完整性」不依赖快照；但「源码注解 ↔ 快照的 tag / summary / description 对比」仍需要快照先刷新，否则会报不一致（这是有意的，提醒去跑 Docs · API）。
2. **oasdiff 本地可能缺失**：`npm i oasdiff` 拿到的是同名占位包（`0.0.1-security`），**不是**该工具；官方是 Go 二进制（GitHub releases）或 `tufin/oasdiff` 镜像。本地缺失时脚本自动降级为内置比较器并明确提示。
3. **openapi-typescript 只覆盖已握手写类型的接口**：目前只接了 `ProfileUpdateRequest`。新接口请照 `zhiguang_fe/src/types/contract-conformance.ts` 里的写法加一行断言。
4. **不覆盖运行时行为**：CORS 预检、鉴权、参数校验的实测在 `zhiguang_be/scripts/ci/api_smoke.py`（每日文档流水线里跑），两者互补。

## 后续路线：动态契约（尚未接入）

静态四项只回答「文档、代码、前端类型是否一致」，**答不了「接口真的能用吗」**。动态部分建议单独一个 job：

| 项 | 内容 |
| --- | --- |
| 内容 | ① 逐个操作真发请求（路由/方法/鉴权/参数校验）② 带真实 `Origin` 的 CORS 预检 ③ 缺参/空体必须回 4xx |
| 脚本 | `zhiguang_be/scripts/ci/api_smoke.py`（已存在，`--cors-origin` + `--negative` + `--fail-on route,cors,neg`） |
| Runner | **必须 self-hosted**：要访问内网后端，GitHub 托管 Runner 到不了 |
| 位置 | `cd-deploy.yml` 里已留注释占位 `contract-dynamic`，取消注释并把 `pipeline-backend` 的 `needs` 补上即可 |
| 目前在哪跑 | `docs-api.yml`（每日一次，self-hosted，抓完新契约后立刻跑） |

选型结论：**静态跑 GitHub 托管 Runner（ubuntu-latest），动态跑 self-hosted**——静态不需要内网、秒级、还能从 github.com 直连下载 oasdiff；动态必须在内网，且会占用后端实例。
