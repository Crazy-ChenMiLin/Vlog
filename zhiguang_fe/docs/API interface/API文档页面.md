# 前端：API 接口文档与 CLI / MCP 开发者文档入口

- API 契约源头：`zhiguang_be/docs/API interface/API文档页面说明.md` 与后端运行中的 `GET /v3/api-docs`（内容冲突以后端为准）。
- MCP 工具源头：独立仓库 `Crazy-ChenMiLin/mcp` 的 `zhiguang-mcp/`（Cloudflare Worker，工具目录由 `openapi.json` 生成），站点文档页：`/developers`。
- CLI 文档源头：`zhiguang_cli`（npm 包 `zhiguang-cli`，命令 `zg`），与 MCP 共用 `/developers` 页面。
- 两个文档页都放在站点 `AppLayout` 内，左侧导航保持常驻；不要用独立静态页替换整个站点外壳。

## 入口形式

站点顶部栏提供两个互补的文档入口，都在站内 SPA 中打开：

| 入口 | 位置 | 说明 |
| --- | --- | --- |
| API 接口文档 | 顶部栏 `<>` 图标 → `/developers/api` | 站内 React 页面，右侧以 iframe 嵌入 Swagger UI（`/swagger-ui/index.html?embed=1`）；左侧导航保留，右侧独立滚动 |
| CLI / MCP 开发者文档 | 顶部栏插头图标（`McpIcon`）→ `/developers` | 站内 React 页面：CLI 安装/登录/发布命令 + MCP 接入方式、鉴权、工具目录与调用示例 |

- Swagger UI 静态页 `/swagger-ui/index.html` 仍可独立访问（保留 `?spec=`、`?server=` 参数），其顶栏有「CLI / MCP 文档」链接到 `/developers`；以 `?embed=1` 打开时隐藏自身顶栏、背景透明，由站内外壳提供导航。
- 旧路由 `/docs/api` 曾因与 Vite `/api` 代理前缀冲突而废弃；现统一使用 `/developers/api`，不要放在 `/api*` 路径下。
- 旧的「只留顶部图标、不另做页面」约定已被新需求取代：文档需要留在站点外壳内，左侧导航不应消失；当前仍不新增侧边栏「开发者」分组。

## API 接口文档（`/developers/api`）

- 页面：`src/pages/ApiDocsPage.tsx`、`src/pages/ApiDocsPage.module.css`；路由在 `src/App.tsx`（公开访问）。
- 页面结构：`AppLayout` + `MainHeader`（标题「API 接口文档」+ `AuthStatus`）；工具栏显示登录态（`useAuth().tokens`）与「原始 JSON」「CLI / MCP 开发者文档」入口；主体为 iframe。
- iframe：`src="/swagger-ui/index.html?embed=1"`，`title="知光 API 接口文档（Swagger UI）"`。父页面按视口高度与 iframe 顶部位置计算固定高度（最小 520px，移动端预留底部导航空间），窗口 resize / orientationchange 时重算；右侧内容在 iframe 内独立滚动，左侧导航保持不动。不要按内容高度撑开 iframe：Swagger 的 Authorize 弹层是 iframe 内的 fixed 元素，iframe 过高会把弹层居中到视口之外。
- Swagger UI 静态页（`public/swagger-ui/index.html`）负责实际的 OpenAPI 渲染：
  1. 静态资产本地化：`swagger-ui.css`、`swagger-ui-bundle.js`、`swagger-ui-standalone-preset.js`、favicon、oauth2-redirect 来自 `org.webjars:swagger-ui:5.10.3`（与 springdoc 2.3.0 依赖版本一致），不依赖 CDN。
  2. `embed=1` 模式：给 `<html>` 加 `zg-embed` 类，隐藏 `.zg-bar`、背景透明、顶部间距缩小。
  3. 服务地址：把契约 `servers` 覆盖为当前站点 origin；Try it out 请求打到 `/api/v1/...`，与 `apiClient` 一样走同源反向代理。
  4. 令牌自动注入：读取 `localStorage["zhiguang_auth_tokens"].accessToken`，通过 `requestInterceptor` 附带 `Authorization: Bearer ...`，并对 `bearerAuth` 调用 `preauthorizeApiKey`。
  5. 契约加载失败时渲染中文错误卡片；独立打开时顶栏显示登录态与「原始 JSON」。
