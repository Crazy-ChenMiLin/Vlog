import { ApiError, apiFetch } from "./apiClient";
import type { AdminAgentConversations, AgentConversation, AgentConversationDetail, AgentCreateRequest, AgentSendRequest } from "@/types/agentWorkspace";

const base = "/api/v1/agent-workspace";
const ownerPath = `${base}/conversations`;
const adminPath = `${base}/admin/conversations`;

type RequestScope = { accessToken: string; signal: AbortSignal };
type AdminQuery = { ownerId: string; page: number; size: number };

export const agentWorkspaceService = {
  list: (scope: RequestScope) =>
    apiFetch<AgentConversation[]>(ownerPath, { ...scope, cache: "no-store" }),
  create: (body: AgentCreateRequest, scope: RequestScope) =>
    apiFetch<AgentConversation>(ownerPath, { ...scope, method: "POST", body, cache: "no-store" }),
  get: (id: string, scope: RequestScope) =>
    apiFetch<AgentConversationDetail>(`${ownerPath}/${encodeURIComponent(id)}`, { ...scope, cache: "no-store" }),
  send: (id: string, body: AgentSendRequest, scope: RequestScope) =>
    apiFetch<AgentConversationDetail>(`${ownerPath}/${encodeURIComponent(id)}/messages`, { ...scope, method: "POST", body, cache: "no-store" }),
  adminList: ({ ownerId, page, size }: AdminQuery, scope: RequestScope) => {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    if (ownerId) query.set("ownerId", ownerId);
    return apiFetch<AdminAgentConversations>(`${adminPath}?${query}`, { ...scope, cache: "no-store" });
  },
  adminGet: (id: string, scope: RequestScope) =>
    apiFetch<AgentConversationDetail>(`${adminPath}/${encodeURIComponent(id)}`, { ...scope, cache: "no-store" })
};

export const agentWorkspaceError = (cause: unknown, fallback: string) => {
  if (cause instanceof ApiError) {
    switch (cause.status) {
      case 400: return "请检查输入后重试";
      case 401: return "登录已过期，请重新登录";
      case 403: return "没有查看权限";
      case 404: return "会话不存在或不可访问";
      case 409: return "会话正在运行，请稍后刷新";
      case 413: return "会话已达到容量上限，请新建会话";
      case 429: return "请求太频繁，请稍后再试";
      case 503: return "Agent 暂不可用，请稍后再试";
    }
  }
  return fallback;
};
