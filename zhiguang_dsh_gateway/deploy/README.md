# 原版 DSH 站点接线（尚未部署）

`src/site-main.mjs` 是独立的 Linux 网关入口，不会启动本机 DSH、Docker 或模拟模型。用专用非 root 服务账号运行，监听 `127.0.0.1:18091`，配置：

- `ZG_NATIVE_SITE_ORIGIN`：与浏览器一致的精确 HTTPS Origin（无路径、无尾斜线）。
- `ZHIGUANG_AUTH_BASE_URL`：真实知光后端 HTTPS 地址，或同一主机受信任的回环 HTTP。
- `ZHIGUANG_DSH_RUNTIME_ROOT`：网关账号所有的独立 `0700` 目录，不是管理员或租户工作区。
- `ZG_NATIVE_TENANT_MANIFEST`：网关账号所有的 `0600` JSON 文件，内容是数组：`[{"key":"u41","socketPath":"/run/zg/u41/web.sock","controlSocket":"/run/zg/u41/view.sock","ownerCookieFile":"/etc/zg-native/owners/u41"}]`。凭据文件同样由网关账号所有，权限 `0600`，一行一个实例专用 DSH Cookie。清单、凭据及父目录不得让租户修改；绝不把凭据、Docker socket 或其他租户目录挂进租户工作区。

本入口只消费清单，**不负责创建或更新租户容器**。须先外部部署每账号独立的原版 DSH 运行时、持久卷、模型配置与 HTTP/WebSocket socket，并注册只读查看 Host 插件，不允许接入既有管理员实例。只读查看使用独立控制 socket，不读取 owner Cookie。新增租户后重启此网关以加载清单（已有会话须重新交换）。未知普通账号不发网关会话。

先在候选 HTTPS 站点加载 Nginx 路由片段（同回环网络命名空间；不得添加 `proxy_pass` 尾斜线），运行 `nginx -t` 后应用。确认 `/native-dsh/healthz` 返回网关 JSON 而非 SPA HTML。**只在独立租户、真实知光登录与管理只读验收后**，给同一站点的前端构建设置 `VITE_NATIVE_DSH_ENTRY_ENABLED=true`。若需回退，先恢复未启用开关的前端，再移除路由、停止独立网关。对线上站点的配置未作任何修改。
