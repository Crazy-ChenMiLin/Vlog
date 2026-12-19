# 测试目录

按**业务板块**组织，每个板块下分 `backend/`（后端测试）与 `e2e/`（前端链路测试）。

```text
test/
├── auth/                  # 登录 / OAuth / 令牌 / 未登录守卫
│   ├── backend/           # Java：单元 + 集成 + 冒烟
│   └── e2e/               # Playwright
├── detail/                # 知文详情页 + 问答面板
├── feed/                  # 首页信息流
├── search/                # 搜索
├── create/                # 创作页（待补）
├── market/                # 订单 / 一次性购买
├── sale-application/      # 商品上架申请（待补）
├── comment/               # 评论（待补）
├── ai/                    # RAG / LLM 相关（仅 backend）
├── benchmark/             # RAG 评测（仅 backend）
├── platform/              # 缓存 / 限流 / 存储等基础设施（仅 backend）
└── contract/              # 契约测试（静态四项，不启后端）
```

## 前端单元测试（`zhiguang_fe/src/__tests__/<板块>/`）

- 用 Vitest + Testing Library，配置在前端工程的 `vitest.config.ts`
- 放在前端工程内部（而不是 `test/` 下），因为 Node 模块解析要求用例能沿目录向上找到 `react`、`react-router-dom` 等依赖
- 现有 6 个用例：`auth/RequireAuth`（跳转/渲染/加载态）、`detail/LikeFavBar`（点赞乐观更新、失败回滚、收藏切换）

```bash
cd zhiguang_fe
npm run test:unit
```

## 后端测试（`test/<板块>/backend/`）

- 目录内按 Java 包名组织，例如 `test/auth/backend/com/tongji/auth/AuthServiceTest.java`
- `zhiguang_be/pom.xml` 通过 `build-helper-maven-plugin` 把这些目录注册为**额外的 test source root**，Maven 命令不变：

```bash
cd zhiguang_be
mvn -B test                                  # 全部用例
mvn -B -Dtest=MarketServiceTest test         # 单个类
mvn -B -Dtest='com.tongji.auth.*Test' test   # 单个模块
```

- 现有 36 个类 / 106 个用例，默认只跑 `unit` 层（纯逻辑 + Mock），耗时约 1.5 分钟
- 分层标签：
  - `@Tag("unit")` 纯单元，CI 默认跑
  - `@Tag("integration")` 需要真库，默认跳过
  - `@Tag("pipeline")` 业务全链路，由专门的 pipeline job 跑

```bash
mvn test                                   # 只跑 unit（pom 默认排除 pipeline,integration）
mvn test -Dtest.excludedGroups=            # 全部（含集成，需要测试库）
mvn test -Dtest.excludedGroups= -Dgroups=pipeline   # 只跑业务全链路
```

## E2E 测试（`test/<板块>/e2e/`）

- Playwright，配置和工具链都在**本目录**：`test/playwright.config.ts`（`testDir` 为 `./`，只收集 `**/e2e/**/*.spec.ts`）+ `test/package.json`（`@playwright/test`）
- 跑 E2E 前需要在本目录 `npm ci` 安装依赖

```bash
# 1. 起前端（/api 代理到 VITE_DEV_PROXY_TARGET，默认 100.83.242.114:18080）
cd zhiguang_fe && npm run dev -- --port 4173 --strictPort

# 2. 跑测试
cd ../test           # 测试目录
npm ci
npx playwright install chromium
BASE_URL=http://127.0.0.1:4173 npx playwright test
```

现有用例覆盖：登录页渠道与按钮尺寸、未登录守卫、首页 feed、搜索、详情页问答面板。

## 契约测试（`test/contract/`）

前三类（单元 / 集成 / E2E）都要跑代码或浏览器，唯独**契约**可以纯静态、秒级完成，专门拦
「代码、文档、前端类型三者不一致」——这类问题上面三类都天然漏掉（单元测试把 HTTP 层 mock 掉、
E2E 常把 `/api/v1/**` 全 mock 且与后端同源）。

