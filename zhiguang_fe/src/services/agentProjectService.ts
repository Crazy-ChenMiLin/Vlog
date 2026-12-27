import { ApiError, apiFetch } from "./apiClient";
import type { AdminAgentProjects, AgentProjectCreateRequest, AgentProjectDetail, AgentProjectFile, AgentProjectSummary, AgentTaskCreateRequest } from "@/types/agentProject";

const base = "/api/v1/agent-workspace";
const projects = `${base}/projects`;
const admin = `${base}/admin/projects`;
const projectPath = (root: string, id: string) => `${root}/${encodeURIComponent(id)}`;
const filePath = (root: string, id: string, fileId: string) => `${projectPath(root, id)}/files/${encodeURIComponent(fileId)}`;

type Scope = { accessToken: string; signal: AbortSignal };
export type AdminProjectQuery = { ownerId: string; page: number; size: number };

async function read<T extends { id: string }>(path: string, id: string, scope: Scope) {
  const result = await apiFetch<T>(path, { ...scope, cache: "no-store" });
  if (result?.id !== id) throw new Error("Unexpected Agent workspace resource ID");
  return result;
}

export const agentProjectService = {
  list: (scope: Scope) => apiFetch<AgentProjectSummary[]>(projects, { ...scope, cache: "no-store" }),
  create: (body: AgentProjectCreateRequest, scope: Scope) =>
    apiFetch<AgentProjectSummary>(projects, { ...scope, method: "POST", body, cache: "no-store" }),
  get: (id: string, scope: Scope) => read<AgentProjectDetail>(projectPath(projects, id), id, scope),
  run: async (id: string, body: AgentTaskCreateRequest, scope: Scope) => {
    const result = await apiFetch<AgentProjectDetail>(`${projectPath(projects, id)}/tasks`, { ...scope, method: "POST", body, cache: "no-store" });
    if (result?.id !== id) throw new Error("Unexpected Agent workspace project ID");
    return result;
  },
  getFile: (id: string, fileId: string, scope: Scope) => read<AgentProjectFile>(filePath(projects, id, fileId), fileId, scope),
  adminList: ({ ownerId, page, size }: AdminProjectQuery, scope: Scope) => {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    if (ownerId) query.set("ownerId", ownerId);
    return apiFetch<AdminAgentProjects>(`${admin}?${query}`, { ...scope, cache: "no-store" });
  },
  adminGet: (id: string, scope: Scope) => read<AgentProjectDetail>(projectPath(admin, id), id, scope),
  adminGetFile: (id: string, fileId: string, scope: Scope) => read<AgentProjectFile>(filePath(admin, id, fileId), fileId, scope)
};

export function agentProjectError(cause: unknown, fallback: string) {
  if (cause instanceof ApiError) {
    switch (cause.status) {
      case 400: return "请检查输入后重试";
      case 401: return "登录已过期，请重新登录";
      case 403: return "没有访问权限";
      case 404: return "项目或文件不存在，或不可访问";
      case 409: return "项目已有运行中的任务，请刷新工作区";
      case 413: return "项目已达到容量上限";
      case 429: return "请求太频繁，请稍后再试";
      case 503:
        return typeof cause.data === "object" && cause.data !== null && "message" in cause.data
          && cause.data.message === "项目工作台暂未启用"
          ? "项目工作台尚未开放。历史会话仍可查看。"
          : "Agent 工作台暂不可用，请稍后再试";
    }
  }
  return fallback;
}
