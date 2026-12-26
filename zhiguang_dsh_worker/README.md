# 知光 DSH 执行服务

知光后端调用的内部服务，不是 DSH Web，不应开放给浏览器。知光后端负责验证登录、会话及管理员权限、写入数据库；本服务不保存用户历史，也不根据请求中的账号 ID 构造本地路径。每次调用都启动一个固定版本的 DSH SDK 子进程，其工作目录与 DSH_HOME 是临时私有目录，结束后清理。默认最多同时处理 4 次请求，单次 DSH 执行限时 25 秒。

## 本地开发

使用 Node.js 24.22.3+（24 系列）或 26.13.1+，在这个目录运行 `npm ci` 和 `npm test`。`npm test` 中的真实 DSH 测试需设置 `ZG_DSH_CLI` 为已安装的 `@deepseek-ai/dsh@0.3.0-rc.5` 的 CLI JS 入口；它启动本地模拟模型响应，不需要实际模型凭据。普通测试使用合成 JSON-RPC 进程检查协议失效和权限限制。

## 部署边界

- `docker build --platform linux/amd64 -t zhiguang-dsh-worker:<revision> .` 使用固定 Node 基础镜像和仓库锁文件；构建不执行 npm 依赖生命周期脚本。镜像已指定非 root UID。运行使用只读根文件系统与 `/tmp` 可写 tmpfs（`noexec,nosuid,nodev`）；运行器从镜像直接加载原生模块，不复制到临时目录执行。
- 独立非 root Linux 服务或容器。禁止挂载宿主机工作区、管理 DSH_HOME、Docker socket、SSH 目录或个人文档；仅向受控模型地址放行必要出站网络。只读根文件系统，独立可写临时目录，配置资源限制。临时目录与关闭工具是补充措施，不能把 Node 子进程当 OS 沙箱。
- `BIND_HOST` 缺省 `127.0.0.1`，`PORT` 缺省 `18740`。后端若跨主机调用，要使用受控私网及 TLS；不要公开 Worker 监听或暴露 DSH 管理页面。
- 由部署的密钥管理注入 `AGENT_WORKSPACE_WORKER_TOKEN`（随机、至少 32 个可见 ASCII 字符）和 `DEEPSEEK_API_KEY`。令牌只供知光后端使用。可选 `DSH_MODEL` 和 HTTPS `DEEPSEEK_BASE_URL`，仅允许管理端设置。
- 知光后端默认不启用 Worker。数据库迁移、后端与 Worker 健康验收通过后，再配置对应的 endpoint 与 bearer token 并启用。不要使用现有管理员实例的密钥或工具。

本服务支持旧版文字会话与 `project-text` 任务。项目任务只接收服务端验证过的身份、项目 ID 和单条指令；不接收历史、文件路径或宿主目录，也不把账号或项目 ID 传入模型。模型回复的正文由知光后端保存为项目下的文本文件，执行失败不生成文件。锁定的 SDK 配置不注册 Shell、文件读写、MCP 或目录工具。运行器同时检查模型请求日志中的工具列表，拒绝工具事件和未完成回合，不返回 SDK 日志或内部异常。
