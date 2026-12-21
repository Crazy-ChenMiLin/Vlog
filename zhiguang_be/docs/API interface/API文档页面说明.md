# API 文档页面说明（OpenAPI / Swagger UI）

> 本文说明 `openapi.json` 是什么、项目里怎么生成、前后端各自怎么展示它，以及新增接口时必须遵守的注解约定。
> 契约内容本身以运行中的 `/v3/api-docs`（及其快照 `openapi.json`）为准；契约之外的知识见同目录
> `模块说明_<模块>.md` 与 `公共约定.md`。

## 一、`openapi.json` 是什么

`openapi.json` 是 **OpenAPI 规范（OpenAPI Specification，前身 Swagger 规范）** 文件：一份用 JSON 描述全部 HTTP 接口的**机器可读契约**——路径、方法、参数、请求/响应 Schema、鉴权方式。

它本身不是网页。你在别的网站上看到的「带 Try it out 的接口文档页」是 **Swagger UI**（或 Redoc、Scalar、Knife4j、Apifox）这类**渲染器**读取这份 JSON 后的效果：

```
Controller（@Tag / @Operation）
      ↓ springdoc 运行时反射扫描
GET /v3/api-docs  →  openapi.json        ← 机器可读契约
      ↓
Swagger UI / Redoc / Apifox / openapi-generator / Mock 服务
```

## 二、本项目的四个入口

| 入口 | 地址 | 面向 | 说明 |
| --- | --- | --- | --- |
| 机器契约 | `GET /v3/api-docs` | 流水线、客户端生成器 | springdoc 实时生成；`permitAll`，但 Nginx 只反代 `/api/*`，公网不可达 |
| 后端交互页 | `GET /swagger-ui/index.html` | 本地/内网直连方 | springdoc 自带 Swagger UI，可直接 Try it out |
| 公网入口 | 站点顶部栏的 `<>` 图标 → `/developers/api` | 访客 | 站内 React 页面（左侧导航常驻），内嵌 `?embed=1` 的 Swagger UI；不跳独立静态页 |
| 契约快照 | 站点根路径 `/openapi.json` | 下载、导入 Apifox/Postman | 静态文件，由流水线同步 |
| 快照文件 | `zhiguang_be/docs/API interface/openapi.json` | 仓库内检索/对比 | 与 `自动生成_API接口总览.md` 同源 |
| CLI / MCP 开发者文档 | 站点顶部栏插头图标 → `/developers` | 开发者 | 站内 React 页面：CLI 安装/登录/发布命令 + MCP 接入、鉴权、工具目录与调用示例；完整契约仍看 Swagger UI |

## 三、代码位置（要改哪里）

| 关注点 | 文件 |
| --- | --- |
| 文档标题、版本、服务地址、Bearer 鉴权方案 | `src/main/java/com/tongji/config/OpenApiConfig.java` |
| 放行 `/swagger-ui/**`、`/v3/api-docs/**` | `src/main/java/com/tongji/auth/config/SecurityConfig.java` |
| Swagger UI 行为（排序、折叠、耗时、令牌持久化） | `src/main/resources/application.yml` 的 `springdoc:` 段 |
| 前端静态 Swagger UI 页（含 `?spec`、`?server`、令牌注入、`embed=1`） | `zhiguang_fe/public/swagger-ui/index.html` |
| 站内 API 接口文档页（AppLayout + iframe + 自适应高度） | `zhiguang_fe/src/pages/ApiDocsPage.tsx` |
| 站点顶部入口图标 | `zhiguang_fe/src/components/layout/HeaderActions.tsx` |
| CLI / MCP 开发者文档页 | `zhiguang_fe/src/pages/DeveloperDocsPage.tsx` |
| 独立 MCP Server（工具目录来源） | 独立仓库 `Crazy-ChenMiLin/mcp` 的 `zhiguang-mcp/` |
| 契约快照自动同步 | `.github/workflows/docs-api.yml` |

服务地址通过 `ZHIGUANG_OPENAPI_SERVER_URLS`（逗号分隔）配置，默认 `http://127.0.0.1:18080`。

## 四、注解约定（新增接口必须遵守）

页面的可读性完全取决于注解，**没有注解的接口只会显示 `xxx-controller` 自动分组和空说明**。

```java
@Tag(name = "市集 · 商品与订单", description = "商品申请、下单、订单状态流转")
@RestController
@RequestMapping("/api/v1/market")
public class MarketController {

    @Operation(summary = "创建商品申请", description = "需登录；同一商品重复申请会复用未完成记录")
    @PostMapping("/applications")
    public ... create(...) { ... }
}
```

