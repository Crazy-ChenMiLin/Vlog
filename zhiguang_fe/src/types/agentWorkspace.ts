export type AgentCreateRequest = { title: string };
export type AgentSendRequest = { content: string };

export type AgentConversation = {
  id: string;
  title: string;
  updatedAt: string;
};

export type AgentConversationDetail = AgentConversation & {
  messages: { id: string; role: "user" | "assistant"; content: string; createdAt: string }[];
  running: boolean;
};

export type AdminAgentConversations = {
  items: (AgentConversation & { ownerId: string })[];
  total: number;
  page: number;
  size: number;
};
