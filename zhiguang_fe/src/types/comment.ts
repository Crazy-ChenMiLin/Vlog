export type CommentItem = {
  id: number | string;
  postId: number | string;
  userId: number | string;
  authorType?: "USER" | "AGENT" | string;
  replyCommentId?: number | string | null;
  replyToNickname?: string | null;
  content: string;
  nickname: string;
  avatar?: string;
  createTime: string;
  replies?: CommentItem[];
};

export type CreateCommentRequest = {
  // Snowflake IDs exceed JavaScript's safe integer range; keep them as strings.
  postId: string;
  content: string;
};