规则：

1. 每个 Controller 类必须有 `@Tag`，`name` 用中文业务分组（不要留自动类名）。
2. 每个 `@GetMapping` / `@PostMapping` / `@PutMapping` / `@DeleteMapping` / `@PatchMapping` 方法必须有 `@Operation`，`summary` 为动词开头的短句，`description` 写鉴权要求与关键业务规则。
3. 内部接口用「内部 · …」开头，评测接口用「评测 · …」开头，提醒阅读者不要当公开 API 使用。
4. 出参 DTO 可选用 `@Schema(description = "...")` 补充字段含义；`Response` 类不返回给前端以外的东西。

当前覆盖情况：**22 个 Controller、74 个接口，`@Tag` 22 个、`@Operation` 74 个，已全覆盖**。新增 Controller 请同步补齐，否则 `自动生成_API接口总览.md` 与该类接口在页面上都会缺失说明。

## 五、如何更新页面上的契约

1. 后端改完、部署运行（`/v3/api-docs` 反映最新代码）。
2. 触发 `Docs · API` 流水线：每天 UTC 20:00（北京时间 04:00）自动跑，也可在 Actions 里手动 `Run workflow`。
3. 流水线会同时更新三份产物：
   - `zhiguang_be/docs/API interface/openapi.json`
   - `zhiguang_be/docs/API interface/自动生成_API接口总览.md`
   - `zhiguang_fe/public/openapi.json`（前端站点页面读取的快照）
4. 本地自查：`curl http://127.0.0.1:18080/v3/api-docs | head`。

## 六、前端入口用法

- 入口：站点任意页面顶部栏的 `<>` 图标（`MainHeader` 里与 GitHub / 反馈并列的胶囊）→ `/developers/api`。该页在站点 `AppLayout` 内（左侧导航保留），右侧以 iframe 嵌入 `/swagger-ui/index.html?embed=1`；静态 Swagger 页仍可独立访问，保留 `?spec`、`?server` 参数。
- `embed=1`：隐藏静态页自己的顶栏、背景透明，由站内页面提供标题、登录态提示、原始 JSON 与 CLI / MCP 开发者文档入口；iframe 高度贴合视口、内部独立滚动（左栏保持不动，最小 520px）。
- 静态 Swagger 页参数：
  - `?spec=<url>`：换一份契约地址（默认 `/openapi.json`）；
  - `?server=<url>`：覆盖服务地址（默认当前站点 origin，`/api` 由同源反向代理转发到后端）。
- **令牌自动注入**：页面会读取 `localStorage.zhiguang_auth_tokens` 的 `accessToken`，登录后刷新即可在 Try it out 中自动附带 `Authorization: Bearer ...`；也可点右上角 Authorize 手工填写。
- 导入第三方工具：下载 `/openapi.json` 或 `docs/API interface/openapi.json`，直接拖进 Apifox / Postman。
- CLI / MCP 接入：顶部栏插头图标打开 `/developers`；页面同时说明 CLI（安装、登录、发布选项与常用命令）与 MCP（端点、Streamable HTTP 配置、鉴权方式、工具目录与调用示例），并链接回本 API 接口文档、`/openapi.json`、CLI npm 包与源码。Swagger UI 顶栏也提供「CLI / MCP 文档」链接。

## 七、已知限制

1. **快照有延迟**：公网入口读的是最近一次流水线抓取的契约，后端刚部署完需等下一次同步；页面顶栏已注明。
2. **公网不暴露原始契约与后端 Swagger UI**：`/v3/api-docs` 与后端直连的 `/swagger-ui/**` 只对内网可达；公网走前端静态快照 + 本地打包的 Swagger UI。
3. **二进制/原始报文接口**：如 `POST /api/v1/webhooks/approval-gateway` 接受原始 body，契约里会退化为 `string`/`byte`，需配合手写文档阅读。
4. **全局限流/错误码不在契约里**：统一错误体 `{code, message}` 目前靠手写文档描述，没有用 `@ApiResponse` 逐接口声明。

## 八、参考截图

- `预览_顶部入口.png`：站点顶部栏的 `<>` 入口图标
- `预览_后端SwaggerUI.png`：后端 `http://127.0.0.1:8080/swagger-ui/index.html` 实际效果（中文分组 + Authorize）
