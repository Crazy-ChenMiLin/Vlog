# 全站按账号开通：接口先行，尚未部署

普通账号的创建入口只能来自 `/api/v1/auth/me` 核验过的身份，客户端不能递交账号 ID。已开通账号复用现有路径。管理员直接进入只读管理入口，不隐式创建 owner 租户。现有两账号清单继续有效；未配置自动开通组件时行为不变。

`DshGateway` 的可选 tenantAdmission 接口仅接收精确账号 key；同账号合并并发开通，达到上限返回 503，未就绪返回 202，失败不签发会话、不保存账户资料。HTTP 超时不等于底层已停止，因此仍保留并发槽直到操作结束。若组件返回 ready 但实例管理器没有该账号，也不签发会话。

只有明确设置 `ZG_NATIVE_PROVISIONER_SOCKET` 并挂载受信私有 Unix socket 时，站点入口才启用自动开通请求。协议是 `POST /v1/tenant/ensure`，请求仅 `{accountKey}`；无凭据或路径写入结果，`200` 表示批准清单已包含就绪实例并触发重新校验加载、`202` 等待、`403` 表示安全目录内没有该账号的批准计划、`429` 表示容量满。配置损坏、目录权限不正确或服务不可用不当作未批准。不要直接暴露该 socket 或挂入用户容器。

前端只对 `202 tenant_provisioning` 自动复查，每次请求结束后等待 3 秒；单次请求最多 15 秒，本轮最多 60 秒。`503 tenant_provisioning_capacity` 不自动重试；超时、容量或服务暂不可用时可以手动重试或进入原工作台。`403 account_not_provisioned` 仍直接使用原工作台。换账号或离开页面会取消当前前端请求和下一次复查，不会取消已经入队的开通任务。

管理面的清单发布组件已实现：对已受信装配的候选租户先验证 owner 的 `session/list`，再单独签发非 owner 租约，验证只读授权快照和 viewer 的 `session/list`，撤销租约后才发布。它不会触发会话改写或模型调用，探测失败不会公布新绑定。清单同目录临时文件同步落盘、原子替换，容量显式限制；重复注册只接受同一绑定。`isRegistered` 查的是已发布清单，不是持续健康探针。可用 `DSH_INSTALL_DIR=<固定版本目录> node scripts/smoke-runtime-registration.mjs` 验证合成租户（非 root、本地 Mock 模型、不接正式站）。

Runtime 启动适配器可接持久化 worker，但目前只在合成引擎验证。它用固定镜像 ID 和独立非 root 管理端引擎，按规范化账号 key 查找或创建一个有固定规格标记的容器。已注册试点不进入容器路径；未注册租户在第一次创建前持久占用一个预算名额，异常或取消不释放。用只读根文件系统、不发布端口、禁提权/额外 capabilities、独立出口网络和挂载，固定 1 CPU / 768 MiB（含 swap 上限）/ 100 PIDs、有限临时盘和容器日志；单次启动预算须配置为 100–300 秒。先验证 socket，再由清单发布组件探测真实协议，成功后才标记队列完成。创建中断后能复用同规格容器；有残留 socket 或规格不符会拒绝自动拉起，不做删除和替换。

独立管理入口为 `node src/provisioner-main.mjs <私有配置.json>`。非 root Linux 进程独占清单目录下固定 inode 的内核 `flock`，从启动到关闭队列、等待 worker 退出后才释放；要求本机支持 flock 的文件系统，不经 NFS 等跨机共享。重新启动仅在旧 socket 属于本服务 UID、权限受限、确认无监听且 inode 未变化时移除它，不删除普通文件或符号链接。已获批准的待开通账号与持久预留账号按并集计数，未获计划的请求不入队；达到上限通过私有 429 映射到网页容量提示。已注册账号不走预算路径。

配置文件和每账号 `<key>.json` 计划文件均为受信目录内的 `0600` 元数据，不包含模型密钥内容。入口需要 `manifest`、`plans`、`spool`、`socketPath` 及 `roots.{state,sockets,secrets,reservations,code}`；这些目录应由运维预置并相互独立。`engine.{executable,socket}` 指向专用本机非 root 引擎；使用明确的 `image`、`namespace`、`uid`、`gid`、`siteOrigin`、`modelUrl`、`maxTenants`、`maxReservations`、`maxPending`、`startupMs`。计划只描述对应 `key`、专用 `network`、`modelId` 及 `diskQuotaEnforced`、`egressPolicyEnforced`、`scopedModelBudgetEnforced`。这些字段是外部策略的契约，不是实际执行限制的证明；真实挂载、磁盘配额、过滤网络及按租户限额的模型凭据须先由外部受信组件落实。容器发布后需要另行安排安全重启与恢复；未验证前不设置自动重启。禁止将 Docker socket、引擎权限或签发上游凭据的能力授予网关。没有现成受限的专用引擎和正式预算授权时，不运行真实容器，不套用现有试点资源。