```bash
bash test/contract/run.sh              # 全量四项（首次需 cd test/contract && npm install）
bash test/contract/run.sh --baseline-ref origin/main
SKIP_CONTRACT=1 git push               # 紧急跳过（不推荐）
```

| # | 检查 | 工具 | 拦住什么 |
| --- | --- | --- | --- |
| 1 | 规范质量 | Spectral | `oas3-schema` 非法、缺 `operationId`/`tag`/`summary`、路径前缀违规 |
| 2 | 路由与 Swagger 注解对齐 | `check_route_alignment.py` + `check_swagger_annotations.py` | 代码有、契约没有；契约有、代码已删；缺 `@Tag`/`@Operation` 或注解与快照不一致 |
| 3 | 生成类型 | `openapi-typescript` + `tsc` | 生成物过期；前端手写类型多字段/少字段 |
| 4 | 破坏性变更 | `oasdiff`（本地缺失降级内置比较器） | 删接口/新增必填参数/删字段/改类型 |

细则、真实战果与边界见 `test/contract/README.md`。回归用例（服务层）与端到端（Playwright）仍分别放在
各板块 `backend/` 与 `e2e/` 下，三者是互补关系。

## push 前的本地门禁

```bash
git config core.hooksPath .githooks   # 启用 .githooks（一次性）
```

启用后每次 `git push` 依次执行：

1. 契约测试（`bash test/contract/run.sh`，Spectral + 路由与 Swagger 注解 + 类型 + 破坏性变更）
2. 前端类型检查（`npm run lint`）
3. 前端编译打包（`npm run build`，tsc + vite build）
4. 前端单元测试（`npm run test:unit`）
5. 后端编译打包 + 全量测试（`mvn package` + 汇总）

任一失败则拒绝推送；临时跳过用 `git push --no-verify`。

## CI

`.github/workflows/cd-deploy.yml`：

```text
test（全量跑完再判定，失败不部署）
  ├─ 后端测试（docker maven 镜像，报告按包名汇总）
  └─ 前端 typecheck + build + Vitest 单测（全部跑完再判定）
deploy（needs: test）
```

后续计划：`zhiguang_test` 独立测试库 + 集成测试（需要真 DB 的用例放在对应板块的 `backend/` 下，用 `@Tag("integration")` 区分）。

## 测试体系决策记录

> 2026-12-08 与项目所有者确认，按「先完善覆盖、再优化速度」的原则排序。

### 已同意，执行中

- **测试分层打 tag**：不同层用 JUnit `@Tag` 区分，CI 按 tag 分 job 跑
  - `unit`：纯逻辑，Mock 掉 DB/HTTP，秒级
  - `integration`：需要真库（MySQL/Redis）的用例
  - `pipeline`：业务全链路（当前 `TradeFullPipelineTest`），同时属于 `integration`

### 待定，暂不做

- **测试库隔离**（每套件一个库 / 每次重建）：属于优化层，不影响主流程；出现脏数据互相干扰时再做
- **CI 强制集成测试守卫**（`REQUIRE_INTEGRATION`）：现有 pipeline job 已经覆盖，暂不额外加

### 已识别、尚未开始

- ~~**契约测试**：当前没有~~ → **2026-12-13 已落地**（`test/contract/`，Spectral + 路由对齐 + 生成类型 + 破坏性变更，已进本地 pre-push 与部署流水线 `cd-deploy.yml` 的 `contract` job）。历史事故：E2E 里 `/api/v1/comments` 的 mock 形状与后端不一致导致白屏——这类问题现在由「路由/类型两类静态检查」兜住。
  候选方案：OpenAPI 快照（springdoc 导出 + CI diff）+ 前端 `openapi-typescript` 生成类型。
- **性能测试**：当前只有 RAG 质量评测（benchmark），没有性能基线。
  候选：JMH 微基准 + k6 压测关键接口 + Lighthouse CI，先进基线不进 CI 门禁。
