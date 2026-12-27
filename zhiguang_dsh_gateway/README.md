# 知光 DSH 多账号隔离网关（验收环境）

在独立工作区为原版 DSH Web UI 提供服务器端账号鉴权、每账号独立 DSH 进程和数据目录，以及仅管理员可用的跨账号入口。**这是封闭验收原型，不可接入生产或对公众开放。** 上线前必须完成真实知光登录、模型接入、每账号独立的操作系统/容器边界，以及管理员的协议层只读限制（现有原型代理的是 DSH owner 页面，不声称只读）。

## 一、已核对的边界

- 安装的 `@deepseek-ai/dsh` 固定为 `0.3.0-rc.5`，与 npm 上 `@deepseek-ai/dsh@0.3.0-rc.5` 元数据一致；网关启动时校验安装目录 `package.json` 版本。
- 原版 DSH 是**单 owner** 模型：认证只区分 owner 与非 owner 的 RemoteAccess；`dsh web` 的启动 Token 会换取 owner Cookie。它不提供知光多账号登录、普通用户隔离或管理员跨账号查看。
- 因此网关做两层隔离：
  1. **服务端鉴权与路由**：浏览器只持有网关的 HttpOnly 会话 Cookie；网关调用知光 `/api/v1/auth/login` 与 `/api/v1/auth/me` 确定账号和角色。`/accounts/<key>/` 只允许本人访问，即使管理员也不能用普通路径查看他人的账号；`/admin/view/<key>/` 一律要求管理员角色，不因访问自己的账号而放行。管理员经 `/admin` 独立入口查看已接入账号并用管理路径进入原版 DSH。客户端传入的账号/角色请求头、查询参数、伪造 Cookie 都不参与授权。
  2. **每账号独立实例**：每个账号独立 `HOME`、`DSH_HOME`、Documents/工作区、临时目录、loopback 端口、启动 Token、DSH Cookie 和随机模型密钥。网关代理时自行注入 DSH Cookie，且不把上游 `Set-Cookie` 暴露给浏览器。
- 原版 DSH 前端不做改动：网关按路径前缀反向代理，页面 `<base href="./">` 与资源/WebSocket 都走原版前端。验收截图中的侧栏、会话、流式运行过程、轨迹和文件编辑均来自原版 DSH。

## 二、当前验收环境削减的危险面

由于该云容器没有 root、且 seccomp 阻止创建 namespace，无法为每个账号启动独立容器或 user namespace；普通与管理员账号的 DSH 仍以同一系统用户运行。为防止普通账号通过原版单 owner 能力接触宿主目录、其他账号或容器控制面，每账号实例加载 `dsh/account-guard.mjs` 并关闭以下入口：

- 关闭原版 Web 终端（`terminal-controller`、`ui-sidebar-terminal`、`ui-settings-shell`）和 Agent `bash` 工具。
- 关闭插件管理 UI/工具，并包装 `pluginManager` 的所有变更方法使其失败关闭（保留只读服务供原版 preset 启动）。
- 关闭目录选择器（`directory-picker` 及两个 UI picker），`workspaceRegistry.create` 只允许账号工作区内的目录。
- 关闭 MCP、Web 抓取/搜索、`apply_patch`、`cordis_inspect`、`workflow` 等工具；文件工具只允许 `read`/`read_image`/`write`/`edit`/`glob`/`grep`，且路径必须位于该账号默认工作区内（拒绝符号链接逃逸）。
- 上述限制由每实例插件执行，不依赖前端隐藏。浏览器端另有服务端路径鉴权，不能通过换 URL 或伪造身份进入他人实例。

因此本验收环境**不是原版 DSH 全功能模式**：终端、插件安装、目录浏览等单 owner 功能被关闭；重新开放前需要真正的每账号容器/OS 用户隔离。

## 三、目录与主要文件

| 路径 | 作用 |
| --- | --- |
| `src/main.mjs` | 生产形态入口（仍需替换真实认证/模型配置） |
| `src/gateway.mjs` | HTTP 路由、登录/退出、管理员入口、反向代理与 WebSocket 升级 |
| `src/dsh-instance.mjs` | 每账号原版 DSH Web 进程生命周期、隔离目录、Token 换取与 Cookie 保管 |
| `dsh/account-guard.mjs` | 每实例加载的 DSH Host 插件（路径限制、工具白名单、插件管理锁死） |
| `src/mock-model.mjs` | 验收专用确定性 Messages 兼容模型（按账号校验独立密钥，不记录密钥） |
| `src/auth-client.mjs` | 知光认证接口客户端：`/api/v1/auth/login`、`/api/v1/auth/me`、刷新与登出 |
| `scripts/start-acceptance.mjs` | 启动隔离验收环境并生成随机测试账号；仅测试使用 |
| `test/fixtures/mock-zhiguang-auth.mjs` | 知光认证 HTTP 契约的本地测试替身（不是生产身份系统） |
| `test/gateway.test.mjs` | 网关集成测试：A/B/管理员隔离、伪造输入、实时角色、WebSocket、Cookie 隐藏、CSRF 退出 |
| `test/guard.test.mjs` | 账号边界插件测试：工具拒绝、路径/符号链接逃逸、工作区与插件管理限制 |

