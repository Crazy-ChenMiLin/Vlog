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
└── platform/              # 缓存 / 限流 / 存储等基础设施（仅 backend）
```

## 前端单元测试（`zhiguang_fe/zhiguang_fe-main/src/__tests__/<板块>/`）

- 用 Vitest + Testing Library，配置在前端工程的 `vitest.config.ts`
- 放在前端工程内部（而不是 `test/` 下），因为 Node 模块解析要求用例能沿目录向上找到 `react`、`react-router-dom` 等依赖
- 现有 6 个用例：`auth/RequireAuth`（跳转/渲染/加载态）、`detail/LikeFavBar`（点赞乐观更新、失败回滚、收藏切换）

```bash
cd zhiguang_fe/zhiguang_fe-main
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

- 现有 33 个类 / 94 个用例，全部不依赖数据库（纯单元 + Mock），耗时约 1.5 分钟

## E2E 测试（`test/<板块>/e2e/`）

- Playwright，配置在仓库根目录 `playwright.config.ts`，`testDir` 指向 `./test`，只收集 `**/e2e/**/*.spec.ts`
- 工具链在仓库根 `package.json`（`@playwright/test`），这样跨板块用例都能解析到依赖

```bash
# 1. 起前端（/api 代理到 VITE_DEV_PROXY_TARGET，默认 100.83.242.114:18080）
cd zhiguang_fe/zhiguang_fe-main && npm run dev -- --port 4173 --strictPort

# 2. 跑测试
cd ../..            # 仓库根
npm ci
npx playwright install chromium
BASE_URL=http://127.0.0.1:4173 npx playwright test
```

现有用例覆盖：登录页渠道与按钮尺寸、未登录守卫、首页 feed、搜索、详情页问答面板。

## push 前的本地门禁

```bash
bash scripts/setup-hooks.sh     # 启用 .githooks（一次性）
```

启用后每次 `git push` 依次执行：

1. 前端类型检查（`npm run lint`）
2. 前端单元测试（`npm run test:unit`）
3. 后端全量测试（`mvn test` + 汇总）

任一失败则拒绝推送；临时跳过用 `git push --no-verify`。

## CI

`.github/workflows/deploy-zhiguang.yml`：

```text
test（全量跑完再判定，失败不部署）
  ├─ 后端测试（docker maven 镜像，报告按包名汇总）
  └─ 前端 typecheck + build + Vitest 单测（全部跑完再判定）
deploy（needs: test）
```

后续计划：`zhiguang_test` 独立测试库 + 集成测试（需要真 DB 的用例放在对应板块的 `backend/` 下，用 `@Tag("integration")` 区分）。
