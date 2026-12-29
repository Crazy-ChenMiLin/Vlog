# ContextForge 网关 · 知光只读试点

用 [ContextForge v1.1.4](https://github.com/IBM/mcp-context-forge/releases/tag/v1.1.4) 承接认证、工具筛选和审计，不替换现有知光/PMM MCP，也不变更线上入口。本目录是试点配置，不是上线审批结论。

## 部署前检查

1. **选主机**：优先在后端服务器用 `docker info --format '{{.OSType}}/{{.Architecture}}'` 确认架构。镜像清单有 linux/amd64 和 linux/arm64，但该版本官方 README 仍注明 arm64 不受生产支持；优先选能私网连接 PG 的 amd64 主机，而不是按容器存在就直接选韩国云。
2. **复用 PG 实例，不复用业务库**：确认目标实例、私网地址、备份安排及容器到 PG 的连通性。由 DBA 创建 `contextforge` 独立库和角色，允许该角色管理自己的库对象以运行迁移，不给超级用户或其他业务库访问；不开放公网 5432。`DATABASE_URL` 使用 `postgresql+psycopg://`，密码按 URL 编码；跨机使用私网，按数据库现有 TLS 配置校验证书。
3. **Redis 按需复用，默认不启用**：单 worker 试点用内存缓存，不会访问已有 Redis。`CACHE_PREFIX` 仅覆盖部分缓存键；本地实测 v1.1.4 的启动还会访问固定键 `gateway_service_leader`、`plugin:global:enabled`，源码的鉴权失效通知也用了固定频道 `mcpgw:auth:invalidate`。因此不要把键前缀或 Redis DB 编号当隔离，也不要用业务账号或 `~* &* +@all` 解决启动问题。若现有实例已被其他 ContextForge 或同名键/频道使用，先保持内存模式，待明确隔离方案再接入。
4. **配置入口**：保持容器端口只绑定宿主机 loopback。用现有反向代理提供 HTTPS，`APP_DOMAIN` 设为实际 HTTPS origin。试点整个域名限内网或受信访问；管理 UI/API 不对公网开放，对试点用户也只代理批准的虚拟服务路径，使用 [Nginx 客户端入口样例](nginx-mcp-client.locations.conf)，替换示例 ID，并让管理界面走另一个受限入口。实测客户端域名上的 `/mcp`、`/admin`、`/rpc`、`/tools` 等未授权路径都返回 404；不能仅依赖隐藏工具列表或限制管理菜单。

## 当前现场部署

已将独立 `zhiguang-contextforge` 编排提交给自管后端 1Panel（目录 `/opt/zhiguang-contextforge`，网关仅绑定宿主机 loopback）。韩国云现有的独立 PostgreSQL 实例已创建 `contextforge` 专用库与非管理员角色，撤销了 PUBLIC 对该库的 CONNECT，并从本机容器经已认证的 Tailscale 链路验证登录。该实例没有启用 PostgreSQL TLS；此试点仅走加密的 tailnet，未新增数据库端口或公网规则。Redis 保持内存模式。后端直接拉 GHCR 的镜像层中途被截断，已改用 1Panel 私网分片上传官方镜像归档并导入。启动前核对了导入镜像 ID 与仓库固定摘要一致；目标机的编排使用已验证的本地标签和 `pull_policy: never`。初次跨主机迁移超过初始健康探测窗口，但网关未重启，迁移后已确认 Docker `healthy`，端口仅绑定 `127.0.0.1:4444`。上传归档已删除。独立 OpenResty 试点入口仅监听后端 Tailscale 地址的 9444 端口，且仅允许已验证的试点工作站来源。使用该工作站保存的试点 CA 显式验证 HTTPS；不对公网或整个 tailnet 开放。试点虚拟服务只关联 7 个知光公开只读工具，登录、发令牌、管理和全局 MCP 路径在初始化后已关闭。现场非管理员 SDK 握手、完整清单比对和一次只读调用均通过。PMM 已改用独立 Grafana Viewer 服务账号（有效期 30 天），通过 `pmm_whoami` 确认角色、通过真实服务列表查询验证权限；原 Admin 凭据不进入网关。PMM 单独的虚拟服务只开放 `pmm_list_services`，现场非管理员 SDK 验证两份精确清单（知光 7、PMM 1）和实际工具调用均通过。现有 MCP 不切换。

## 启动（在选定主机上）

```sh
umask 077
cp .env.example .env
# 填入专用连接和独立强密钥／密码；不要将 .env 入库、贴进日志或聊天。
docker compose config -q
docker compose pull gateway
python preflight.py
docker compose up -d --wait --wait-timeout 180 gateway
curl -fsS http://127.0.0.1:4444/health
```

[部署预检](preflight.py) 使用网关镜像从容器网络连数据库，但不启动网关或运行迁移。它用只读事务核对库名 `contextforge`、当前角色的高危权限（含 replication）及角色成员关系、主库状态和当前 schema 的建表权限；如果库仍允许 `PUBLIC CONNECT`（包括 PostgreSQL 默认授权），预检失败；如启用 Redis，只做专用凭证的 `PING`，不写 key。TLS 是否生效会提示；若部署要求 PostgreSQL 原生 TLS，可用 `python preflight.py --require-postgres-tls`，实际会话未启用则失败。此开关不修改连接设置。若还要求验证证书链和主机名，使用 `--require-postgres-verify-full`。使用[原生 TLS 覆盖](compose.postgres-tls.yaml)时，设置宿主机 CA 路径 `CONTEXTFORGE_POSTGRES_CA_FILE`，令 URL 指向容器中的 `/run/contextforge/postgres-ca.pem`，用 `python preflight.py --postgres-tls-overlay` 带同一挂载验收；缺少该 `sslrootcert` 路径或指向另一份 CA 都会失败，即使其他 CA 恰好也能信任该服务；不挂服务器私钥：必须在 `DATABASE_URL` 中明确设置 `sslmode=verify-full`，并由 libpq 成功建立原生 TLS 会话；仅设置 `require` 或依赖默认模式不够。`python postgres-tls-smoke.py` 已用无发布端口的临时 PostgreSQL 19 验证：`hostssl` + SCRAM 可让证书、主机名和密码均正确的客户端建立会话，错误 CA、主机名、密码及明文传输均失败；同一隔离库还验证了实际网关迁移、健康启动、登录和授权管理只读查询，并用 `pg_stat_ssl` 确认所有当时活跃的网关连接均加密，预检也拒绝当前 schema 中非扩展的表或序列不归网关角色所有，或该 schema 向 `PUBLIC` 授予 `CREATE`。证书校验、跨库权限、其他 schema 及 Redis ACL 仍需管理员另行确认。

健康检查只证明网关进程报告健康，不代表认证、上游工具、审计均已通过。启动失败先查容器日志、PG 私网连通性及专用库迁移权限。停止试点用 `docker compose stop gateway`，不会停止外部 PG/Redis；升级前备份独立库并准备数据库兼容回滚，不假定切回旧镜像就能逆转迁移。

[备份与恢复记录](recovery.md)：本地用真实 `pg_dump`、`pg_restore` 确认专用库能恢复到新库且保留身份、虚拟服务/工具、权限审计和迁移版本；需要另验恢复后的网关访问与撤权状态，不用现场数据验证恢复。

## 本机无生产凭证冒烟

在装有 Linux 容器引擎、Docker Compose v2+ 和 Python 3.9+ 的开发机，从本目录运行 `python smoke.py`。脚本使用随机 Compose 项目名、临时 PostgreSQL 和有界等待，检查启动迁移、健康接口及匿名 MCP 请求被拒。它不会读取本目录的 `.env`、连接现有 PostgreSQL/Redis 或注册线上工具；结束时清理该次临时项目。宿主机需空出 `127.0.0.1:14444` 和 `127.0.0.1:14445`，Docker 网段不能与 `172.31.247.0/24` 冲突，首次运行需要拉镜像。加 `--policy` 会用厂商的本地 MCP 示例，通过真实 Nginx → ContextForge → MCP 上游链路验证非管理员团队成员的工具列表、实际调用、无团队成员资格的已认证账号被拒，以及客户端入口的路径隔离；对生产网关不改 SSRF 策略。`--policy` 同时检查网关记录的 RBAC 判定和内置 `tool.invoke` 轨迹。需要验收调用者归属时，用 `python smoke.py --policy --require-attribution`：缺归属必须失败，不把普通轨迹误当合规审计。用 `python smoke.py --policy --require-revocation` 验证退组后，同一枚已签发的登录凭证在下一次工具调用时不能继续访问该团队；这不表示该凭证在所有团队或其他服务全局失效。

同一实验还确认：**全局 `/mcp` 会列出同一团队中被虚拟服务排除的工具**。所以虚拟服务白名单不是全局策略，客户端入口必须实际限制路径。运行 `python smoke-ingress.py` 可在禁用网络的临时 Nginx 容器里检查样例：批准路径的 GET/POST 能转发，查询参数不会转给网关，其余路径返回 404。此样例暂用于 Bearer 试点，未开放 OAuth 发现或回调路由。安装样例时还需把 [限流共享区](nginx-mcp-client.http.conf) 在 Nginx `http` 上下文包含一次，并执行 `nginx -t`。试点默认每个来源 IP 5 请求/秒、突发 20，超限返回 `429`；请求体超过 256 KiB 返回 `413`。冒烟验证了超限和恢复。若前面还有代理，需先限定可信代理并正确恢复客户端 IP；共享 NAT 会共用额度。这是入口保护，不是按账号配额或结果大小限制。

在 v1.1.4 的本地实验中，权限判定记录能关联测试账号，但数据库内置工具轨迹的 HTTP 记录 `user_email` 为空。**现成的解决路径：** `python smoke.py --policy --otel --require-attribution` 用官方 OpenTelemetry Collector 验证原生 OTLP 工具 span 能携带已认证用户。验证关闭入参和出参捕获，并检查工具 span 不含测试令牌或密码；Collector 不对宿主机开端口，实验日志只处理临时数据。

这是成功调用的身份追踪，不是完整审计：拒绝记录、生产端可靠留存、权限和保留周期仍需单独验收。不要上线实验用 debug exporter，也不要用客户端自行提供的身份头补归属。可参照 [ContextForge OpenTelemetry 配置](https://github.com/IBM/mcp-context-forge/blob/v1.1.4/docs/docs/manage/observability/opentelemetry.md) 接入私网内已有受控 Collector；当前默认 Compose 未开启导出。

[保留 Collector 样例](otel-audit.yaml) 用官方组件在受控文件目录写入已归属用户的 `tool.invoke`，丢弃其他 span 和 span 事件，过滤常见入参/出参和凭据字段，配置每文件 5 MiB、最多 8 个历史文件、最长 14 天。该配置只适用受控试点，仍需管理端限制目录权限和评估配额，不能当不可篡改审计仓库。`python otel-audit-smoke.py` 已将合成记录发送到实际 Collector 并验证磁盘输出与字段过滤；现场已用核对过摘要的 Collector 镜像接入私有 Docker 网络（未发布任何端口），审计目录权限为 `0700`。重启后用真实非管理员凭据调用知光和 PMM，读回磁盘记录确认两条调用都能匹配已认证用户与工具名，未发现过滤规则所列的字段或 span events；原入口策略仍通过验收。[现场拒绝事件核查](denial-audit-notes.md) 已确认两个未开放的只读工具被拒且没有执行，但这些虚拟服务可见性拒绝仅在应用日志里留下未带用户的工具提示，未新增身份关联的 RBAC 拒绝记录。本地已用相同 Collector 与合成备份验证 14 天年龄清理（轮转时清除 15 天备份、保留 13 天备份）以及八个备份的数量上限。测试只把大小阈值降为 1 MiB，现场仍为 5 MiB。年龄清理依赖轮转触发，不保证低流量时恰满 14 天即删除，且不覆盖当前活跃文件；若要求定点过期，需独立留存策略。现场自然轮转和完整拒绝追责仍待验收。[管理端访问留痕核查](access-audit-notes.md) 确认当前 1Panel v2.2.5 会记录读取尝试和来源，但缺少管理者身份，而且一次成功读取被标为失败；尚未通过访问审计验收。

### 共享 Redis 验证（仅本机诊断）

`python smoke.py --policy --redis --require-revocation` 启动临时 Redis 和独立 ACL，先验证不能读取/修改其他业务前缀、发布到其他频道或清库，再检查实际网关是否写入自有缓存，以及 Redis 是否拒绝任何网关运行时操作。**网关能启动或工具能调用不代表 Redis 隔离试验通过**：网关可能在部分缓存操作被拒时继续工作。样例 ACL 只供当前版本实验，不能复制到生产。当前严格检查实测未通过：业务工具链路正常，但 ACL 日志记录了 `mcpgw:cache:invalidate`、`plugin:invalidation`、`ratelimit:violations:*` 和额外命令的拒绝。不要照着错误直接放宽生产 ACL；保持内存模式，待评估专用 Redis 端点或厂商对这些固定命名的支持。

### 上游超时与恢复

运行 `python smoke.py --policy --resilience --require-revocation`。仅本地覆盖将网关工具超时设为 2 秒，调用官方 8 秒慢工具，验证及时返回 MCP 错误且同一入口上的健康工具仍可调用。普通部署默认 `TOOL_TIMEOUT=40` 秒；上线前按上游和客户端预算调整，代理读超时留出余量。这是超时验收，不代表已验证跨副本限流、熔断或写入重试策略。

## 可选：隔离 Collector 接收网络

新版 [审计 Compose 覆盖](compose.audit.yaml) 将 Collector 仅放在内部 `audit_only` 网络，不发布端口；网关同时保留默认网络以访问正常上游，入口代理和其他应用容器不加入审计网络。用 `python otel-network-smoke.py` 校验覆盖文件并运行真实容器：审计网络可连接接收器，普通网络即使知道接收器 IP 也不能连接。现场已切换：检查内部网成员只有网关和 Collector，入口代理仍仅在默认业务网络，Collector 无发布端口。重建网关后，试点代理一度返回 502（日志显示 upstream 无路由）；仅重启该独立入口代理后恢复。现网知光 7 / PMM 1 的正负向 canary 均通过，随后抽检到两条新产生、可归属的工具调用，未发现受限字段或事件。维护时把网关重建、代理 DNS 状态复查和新审计落盘验收放在同一变更步骤。现场试点容器入口已经采用 [Docker DNS 限时缓存](nginx-docker-resolver.conf)（5 秒缓存、3 秒解析超时），并复查匿名拒绝和封闭管理路径。`python smoke-docker-dns.py` 在隔离网络内让网关换 IP，验证入口不重启也能转向新地址；不要把此 Docker 内部解析器用于宿主机或 host 网络部署。现场未为测试主动重建网关。本测试不覆盖宿主机或既有 Docker 管理权限。

## 可选：严格审计字段白名单

试点原 Collector 使用敏感字段名称过滤。为默认丢弃未知字段， [严格白名单配置](otel-audit-minimal.yaml) 复用官方 Collector Contrib 的 `transform`，只留下已归属工具的 `user.email`、`tool.name`、`server_id` 和资源 `service.name`，保留标准 trace/span 标识、时间和状态码，但清除状态说明、trace state、scope 自定义字段和事件。需使用 `otel/opentelemetry-collector-contrib:0.120.0@sha256:85ac41c2db88d0df9bd6145e608a3cb023f5d8443868adbfbbf66efb51087917`；不能用旧版 core 镜像直接读取。**已在私有试点上线**：仅重建 Collector，核对网关与入口容器未变、接收网络和端口限制未变；现场两套 SDK 验收通过，独立新目录收到两条可归属的成功记录，字段符合白名单。历史日志保留原目录，不混入新格式。 可通过 [严格审计覆盖](compose.audit-minimal.yaml) 叠在基础配置和普通审计覆盖之后；`CONTEXTFORGE_AUDIT_MINIMAL_DATA` 必须指向与历史数据不同的、已存在且仅所有者可访问的目录。`python otel-network-smoke.py --minimal` 检查最终合并镜像、实际挂载和内部网络，不给 Collector 新增发布端口。

`python otel-audit-smoke.py --minimal` 已验证未知 span/resource/scope 字段和合成状态说明均未落盘，仍能关联调用者与工具，轮转限制仍生效。切换后可在抽检中加 `--strict-fields`，要求实际落盘符合可选方案的 span/resource/scope 字段约束，并阻止未知字段、自由文本状态或链接混入验收。该检查不适用于现网旧版 core 日志。`python smoke.py --pg19 --policy --otel-strict --require-attribution --require-revocation` 在临时网关走完整 SDK，只接受与本轮 SDK 批准调用的 trace ID、调用者、虚拟服务同时匹配，且符合严格白名单的唯一成功记录，并保证旧目录未被写入。随后仅回滚 Collector 到普通覆盖，不重建网关；要求新调用重新写入旧目录并可归属，严格目录内容保持不变。此次演练不保证切换期间没有丢失遥测。白名单限制字段，不证明保留字段的值不含个人信息，也不解决拒绝归属或不可篡改留存；仅允许可信 gateway 连接 Collector。

## 审计记录抽检

仅在已授权管理端，对现场数据目录或短期受控副本运行 `python check-audit.py <审计目录> --expect-tool <实际发布工具名>`，可重复传 `--expect-tool`。变更后验收时用 `--since <本轮调用开始的 ISO 8601 时间，含时区>`，避免旧记录让没有新落盘的变更误判通过；以 span 的开始时间判断，不是文件写入时间。回看某一次验收时可再加 `--until <结束时间，含时区>`，形成左闭右开的窗口，避免后续调用填补前次验收缺失。若每个预期工具只发起一次，可加 `--expect-single`；发现一次以上符合所有过滤条件的记录即报歧义，不任意选一条。现场使用逐服务报告窗口和精确账号/路由，两套验收均恰好匹配一条。单条匹配本身仍不是逐请求关联。若调用方已生成该次诊断专用的 W3C `traceparent`，可通过 `--trace-file <受保护的单行 trace ID 文件>` 再匹配记录，不输出 ID。现场一次知光只读诊断验证了上游追踪 ID 到严格审计的传播；trace ID 不是身份凭据，仍应与认证调用者、虚拟服务、工具和时间一起核验，一键验收可显式加 `--trace-audit --report <受保护报告>`，为两个批准调用分别生成独立的追踪 ID；不标记握手、目录或拒绝请求，不打印 ID。现场两边均验证为精确匹配一条成功记录；默认报告不含追踪 ID。带追踪的通过报告可用 [一键报告核对](verify-pilot-audit.py) 与一个严格日志文件核对：指定受保护状态目录、报告路径和信任的 origin，经 stdin 提供已授权日志；无需额外创建账号或 trace 文本文件。若两个服务的记录跨轮转文件，可在受信管理主机直接指定 `--audit-directory <严格审计目录>`，合并核对活跃与最多 8 个轮转文件；每个文件只读一次，两个服务共用同一批内存输入，不保证跨文件原子快照；Linux 上可加 `--owner-only --reject-extended-acl`，不拼接、不复制原日志。两个服务复用同一个 Reader，账号从主清单读取，PMM 清单无需重复存放；若重复声明且冲突则失败。异常窗口、重复 trace 和缺失/重复证据均失败。现场用现有清单和严格日志验证两套报告结果均精确匹配。若要证明是本轮验收身份写入，将预期已认证账号通过 stdin 提供并加 `--actor-stdin`，需至少列一个 `--expect-tool`；其他账号即使同时成功也不能满足预期工具。要证明预期调用成功，还应加 `--require-success`，只接受 OTLP 明确的 `OK` 状态；同名工具的失败或未设置结果不能填补缺失。用 `--expect-route <工具名>=<虚拟服务 ID>` 还可要求同一条记录上的服务归属正确；现场两组匹配通过，对调服务 ID 后正确失败。时间窗口内的违规字段仍全量检查，不因筛选账号或调用结果而跳过。需要验证所读文件是否留有过期明细时，可加 `--max-record-age-days 14`；它按 span 开始时间检查全部输入，包括本轮 `--since` 之外和活跃文件里的记录，只告警、不删除。Collector 的轮转清理并非每条记录到期即删除；此检查不能替代持久留存策略。脚本只输出计数（归属缺失、受限字段、损坏记录、缺少预期工具），不打印调用者、业务结果或原始日志；同时检查 1 个活跃文件和最多 8 个轮转文件、单文件 5 MiB 范围。读取失败、文件非普通文件、数据不合规均退出非零。已授权管理通道可通过 `--audit-stdin` 将一个最多 5 MiB 的文件直接送入检查器，无需落地副本；此模式不能与 `--actor-stdin` 同时使用；若还需精确匹配调用者，可用 `--actor-file <受保护的单行账号文件>`，不把账号放进命令行或输出，也不需要保存日志副本。此模式不能代替管理访问留痕。现场已用此方式再次验证新严格审计目录中的两条预期成功记录：预期调用者与两个虚拟服务同时匹配，替换为无关账号后两项都正确失败；日志原文未写入本地副本。不要上传或长期复制原始审计日志，使用完按管理规程清理检查副本。

现场从权限为 `0700` 的目录抽检：一份文件，四条带调用者的工具调用，两个预期只读工具均存在，受限字段检查为零；把不存在的工具列为必验项时返回非零。这个检查验证已保留记录的形状和覆盖样本，不证明未丢记录、拒绝归属或日志访问留痕。

## 部署后的真实客户端验收

[SDK canary](sdk-canary.py) 复用固定网关镜像内的官方 MCP SDK，不依赖手写 JSON-RPC 客户端。它从同一个 HTTPS 客户端域名检查匿名握手被拒（一键现场验收要求 `401` 到达认证层，来源层 `403` 不算通过，并停止后续带凭据请求）、全局 `/mcp` 和管理路径返回 404，核对**完整分页工具集合与批准清单完全一致**，然后只调用指定的只读工具，不打印返回正文或凭据。提供了 [运行包装脚本](canary.example.sh)：在本目录设置 `MCP_CANARY_URL`、`MCP_CANARY_TOOL` 和受信证书的绝对路径 `MCP_CANARY_CA_FILE`（只读挂载）；必要时设置 `MCP_CANARY_ARGUMENTS` 为 JSON 对象；将现有非管理员凭据从密钥管理器直接经 stdin 注入，参数逐个传入工具的实际发布名（可能带上游前缀）。

```sh
# secret-provider 为示意，替换成已授权的凭据读取命令。
secret-provider | sh ./canary.example.sh approved_tool_name another_approved_tool
```

直接运行 SDK canary 时可重复传 `--expect-denied <已知未开放的只读诊断工具>`：该工具必须即使误开放也不会写数据，且 SDK 验收要求固定版本 ContextForge 返回与该工具名精确匹配的 `Unknown tool` 工具错误；超时、普通上游失败、认证错误均不能替代这一证据；已批准工具禁止作为此参数。现场负向样本为知光的建议查询与 PMM 的身份查询，不使用写接口或通用 SQL。不要从管理员凭据或业务鉴权令牌借用测试身份。成功只代表该地址、该用户与所选工具通过，不能代替跨团队和撤权验收、真实 DNS/TLS 审核或生产审计验收。

已建立试点的受信工作站可用 [一键验收](run-pilot-checks.py)：`python run-pilot-checks.py --origin <已授权的私有 HTTPS origin>`（或通过 `MCP_PILOT_ORIGIN` 提供）从本机受保护目录读取已有证书和 Reader 凭据，检查令牌和服务器叶证书的到期窗口（证书默认提前 14 天预警，可用 `--tls-warn-days` 调整），并通过固定镜像，按两套不能由清单扩权的白名单运行知光与 PMM 的正、负用例。现场清单和审计核对报告使用同一套解析规则：限制大小、拒绝重复字段和符号链接。任何超期、策略偏差或调用失败返回非零。若握手和清单通过但实际调用返回 `Unknown tool`，不要视为通过，也不要通过刷新或放宽权限掩盖问题。先用只读检查比对虚拟服务关联、工具及上游的 `enabled` / `reachable`，并分别核对上游 `/health`；健康接口正常不能证明网关可执行工具。验收脚本分别输出握手、完整目录和只读调用耗时；可选 `--approved-call-budget <秒>` 只约束客户端等待代表只读调用，触发后报告 `client_call_budget`。这不是服务端取消保证，也不会调整网关超时、重试或生产客户端配置。调用失败仅输出固定类别或 SDK 异常类型，不输出上游消息、正文、凭据。[现场分层诊断](upstream-incident-notes.md)记录了知光公网动态路由与 PMM 网关容器至上游的不同故障边界。不要把本机试点文件复制到 Git、公共 runner 或其他机器。可加 `--report <受保护状态目录下的新 pilot-report-*.json>` 保存聚合证据，含整体与各服务的 UTC 起止时间、令牌和证书到期窗口判断、两个服务结果、阶段耗时和固定枚举的失败类别（无法识别则写 `unclassified`），不保存私有入口、工具返回、身份或凭据；已存在文件不覆盖；POSIX 新报告以 `0600` 创建；读取状态清单、报告或 Reader 文件时禁止组/其他人权限及额外硬链接，并要求与状态目录同属主。旧 POSIX 报告若权限过宽，先经受信管理流程收紧权限，再验收。Windows 仍依赖受保护状态目录的 ACL。单个子进程超时仍会检查另一个服务，报告和退出码会保留失败，不掩盖间歇性故障。此命令不是定时任务、自动轮换或拒绝审计修复。

## 凭据与证书寿命检查

[私有入口证书检查](check-pilot-tls.py) 可在受信工作站运行：`python check-pilot-tls.py --origin <私有 HTTPS origin> --ca-file <受信试点 CA 文件> --warn-days 14`。只做 TLS 握手，使用显式 CA 验证链和主机名/IP，不读取令牌。证书临近到期返回 1；信任校验或握手失败返回 3。一键验收在 TLS 未验证时不读取 Reader 凭据、不启动带认证的 canary，报告标记 `tls_not_verified`；仅临期但已验证的证书仍会执行工具验收，并保留整体预警。报告的是服务器叶证书有效期；用 `python check-ca-window.py <信任包> --warn-days 14` 检查信任包内最早到期的证书及实际 CA 数量。现网试点的受信文件是固定的自签服务端证书，没有 `CA:TRUE`，与线上叶证书同时到期；它不是独立的 CA。若部署明确要求信任包只含 CA，加 `--require-ca`。此工具只读文件，不替代实际 TLS 握手。`python tls-rotation-smoke.py` 用 OpenSSL 和仅监听 loopback 的临时服务验证两条路径：常规换 CA 时先分发双 CA；从现场现用的固定叶证书迁移到 CA 签发时，过渡信任包必须包含旧自签叶证书和新 CA（过渡期间不能要求包内全是 CA）。切换服务端证书前确认全部客户端已获取过渡包；工作站可用一键验收的 `--candidate-trust-file <受保护状态目录下的独立 PEM>` 同时测试 TLS 和官方 SDK，不覆盖现用信任文件。切换后用新证书跑完 MCP 验收，再移除旧信任。回滚期间保留过渡包，回滚服务端证书后复验。本演练不会轮换现场证书。

现场 Reader 使用团队范围的短期 canary token，PMM 使用独立 Viewer 短期 token；二者均自目标服务读取到到期依据。最近一次只读对账用现用 Reader 的令牌 ID 选择厂商签发记录，核对账号、团队范围、启用状态、未过期及到期秒值均一致；没有把未验证的 JWT 声明当作认证，也未读取或输出数据库中的其他凭据。此对账未复核 PMM Viewer 的签发记录。最近一次以专用 Viewer 直接验证 `pmm_whoami` 返回 Viewer、`pmm_list_services` 成功，Grafana 的服务账号令牌清单则明确返回 403；这证明凭据可用且没有被授予发行管理权限，不能将其当作发行端到期对账。发行端对账应使用独立的已授权管理路径，不提升 Viewer。PMM 候选令牌可经 stdin 交给 [上游探针](upstream-network-probe.py) 的 `--token-stdin --require-viewer`，在固定镜像内验证 Viewer 角色、响应所报告的写能力关闭和实际服务列表查询，不覆盖现场令牌。已用现有 Viewer 实测通过；这不代表候选发行、切换、撤销或完整权限盘点已经完成。工作站在受系统 ACL 保护的本地试点目录另存了只含 `reader` / `pmm_viewer` 两个 ISO 8601 到期时间的 `credential-expiry.json`，不入库。`python check-expiry.py <元数据路径> --warn-days 3` 只需此文件即可检查，临近到期或过期返回 1，元数据不可验证返回 3。它不连接服务器、不读取令牌、也不自动轮换。一键验收遇到元数据不可验证或检测超时，不读取 Reader 令牌或发出认证请求，并记录 `credential_metadata_invalid`；元数据有效但处于预警窗口时，仍会验收工具，整体返回非零。轮换时先发新凭据、验证 Viewer 和完整客户端链路，再撤旧，最后更新元数据，不能把到期报告当作服务器端仍有效的证据。

Reader 轮换可用 `python smoke.py --policy --rotate-reader --require-revocation` 在隔离环境演练：通过官方接口签发两个同团队、有限期的非管理员令牌，重叠期间各自调用成功；吊销旧令牌后明确拒绝旧凭据，新凭据继续工作。现场签发后的候选 Reader 令牌可从受保护凭据提供器经 stdin 交给 `python run-pilot-checks.py --origin <私有 HTTPS origin> --reader-token-stdin`，在完全不覆盖现用令牌的情况下验证两套入口。不要把令牌放到命令行参数、环境变量、输出或报告中；到期检查仍读取已记录的寿命元数据，不从候选令牌推断有效期，候选到期时间须从发行端单独验证。该操作不进行生产签发/撤销，也不验证 PMM Viewer 轮换。现场轮换仍走受信管理路径，不能让普通客户端访问 `/tokens` 或 `/auth/email/login`。

## 交接与上线判定

先看[私有试点验收边界](pilot-release-gates.md)：区分已经现场复验的只读能力、隔离演练结果和仍未验证的生产要求。

| 验收项 | 当前证据 | 上线前要求 |
| --- | --- | --- |
| 只读策略与入口隔离 | 现场知光 7 / PMM 1，官方 SDK 正负向通过 | 扩入口、换版本或变更工具后重跑 |
| 退组撤权与灾备 | 本机从备份恢复后，已移除成员仍被拒 | 现场恢复、撤权重放与 RPO/RTO 待验 |
| PostgreSQL 非管理员迁移 | 现场独立库、非管理员角色迁移后网关健康 | 定期备份和独立恢复演练待验 |
| Redis | 共享 ACL 实验未通过；现场单实例内存缓存 | 不放宽既有业务 Redis ACL |
| 上游超时与审计 | 本机超时后恢复；现场 OTLP 已留存成功调用 | 全量拒绝身份归属、访问留痕、现场长期留存待验 |

PR 门禁运行 `python -B -m unittest discover -s ops/contextforge -p 'test_*.py' -v`，只用标准库、合成数据，不读取受控工作站或现场凭据，不接现场服务。[容器隔离回归](../../.github/workflows/mcp-pilot-smoke.yml) 在运维目录或该工作流有变更时使用 GitHub 托管 runner 和固定摘要镜像，验证入口限流/体积限制/脱敏计时、Docker DNS 更新、Collector 网络隔离；另一作业运行 `--policy --restore --rotate-reader --require-revocation`，使用临时 PostgreSQL 测试备份恢复、重新启动后的许可与拒绝，以及 Reader 令牌轮换；审计作业用合成 OTLP 检查现网配置和严格白名单备选配置的脱敏、轮转数量及历史文件清理；慢上游作业用 PostgreSQL 19 和临时 Collector 验证调用超时、健康工具随后可用，以及厂商 OTLP 能记录成功调用者。工作流为只读权限，不部署，不调用现场 MCP。

本机完整回归命令：`python smoke.py --policy --otel --resilience --require-attribution --require-revocation`。没有已授权部署入口、没有专用数据库连接或没有目标 HTTPS 入口时，不执行线上迁移、配置或切换。

## 工具接入与验收

- 先在管理界面注册知光 `https://mcp.chenmilin.xyz/mcp`（Streamable HTTP，无上游凭证）。为试点建立专用团队，上游与 `zhiguang-read` 虚拟服务都设为团队可见，避免把“仅所有者可用”的私有服务当成团队共享，仅关联 `search_posts`、`get_post`、`get_post_markdown`、`get_feed`、`list_news`、`list_news_channels`、`get_site_directory`。用实际同步到网关的工具名（可能带前缀）核对清单。
- 再注册 PMM `https://pmm-mcp.chenmilin.xyz/mcp`，上游只配专用只读 Grafana Token，先只放行 `pmm_list_services`，不要引入通用 SQL 工具。客户端只拿网关自己的非管理员凭证；不要将客户端 Bearer 透明传给上游，不在工具参数中传密钥。暂不接业财、Magpie 或任何写接口。
- 让试点用户用 [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) 或现有客户端连 `https://<试点域名>/servers/<虚拟服务 ID>/mcp`。确认匿名请求被拒绝；低权限账号只能列出并调用授权工具；未入白名单的工具、全局 `/mcp`、其它虚拟服务和管理 API 均不能被该身份调用。工具筛选不代替后端的对象级授权。
- 分开验收 RBAC 判定日志与工具调用审计。`PERMISSION_AUDIT_ENABLED` 记录身份与权限判定，不等于每次调用都记录工具名及业务结果。上线前查证允许和拒绝的实际调用能否按调用者、工具、时间和结果追踪，并确保凭证和业务正文不落日志。再验证上游超时与限流；任何业务写入仍需后端授权、确认与幂等。
- 知光、PMM 现有公网入口仍保持不变：此试点只能治理经网关的流量，不能限制已有入口的直连请求。正式切换前单独决定哪些旧入口保留公开、哪些上游要限制仅网关访问。

参考：[固定版本配置示例](https://github.com/IBM/mcp-context-forge/blob/v1.1.4/.env.example) · [固定版本快速开始](https://github.com/IBM/mcp-context-forge/blob/v1.1.4/README.md)。
