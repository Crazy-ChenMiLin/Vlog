# 原版 DSH 管理员查看：验收边界与升级决策

当前封闭原型仅在 `scripts/start-acceptance.mjs` 的模拟登录、模拟模型环境中允许先检查管理员角色再代转 DSH owner 凭据。因此它证明了管理员可切换账号，**不证明管理员只能查看**。常规启动入口默认拒绝跨账号 owner 代理，包括原版 WebSocket；不能用环境变量解禁。生产必须改用下述查看身份。

## 实施方向

DSH 0.3.0-rc.5 的 RemoteAccess 能为非 owner Peer 注册角色和逐资源授权。原版页面在启动数据中读取该 Peer 的权限快照，Remote 调用本身也在服务端授权。下一版应当保留普通账号进入自己实例的路径，并为查看他人数据建立非 owner Peer；不把该用户实例的 owner Cookie 用于管理视图。

- 在目标实例的 Host 端使用经验证的认证 Provider 将网关授权绑定到本实例和管理查看身份；浏览器不持有 owner 凭据。未建立可信 Peer 时，管理查看应拒绝访问，不回退到 owner。
- 为管理查看身份正向允许所需的工作区、会话列表、会话详情、轨迹读取和订阅；写操作默认拒绝。权限还需覆盖非 Remote 的 HTTP 入口，不能用 HTTP 方法筛选替代协议授权：同一个 WebSocket 同时传输查询和写操作。
- 角色复验失败、注销和过期时撤销管理查看连接。审核 HTTP 资源访问、WebSocket 策略及订阅生命周期均适用该身份。

`dsh/admin-view-policy.mjs` 是候选读取白名单；带 `DSH_INSTALL_DIR` 的测试调用真实 `RemoteAccessService.decide()` 验证对已登记会话的读取、写入拒绝、未知资源拒绝和撤权。候选 `dsh/admin-view-provider.mjs` 通过真实 ConnectionAuthentication、Peer 和 RemoteAccess 测试了实例专用租约、非 owner 和撤权；它没有暴露申请租约的 HTTP 路由，浏览器送来的同名请求头也会被网关剥除。仍须接入受信控制面和实例内资源发现、验证完整原版 UI 所需动作及 HTTP 权限。不要把策略单测当作端到端只读。

## 验收

在隔离环境从原版 UI 用两个普通账号分别新建会话并运行任务。管理员打开两边的会话和轨迹，但在相同管理身份下不能提交消息、改写文件、修改工作区或触发任务，也不能通过已有连接在撤权后继续读取。需确认这些行为由 Host 策略控制，不仅是隐藏按钮。用真实知光认证和每账号独立的运行环境复验后，才接上生产入口。

## 运行环境隔离：独立测试

`scripts/smoke-container-boundary.sh <本地固定版本 DSH 镜像>` 验证两个临时 Linux 容器只挂各自的测试目录、以非 root 且只读根文件系统运行，不能读对方目录。每个容器还独立启动真实原版 DSH Web，通过本机验收网关复验模拟 A/B/管理员的 HTTP 页面；这是两次完整的本地烟测，并非一个网关将两个账号分别分配到两个容器。它不需要公网、不挂 Docker socket；**尚未将跨容器运行器接到网关**。另有 `scripts/smoke-two-native-containers.sh <本地固定版本 DSH 镜像>`：单独的网关容器用两个私有 Unix socket 分别访问 A、B 的两个原版 DSH 容器；覆盖本人 HTTP 页面和跨账号 403。固定账号、socket 映射、owner 转发和模型均为测试夹具，不是正式的实例调度或管理员只读实现，也未覆盖真实容器上的 WebSocket 任务流。后续网关只应访问由受信部署端创建的每账号实例入口；不要为启动容器而将 Docker socket 交给网关或 DSH。

版本依据：DSH 0.3.0-rc.5 随包文档 `docs/subsystems/typert.md` 的 `RemoteAccessService` 与 `docs/subsystems/web-server.md` 的认证 Provider 接口。此决策不是实现或验收通过的声明。