- 参数：`?spec=<url>` 指定其它契约地址；`?server=<url>` 覆盖服务地址（默认当前 origin）。

## CLI / MCP 开发者文档（`/developers`）

- 页面：`src/pages/DeveloperDocsPage.tsx`、`src/pages/DeveloperDocsPage.module.css`；路由在 `src/App.tsx`（公开访问）。
- 入口：顶部栏 `src/components/layout/HeaderActions.tsx` 的插头图标（`McpIcon`，定义在 `src/components/icons/Icon.tsx`），`aria-label="打开开发者文档（CLI / MCP）"`。
- Hero 区并排展示两种接入方式：CLI 安装命令 `npm install -g zhiguang-cli`（复制按钮 + 跳转本页 CLI 小节）与 MCP 端点 `https://mcp.chenmilin.xyz/mcp`（复制按钮 + 跳转快速开始）；右侧显示 MCP 服务在线状态与工具数。
- CLI 内容（目录中 `CLI` 分组）：
  - 安装与登录：npm 安装、`zg login` / 验证码登录、登录态文件 `~/.zhiguang/tokens.json` 与自动刷新；
  - 发布文章：Markdown 示例、`--dry-run`、正式发布命令、发布选项表；
  - 常用命令：`login` / `send-code` / `logout` / `whoami` / `publish` / `detail` / `mine`，以及 `ZG_TOKEN`、`ZG_PASSWORD`、`ZG_API_BASE` 等脚本用环境变量提示。
- MCP 内容（目录中 `MCP` 分组）：
  - MCP 端点 `https://mcp.chenmilin.xyz/mcp`、Streamable HTTP 客户端配置、`/health` 健康检查；
  - 鉴权：公开工具免登录；需要登录时用 `Authorization: Bearer <accessToken>` 或单次 `arguments.accessToken`（后者优先）；`accessToken` 默认 15 分钟、`refreshToken` 默认 7 天；
  - 7 个精选只读工具表，全量接口工具的 `{ path, query, body, accessToken }` 参数约定，排除项与非 JSON body 限制；
  - JSON-RPC `tools/list` / `tools/call` 的 curl 示例、协议与限制；
  - 与 API 接口文档（`/developers/api`）、`/openapi.json`、CLI npm 包、CLI README、MCP 源码、健康检查的互链。
- 在线状态：页面加载时请求 `https://mcp.chenmilin.xyz/health`，显示服务在线状态与当前工具数；请求失败时降级为「服务状态暂时不可用」，不阻塞文档展示。
- 内容维护：CLI 命令/选项变化时同步 `zhiguang_cli/README.md`；MCP 工具清单、协议限制与鉴权行为变化时同步 `Crazy-ChenMiLin/mcp` 仓库 `zhiguang-mcp/README.md` 与本页文案。
- 测试：`src/__tests__/docs/DeveloperDocsPage.test.tsx`；API 文档页测试 `src/__tests__/docs/ApiDocsPage.test.tsx`；顶部入口在 `src/__tests__/layout/AppLayoutHeaderActions.test.tsx` 中断言。

## 联调注意

1. **不要把快照或文档页放在 `/api*` 路径下**：Vite 的 `/api` 代理前缀会转发 `/api*`，所以契约快照使用站点根路径 `/openapi.json`，文档页使用 `/developers` 与 `/developers/api`。
2. **站内文档用 `<Link>`；静态 Swagger 页本身不是 React 路由**：直接链接到 `/swagger-ui/index.html` 时必须用原生 `<a>`，否则会被 SPA 的 `*` 兜底重定向回首页。
3. **快照有延迟**：后端部署后需等 `Docs · API` 流水线下一次运行（每日 04:00 北京时间，或手动 Run workflow）才会更新；不要以为页面没变就是注解没生效。
4. **TypeScript 类型未从契约生成**：`src/types/*.ts` 仍是手写，后续可接 `openapi-generator` 消除手抄漂移。

## 构建与验证

```bash
cd zhiguang_fe
node node_modules/typescript/bin/tsc --noEmit   # 类型检查
node node_modules/vite/bin/vite.js build        # public/ 下的 swagger-ui 与 openapi.json 会被复制进 dist/
```

`dist/` 中应包含 `openapi.json` 与 `swagger-ui/index.html`；若缺失，说明 `public/` 资源没有被正确复制。
