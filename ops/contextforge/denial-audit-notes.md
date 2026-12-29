# 现场拒绝事件核查（ContextForge v1.1.4）

在后端已经部署的私有试点，通过已校验 TLS 的客户端入口，使用非管理员、团队范围内的 Reader 截止期凭据，对知光与 PMM 各发起一次白名单外的**只读**工具调用。两项均返回 JSON-RPC 工具错误；匿名握手返回认证拒绝。没有尝试写工具、修改授权、开启请求正文采集或调整试点网络。

| 观察位置 | 白名单外调用实测 |
| --- | --- |
| 客户端 | HTTP 200 的 `isError: true`，不能只凭 HTTP 状态判断成功 |
| ContextForge 应用日志 | 两条 `Unknown tool requested`，含工具、时间、请求及 trace/span 字段，记录本身未包含认证用户 |
| 专用 PostgreSQL `permission_audit_log` | 用只读事务按 Reader 查询前后计数：这两次没有产生新的拒绝记录 |
| 私有 OTLP 落盘 | 没有把这两个被拒工具当成已执行调用留存 |

这属于**虚拟服务工具可见性判定**，不同于 `tools.execute` RBAC 拒绝。该版本的 [Streamable HTTP transport](https://github.com/IBM/mcp-context-forge/blob/v1.1.4/mcpgateway/transports/streamablehttp_transport.py) 把该类错误写为 `Unknown tool requested`，并返回工具错误；[工具服务](https://github.com/IBM/mcp-context-forge/blob/v1.1.4/mcpgateway/services/tool_service.py) 在启动 `tool.invoke` span 之前就会拒绝不属于虚拟服务的工具。不能用成功调用的 trace、日志里有 trace 字段、或 RBAC 中其他类别的拒绝来证明该条工具拒绝已归属到用户。

本地容器和 PR 恢复回归也通过官方 SDK 检查这个精确拒绝信号。夹具的诊断工具已注册到上游，但不属于该虚拟服务；普通调用错误、超时或认证错误都不会让白名单检查通过。这验证策略行为，不填补审计缺口。

## 严格 Collector 上线后的逐调用复查

用新生成的 W3C `traceparent` 和现有 Reader 对知光一项不在白名单的只读工具发起一次请求。客户端收到精确 `Unknown tool`；网关结构化日志恰有一条同 trace 的拒绝，但没有预期认证用户；严格 Collector 没有该 trace 的 span。没有输出 trace ID、账号或原始记录。可确认这次请求和应用日志的关联，不能把客户端提供的 trace 当作拒绝身份，也不能据成功调用的追踪支持推断拒绝已合规。

严格 Collector 的隔离回归也复制这个边界：同账号、同虚拟服务分别发送批准调用与带独立 trace 的只读拒绝请求。逐次比较 Reader 权限审计计数：可见性拒绝前后不递增。进一步拆分退组操作与紧接着被拒的调用，两者各自的新增拒绝数也都是 0。进一步对管理请求做前后差分：同一 Reader 直接访问隔离网关的用户管理读取接口被拒，恰好新增 1 条归于该 Reader 的权限拒绝记录。它解释了整体汇总出现的那一条，但不能用来证明退组或工具可见性拒绝被记录；此前基于汇总的判断已纠正。退组后的访问实际被阻断。另用随机未注册只读夹具名对照：未注册和已注册但不属于虚拟服务的工具都返回同样的 `Unknown tool` 结果结构，且均未增加该 Reader 的 RBAC 拒绝计数或产生严格留存 span。拒绝 trace 不能满足成功抽检；如果后续厂商版本改变这一行为，回归会要求重新审查，而不是把新记录直接视为合规归属。

## 厂商跟踪与替换条件

厂商已有 [IBM ContextForge #7799](https://github.com/IBM/mcp-context-forge/issues/7799)，与这里的工具解析失败发生在预调用插件之前一致，目前仍开放。其提议是新增观察型失败 hook；提案包含的参数和请求头不应原样写入审计。另一个 [#7063](https://github.com/IBM/mcp-context-forge/issues/7063) 涉及插件阻断和 RBAC，关联 [PR #7194](https://github.com/IBM/mcp-context-forge/pull/7194) 已关闭且未合并。两者不能互相替代；查询时最新正式版仍为 v1.1.4。没有安装未发布代码或改变试点策略。

厂商候选版本或插件具备支持后，先在隔离回归中要求：对同一认证 Reader 的批准调用、虚拟服务外但已注册的只读工具及不存在的只读工具做对照；拒绝记录应由服务端生成并包含认证用户、虚拟服务、工具和拒绝结果。客户端响应与目录隔离不变，不采集请求正文、令牌或认证头；保留退组 RBAC 的独立验证。通过后才考虑替换现有缺口检查，不以 HTTP 200、日志近似对时或预调用插件存在本身放行。

生产验收应保留这个缺口：若需要合规级拒绝追责，要求同一个拒绝事件可可靠关联到认证账号、工具、时间和结果，并通过真实链路回归。不要依靠客户端提供的用户头、时间近似拼接记录、或开启全请求体日志。试点此前已验证的成功调用 OTLP 留存不受此结论影响。