## 四、配置（环境变量）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `GATEWAY_HOST` / `GATEWAY_PORT` | `127.0.0.1` / `18080` | 网关监听地址与端口 |
| `GATEWAY_PUBLIC_ORIGIN` | 空 | 封闭验收中必须留空；禁止通过反代、隧道或端口发布暴露本原型 |
| `ZHIGUANG_AUTH_BASE_URL` | `http://127.0.0.1:18081` | 知光后端根地址；网关调用 `/api/v1/auth/*` |
| `ZHIGUANG_DSH_RUNTIME_ROOT` | `/tmp/zhiguang-dsh-gateway` | 每账号运行时根目录（权限 0700） |
| `DSH_INSTALL_DIR` / `DSH_CLI_PATH` | 镜像预装路径 | 原版 DSH 安装目录与 CLI 入口 |
| `DSH_EXPECTED_VERSION` | `0.3.0-rc.5` | 强制版本匹配 |
| `GATEWAY_SESSION_TTL_MS` | 8 小时 | 网关会话有效期 |
| `GATEWAY_ADMIN_RECHECK_MS` | 60000 | 管理员角色向 `/me` 复验的最大缓存时间（0 表示每次复验） |
| `GATEWAY_MODEL_MODE` | `mock` | 当前构建仅支持验收 mock 模型 |
| `GATEWAY_MAX_INSTANCES` | 3 | 封闭验收的实例配额（1–16，含保留的实例记录）；达到上限后新账号启用返回 503，既有实例继续工作。原型无自动回收，不适于公共流量。 |

`main.mjs` 不包含验收测试账号；启动 `start-acceptance.mjs` 会写入 `acceptance.json`（0600），其中含一次性测试账号密码，禁止提交到仓库或用于真实账号。

## 五、知光入口接入契约（尚未启用）

- 未来由知光同源入口发起 `POST /auth/exchange`，以 `Authorization: Bearer` 提交浏览器已持有的知光访问令牌，不传请求体。网关对 `Origin` 做精确匹配，通过知光 `/api/v1/auth/me` 获得账号与角色，不取客户端账号字段。成功只返回网关 Cookie 与账号相对跳转位置；不要把令牌放入跳转 URL、iframe 地址或日志。
- 该接口默认不启用，不可用环境变量直接启用。网关不持有站点刷新令牌，访问令牌失效时须回站点重新换取网关会话。普通用户只进入本人实例；管理员单独走管理入口。
- 站点前端仅负责从现有登录上下文发起交换并导航到原版 DSH，不复制原版页面。`VITE_NATIVE_DSH_ENTRY_ENABLED` 默认关闭；本地预览脚本开启它，在 `/native-dsh/` 下验证同源代理、会话 Cookie、WebSocket 路由和退出联动。正式入口还没有启用。

## 六、运行与验证

要同时预览知光入口和原版 DSH（**仅本机模拟数据**），安装前端依赖、将 `DSH_INSTALL_DIR` 指向 `0.3.0-rc.5`，从仓库根运行 `node zhiguang_dsh_gateway/scripts/local-site-preview.mjs`。脚本会启动独立的本机前端和原版 DSH 网关，打印 `http://127.0.0.1:15173/my-agent` 及临时账号文件位置。用文件内的测试账号在本机登录；不要使用真实知光账号。按 Ctrl+C 结束。预览不会将上线流量指向此进程，也不会改动当前 DSH 配置。

```bash
cd zhiguang_dsh_gateway
node --test test/*.test.mjs
# 用已安装的固定版本 DSH 验证原版 HTTP 页面以及账号网关；不是浏览器端到端验收。
node scripts/smoke-native-http.mjs

# 仅隔离验收：本地知光认证契约模拟器 + mock 模型 + 原版 DSH 0.3.0-rc.5
ACCEPTANCE_ROOT=/tmp/zhiguang-dsh-acceptance \
GATEWAY_PORT=18080 AUTH_SIM_PORT=18081 \
node scripts/start-acceptance.mjs
```

在运行验收进程的主机上打开 `http://127.0.0.1:18080/login`，用 `acceptance.json` 中的测试账号登录。不得将该原型转发到公网。普通账号进入 `/accounts/<key>/`，管理员进入 `/admin`，可点击每个账号的「查看」进入 `/admin/view/<key>/`。

## 六、尚未完成 / 上线前必做

1. **真实知光登录联调**：`ZhiguangAuthClient` 按仓库 `模块说明_认证.md` 的真实契约调用；本云容器没有 Java/Maven/数据库/Redis，也不允许触碰线上 Vlog 数据库或发布开关，因此验收用本地契约模拟器验证，尚未对真实后端做端到端测试。请用测试环境账号验证登录、`/me`、刷新、角色变更与登出。
2. **真实模型接入**：验收使用本地确定性 mock 模型；未复制或使用现有管理员 DSH 的模型凭据。需要为每账号配置独立模型供应商/虚拟密钥后，再把 `GATEWAY_MODEL_MODE` 扩展到真实模型。
3. **OS/容器级隔离**：当前同 UID 运行，边界依靠每账号网关鉴权与 DSH 插件限制；正式多账号部署应改为每账号独立容器/OS 用户，禁止共享宿主进程、网络、文件系统与容器控制面。
4. **受保护的验收入口**：当前可用的是本机模拟预览，没有公网验收地址。真实知光账号不能登录模拟预览。生产切换前需提供独立的受控环境、TLS、访问策略和限流，不复用管理员实例。
