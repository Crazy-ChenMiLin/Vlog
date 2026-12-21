import type { McpServiceStatus, ServicesStatusResponse, SiteServiceStatus } from "@/types/serviceStatus";

export const SERVICES_STATUS_ENDPOINT = "https://mcp.chenmilin.xyz/status";

/**
 * 站点与 MCP 的实时状态：由知光 MCP Worker 服务端探测，
 * 浏览器不持有任何上游凭据。失败时由页面降级为“状态未知”。
 */
export const fetchServicesStatus = async (signal?: AbortSignal): Promise<ServicesStatusResponse> => {
  const response = await fetch(SERVICES_STATUS_ENDPOINT, {
    signal,
    cache: "no-store",
    headers: { Accept: "application/json" }
  });
  if (!response.ok) {
    throw new Error(`服务状态接口返回 HTTP ${response.status}`);
  }
  const data = (await response.json()) as ServicesStatusResponse;
  if (!data || data.ok !== true) {
    throw new Error("服务状态接口响应异常");
  }
  return data;
};

export type { McpServiceStatus, SiteServiceStatus };
