# E2E 冒烟测试（Playwright）

只读用例，覆盖核心路径，不写库、不下单、不登录真实账号。

## 用例

| 文件 | 覆盖 |
|---|---|
| `tests/smoke.spec.ts` | 首页 feed 加载、登录页四种第三方方式、未登录访问 `/create` 跳登录、搜索出结果、详情页问答面板 |

## 本地跑

```bash
# 1. 起前端（默认把 /api 代理到 100.83.242.114:18080，可在同一网络下直接连生产后端）
cd zhiguang_fe/zhiguang_fe-main
npm ci
npm run dev -- --port 4173 --strictPort

# 2. 另开终端
cd e2e
npm install
npx playwright install chromium
BASE_URL=http://127.0.0.1:4173 npx playwright test

# 只看报告
npx playwright show-report
```

## 在 CI 里

`.github/workflows/ci.yml` 的 `e2e` job：

- 跑在自托管 runner 上，`VITE_DEV_PROXY_TARGET` 默认指向本机后端 `http://127.0.0.1:18080`
- 只在 push 到 `main` 或手动 `workflow_dispatch` 时执行（PR 不跑，省时间）
- 可用仓库变量覆盖：`E2E_API_TARGET`、`E2E_BASE_URL`

## 后续可加

- 登录态用例（需要测试账号，走 `storageState` 复用 cookie）
- 点赞/收藏交互断言（需写库，建议放独立测试环境）
- 视觉回归（`toHaveScreenshot`）
