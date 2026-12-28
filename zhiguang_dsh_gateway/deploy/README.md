# 原版 DSH 站点接线

正式站当前只反代 `/native-dsh/healthz`，用于确认独立网关到达性。没有租户时入口必须保持关闭；健康状态不表示已完成真实账号验收。开通前运行 `bash deploy/check-site-inputs.sh <普通账号A ID> <普通账号B ID> <管理员ID>`，只检查指定的独立密钥文件权限，不读取密钥内容。配置 `ZG_DSH_MODEL_SECRET_DIR` 和 `ZG_DSH_UID`，密钥文件命名 `u<账号ID>.model-key`。真实角色由知光登录校验，不能由这个脚本授予。

`src/site-main.mjs` 是独立的 Linux 网关入口，不会启动本机 DSH、Docker 或模拟模型。用专用非 root 服务账号运行，监听 `127.0.0.1:18091`，配置：

- `ZG_NATIVE_SITE_ORIGIN`：与浏览器一致的精确 HTTPS Origin（无路径、无尾斜线）。
- `ZHIGUANG_AUTH_BASE_URL`：真实知光后端 HTTPS 地址，或同一主机受信任的回环 HTTP。
- `ZHIGUANG_DSH_RUNTIME_ROOT`：网关账号所有的独立 `0700` 目录，不是管理员或租户工作区。
- `ZG_NATIVE_TENANT_MANIFEST`：网关账号所有的 `0600` JSON 文件，内容是数组：`[{"key":"u41","socketPath":"/run/zg/u41/web.sock","controlSocket":"/run/zg/u41/view.sock","ownerCookieFile":"/etc/zg-native/owners/u41"}]`。凭据文件同样由网关账号所有，权限 `0600`，一行一个实例专用 DSH Cookie。网关启动时核对 socket 根及祖先、各账号子目录的属主与写权限；两个 socket 必须位于该账号自己的子目录。兼容由运维单独管理的 owner Cookie 目录，但它的祖先也必须通过权限检查，文件本身仍须归网关 UID 所有且不能是符号链接。只允许根或网关专用 UID 拥有目录，并拒绝组或其他用户可写目录。清单和父目录必须由可信运维控制；绝不把网关凭据、Docker socket 或其他租户目录挂进租户工作区。

本入口只消费清单，**不负责创建或更新租户容器**。须先外部部署每账号独立的原版 DSH 运行时、持久卷、模型配置与 HTTP/WebSocket socket，并注册只读查看 Host 插件，不允许接入既有管理员实例。只读查看使用独立控制 socket，不读取 owner Cookie。新增租户后重启此网关以加载清单（已有会话须重新交换）。未知普通账号不发网关会话。

### 启动单账号容器

在固定版本镜像、独立非 root 容器内运行 `node src/tenant-main.mjs`，提供 `ZG_DSH_TENANT_KEY`、`ZG_DSH_SITE_ORIGIN`、`DSH_INSTALL_DIR`、`ZG_DSH_MODEL_URL`、`ZG_DSH_MODEL_ID` 与 `ZG_DSH_MODEL_KEY_FILE=/run/secrets/model-key`。Compose 和直接运行租户入口都要求明确设置已经批准的模型 ID。`deepseek-official` 在这里是 DSH 的 DeepSeek 协议适配器，实际地址由 `ZG_DSH_MODEL_URL` 指定；模型 ID 必须由该端点和该租户凭据实际接受。若批准 Magpie Auto，才填 `auto/deepseek-v4.1-flash`，并在开放前以该租户凭据执行一次真实完成请求。不可达地址的验收只证明配置和隔离，不证明模型可用。不会改现有管理员 DSH 的模型配置。模型地址必须是 HTTPS，给每个容器分配单独凭据，仅允许访问批准的模型上游。挂载独立的 `0700` 持久状态 `/tenant/state` 和独立的 `0700` 运行目录 `/tenant/sockets`；每次重新创建容器要用新的运行目录，不能复用残留的 socket 或 owner Cookie。网关只读挂载运行目录或使用可信的宿主发布机制，保持 owner Cookie 和 socket 权限匹配；不得把租户状态挂到网关。运行目录不得包含其他租户数据，容器不发布对外端口。按租户配置 CPU、内存、PID 限额并禁用额外 capabilities 和提权。

可选品牌配置：从同一审核提交取得 `dsh-zhiguang-ui`，只读挂载到租户容器的 `/opt/zg-tenant-brand`（使用 Compose 时通过运维覆盖文件追加该挂载），确保文件归 root 且不可被组或其他用户写入。设置 `ZG_DSH_TENANT_BRANDING=true` 只替换品牌组件；不加载包内默认的精简界面 patch。网关和既有管理员实例无需此配置。未设置开关时不加载品牌插件。

### Compose 启动与接线

运维人员预先创建专用目录和过滤后的租户出口网络，再分别使用 `compose.tenant.yaml`（每账号不同项目名、不同卷和密钥）与 `compose.gateway.yaml`（单独项目名）启动。先运行各自的 `docker compose config -q` 检查变量；不得把默认 Docker 桥接网络当成过滤网络。若采用模板的只读 socket 挂载，清单中的 owner Cookie 文件指向 `/run/zg/<key>/owner.cookie`；运行 UID 必须能够通过该租户私有目录并读取此文件，且不同租户容器不能挂载彼此的目录。生产运行目录不可用本机用户目录替代。网关模板使用 Linux host network，固定绑定 IPv4 `127.0.0.1:18091`，因此同机 Nginx 必须使用该 IPv4 upstream；尚不支持 Unix 或 IPv6 方式连接网关监听。浏览器可以走 IPv6 到 Nginx，也可以使用非默认 HTTPS 端口，但配置的 Origin 必须包括该端口，反代须保留原始 Host 并覆盖 `X-Forwarded-Proto`。不要把回环网关监听转发到公网。站点代理到网关与网关到租户是两个通道：网关无条件丢弃浏览器 Cookie 和自定义凭据头，再只向私有租户 socket 注入选定的 Cookie 或查看凭据。

先在候选 HTTPS 站点加载 Nginx 路由片段（同回环网络命名空间；不得添加 `proxy_pass` 尾斜线），运行 `nginx -t` 后应用。确认 `/native-dsh/healthz` 返回网关 JSON 而非 SPA HTML。**只在独立租户、真实知光登录与管理只读验收后**，给同一站点的前端构建设置 `VITE_NATIVE_DSH_ENTRY_ENABLED=true`。若需回退，先恢复未启用开关的前端，再移除路由、停止独立网关。深度链接和登录交换路由必须在验收阶段另行启用，不要把当前仅健康检查的部署视为可用。
