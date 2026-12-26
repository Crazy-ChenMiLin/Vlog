export type AgentProjectCreateRequest = { title: string };
export type AgentTaskCreateRequest = { instruction: string };

export type AgentProjectSummary = { id: string; title: string; updatedAt: string };
export type AgentFileSummary = { id: string; name: string; createdAt: string };
export type AgentProjectFile = AgentFileSummary & { content: string };
export type AgentProjectTask = {
  id: string;
  instruction: string;
  status: "running" | "succeeded" | "failed";
  createdAt: string;
  fileId?: string | null;
};
export type AgentProjectDetail = AgentProjectSummary & {
  files: AgentFileSummary[];
  tasks: AgentProjectTask[];
};
export type AdminAgentProjects = {
  items: (AgentProjectSummary & { ownerId: string })[];
  total: number;
  page: number;
  size: number;
};
