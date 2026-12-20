/**
 * MCP 服务目录（静态数据）：新增/下线 Cloudflare Worker MCP 时更新此数组。
 * 页面 `/mcp` 只做展示，不依赖后端。
 *
 * `healthUrl` 由浏览器跨域读取，必须允许站点来源（当前两个 Worker 的 `/health` 都返回
 * `Access-Control-Allow-Origin: *`）；跨域失败、超时或字段不符时页面降级为状态未知/检测超时/响应异常，不影响接入地址展示。
 * `healthService` / `expectedTools` 与对应部署冒烟的 `/health` 断言保持一致：
 * - 知光 MCP：部署冒烟只断言 `ok`（`/health` 实际返回 ok/service/version/tools，工具数随 OpenAPI 变化，不写死）；
 * - PMM MCP：部署冒烟断言 `ok`、`service === "pmm-mcp"`、`tools === 20`。
 */
export type McpServiceItem = {
  id: string;
  name: string;
  icon: string;
  categoryLabel: string;
  description: string;
  endpoint: string;
  auth: string;
  healthUrl?: string;
  healthService?: string;
  expectedTools?: number;
  toolText?: string;
  docsPath?: string;
  docsUrl?: string;
  repoUrl?: string;
};

export const MCP_SERVICES: McpServiceItem[] = [
  {
    id: "zhiguang",
    name: "知光 MCP",
    icon: "✨",
    categoryLabel: "内容与接口",
    description: "把知光社区的内容检索、阅读、发布、资讯与市集等接口工具接进 AI 客户端，工具目录由 OpenAPI 自动生成。",
    endpoint: "https://mcp.chenmilin.xyz/mcp",
    auth: "公开工具免登录，账号工具用 Bearer accessToken",
    healthUrl: "https://mcp.chenmilin.xyz/health",
    docsPath: "/developers",
    repoUrl: "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/zhiguang_mcp"
  },
  {
    id: "pmm",
    name: "PMM MCP",
    icon: "📊",
    categoryLabel: "数据库监控",
    description: "只读查询 PMM 的慢 SQL 排行与查询详情、PromQL 指标、服务状态、告警、静默、仪表盘与标注。",
    endpoint: "https://pmm-mcp.chenmilin.xyz/mcp",
    auth: "Bearer PMM 服务账号令牌",
    healthUrl: "https://pmm-mcp.chenmilin.xyz/health",
    healthService: "pmm-mcp",
    expectedTools: 20,
    docsUrl: "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/pmm_mcp"
  },
  {
    id: "magpie-memory",
    name: "Magpie Memory",
    icon: "🧠",
    categoryLabel: "记忆与上下文",
    description: "跨 Agent 共享的项目记忆：检索上下文与规则，保存偏好、事实、流程，或遗忘已失效的条目。",
    endpoint: "https://api.chenmilin.xyz/mcp/magpie/memory",
    auth: "Bearer Magpie 网关密钥",
    toolText: "记忆读写"
  }
];
