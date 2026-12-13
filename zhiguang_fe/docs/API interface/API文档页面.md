# 前端：API 接口文档入口

- 契约源头：`zhiguang_be/docs/API interface/API文档页面说明.md` 与后端运行中的 `GET /v3/api-docs`（内容冲突以后端为准）。

## 入口形式（只有一个入口，不另做页面）

站点**顶部栏**（`MainHeader`）在 GitHub / 反馈两个胶囊旁边放一个 `<>` 图标，点击在新标签页打开
`/swagger-ui/index.html`。也就是说：**复用 Swagger UI 本体，不新开 React 页面、不复刻一套 UI**。

| 位置 | 说明 |
| --- | --- |
| 顶部入口图标 | `src/components/layout/MainHeader.tsx`（`<a href="/swagger-ui/index.html" target="_blank">`，图标 `ApiIcon`） |
| Swagger UI 页 | `public/swagger-ui/index.html`，纯静态、不经过 React 路由 |
| 契约快照 | `public/openapi.json`，由 `Docs · API` 流水线同步 |

> 曾经有过 `/docs/api` 页面（站点外壳 + iframe 内嵌）与侧边栏「开发者」分组，已按“只留顶部图标”的要求移除，不要再加回来。

## 实现要点

1. **静态资产本地化**：`public/swagger-ui/` 下的 `swagger-ui.css`、`swagger-ui-bundle.js`、`swagger-ui-standalone-preset.js`、favicon、oauth2-redirect 来自 `org.webjars:swagger-ui:5.10.3`（与 springdoc 2.3.0 依赖的版本一致），不依赖 CDN，国内网络也能秒开。
2. **顶栏用站点风格**：`swagger-ui/index.html` 隐藏 Swagger 默认黑色 topbar，换成米色自定义头部（标题 + 登录态提示 + 原始 JSON + 返回知光）。
3. **服务地址**：页面会把契约里的 `servers` 覆盖为「当前站点 origin」，因此 Try it out 请求打到 `/api/v1/...`，与 `apiClient` 一样走同源反向代理（dev 走 Vite proxy，生产走站点反代）。
4. **令牌自动注入**：读取 `localStorage["zhiguang_auth_tokens"].accessToken`，通过 `requestInterceptor` 附加 `Authorization: Bearer ...`，并对 `bearerAuth` 调用 `preauthorizeApiKey`，登录态下锁标显示为已授权。
5. **状态提示**：顶栏胶囊显示「已识别站点登录态，自动附带 Bearer 令牌」或「未检测到登录态（匿名调用）」；契约加载失败时渲染中文错误卡片并给出实际请求地址。

## 参数

| 参数 | 作用 |
| --- | --- |
| `?spec=<url>` | 指定其它 OpenAPI 契约地址（默认 `/openapi.json`） |
| `?server=<url>` | 覆盖服务地址（默认当前 origin） |

## 联调注意

1. **不要把快照放在 `/api-docs/` 下**：Vite 的 `/api` 代理前缀会把 `/api-docs/*` 一并转发到后端（表现为超时/404），所以快照使用站点根路径 `/openapi.json`。
2. **不要用 `<Link>` 打开静态页**：`/swagger-ui/index.html` 不是 React 路由，必须用原生 `<a href>`，否则会被 SPA 的 `*` 兜底重定向回首页。
3. **快照有延迟**：后端部署后需等 `Docs · API` 流水线下一次运行（每日 04:00 北京时间，或手动 Run workflow）才会更新；不要以为页面没变就是注解没生效。
4. **TypeScript 类型未从契约生成**：`src/types/*.ts` 仍是手写，后续可接 `openapi-generator` 消除手抄漂移。

## 构建与验证

```bash
cd zhiguang_fe
node node_modules/typescript/bin/tsc --noEmit   # 类型检查
node node_modules/vite/bin/vite.js build        # public/ 下的 swagger-ui 与 openapi.json 会被复制进 dist/
```

`dist/` 中应包含 `openapi.json` 与 `swagger-ui/index.html`；若缺失，说明 `public/` 资源没有被正确复制。
