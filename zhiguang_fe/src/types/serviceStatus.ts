export type ServiceStatus = "online" | "offline" | "timeout" | "invalid" | "unconfigured" | "current";

export type McpServiceStatus = {
  id: string;
  status: Exclude<ServiceStatus, "current">;
  httpStatus?: number | null;
  tools?: number | null;
  latencyMs?: number | null;
  authRequired?: boolean;
};

export type SiteServiceStatus = {
  id: string;
  status: ServiceStatus;
  httpStatus?: number | null;
  latencyMs?: number | null;
};

export type ServicesStatusResponse = {
  ok: boolean;
  checkedAt?: string;
  mcp?: McpServiceStatus[];
  sites?: SiteServiceStatus[];
};