在已授权的独立验收引擎上，先运行 `node src/provisioner-main.mjs <私有配置.json> --check-engine`。此模式不启动 worker、不监听 socket、不改清单或创建对象，只查询引擎是否为 rootless Linux、支持 cgroup v2 的内存、swap、CPU 和 PID 限制，以及固定镜像 ID 是否在本地。通过只表示引擎报告具备这些能力，不表示具体容器已执行限额，也不证明出口过滤、磁盘配额或模型额度有效。

启动适配器在启动前及发布前均核对引擎实际记录的镜像、运行身份、命令、挂载、端口、资源限制和所接网络；名称和规格标签一致不再足以放行。只有隔离主机上的实际启动才能验证模板与引擎版本匹配、rootless UID 映射可用（持久目录、Unix socket、owner Cookie 的两端属主都要正确）和 cgroup 实际生效。不要为通过测试改用 root 容器或放宽目录权限；网络名匹配也不能代替外部过滤策略的实际测试。

管理面验收至少覆盖下列接线；真实引擎的验收顺序及停止条件见 [隔离环境验收清单](STAGING-ACCEPTANCE.md)。

- 隔离环境可选独立的 `compose.gateway.dynamic.yaml`，**不要**叠加到现有 `compose.gateway.yaml` 上。给专用项目设置未占用的 `ZG_DSH_STAGING_HOST_PORT`（不能用 18091），仍只监听 `127.0.0.1`；只接独立的验收 HTTPS 反代与测试认证源。先预置只读清单目录（含 `tenants.json`）、只读队列 socket 目录及只读租户 socket 树，配置好属主，不挂持久数据目录、模型凭据或控制引擎。确认 `docker compose … config -q` 后才在独立主机验证，不从正式站部署脚本启用。
- 动态模式挂载整个清单**目录**，原子替换后能看到新 inode。管理配置的 `roots.sockets` 是宿主路径，`gatewaySocketRoot` 对应容器内 `/run/zg`；发布器在宿主探测，在清单里只写容器路径。该模式不迁移旧式外部 owner Cookie 路径。发布组件按网关 UID 运行，目标目录须该 UID 所有且仅 owner 可访问，清单须预先初始化；所有实例必须对同一清单使用入口指定的同一锁文件。不覆盖或迁移已发布租户路径。
- 管理 Unix socket 尚未出现或服务停止时，已经加载的有效租户继续使用；未开通账号不能发放会话，管理服务恢复后重新校验 socket 及清单。权限不安全的目录和端点不会因为启用了动态模式而被接受。
- 首次开通实际探测 owner 与 viewer 路径，再发布清单；socket、Cookie 文件存在或 Compose 健康状态不足以证明可以读会话。创建重试应可识别属于本业务和该账号的部分资源；进程崩溃后先确认旧实例已停止，不能清理未知目录、试点目录或持久工作区。
- 不用默认桥接网络、共享密钥或无预算配置兜底。队列容量不是运行预算：须分别限制预留/运行租户数、启动期限、磁盘与模型额度。阻塞的启动探测不应占住接入队列的串行写锁。

现有组件没有被生产入口接线，尚未用实际引擎启动这条链路。全站开放前必须验证首次创建、重启重用、两个普通账号互访拒绝、管理员真实只读和容量满时的可恢复提示。不得把试点已预置情况作为自动创建通过的证据。

本地 `DSH_INSTALL_DIR=<固定版本目录> node scripts/smoke-dynamic-site.mjs` 使用合成身份、两个原版 DSH 进程和 Mock 模型验证：首次交换 202，不发网关 Cookie；注册后同一网关热加载；普通账号双向拒绝；管理员 viewer 可读不可创建、名单保持不变；已有会话在开通器停止后仍能访问。这不是 Docker 或正式站浏览器验收。
