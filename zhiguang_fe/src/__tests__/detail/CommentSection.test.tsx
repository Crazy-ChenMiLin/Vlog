import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CommentSection from "@/components/common/CommentSection";
import { commentService } from "@/services/commentService";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "201", nickname: "张三" },
    tokens: { accessToken: "token-123" }
  })
}));

vi.mock("@/services/commentService", () => ({
  commentService: {
    list: vi.fn(),
    create: vi.fn()
  }
}));

const mockedCommentService = vi.mocked(commentService);

describe("CommentSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("将 @知光 的回复嵌套展示在触发评论下方并标注回复对象，且不提供普通回复按钮", async () => {
    mockedCommentService.list.mockResolvedValueOnce([
      {
        id: "10",
        postId: "1001",
        userId: "201",
        authorType: "USER",
        content: "@知光 请帮我总结要点",
        nickname: "张三",
        createTime: "2026-12-16T10:00:00Z",
        replies: [
          {
            id: "12",
            postId: "1001",
            userId: "999999999",
            authorType: "AGENT",
            replyCommentId: "10",
            replyToNickname: "张三",
            content: "本文主要讲了三个要点。",
            nickname: "知光 Agent",
            createTime: "2026-12-16T10:02:00Z",
            replies: []
          }
        ]
      },
      {
        id: "11",
        postId: "1001",
        userId: "202",
        authorType: "USER",
        content: "路过支持一下",
        nickname: "李四",
        createTime: "2026-12-16T10:01:00Z",
        replies: []
      }
    ]);

    render(
      <MemoryRouter>
        <CommentSection postId="1001" />
      </MemoryRouter>
    );

    const repliesRegion = await screen.findByLabelText("知光回复");
    expect(within(repliesRegion).getAllByText("知光 Agent")).toHaveLength(2);
    expect(within(repliesRegion).getByText("回复 @张三")).toBeInTheDocument();
    expect(within(repliesRegion).getByText("本文主要讲了三个要点。")).toBeInTheDocument();

    // 评论总数包含顶层与回复（2 条主评论 + 1 条 Agent 回复 = 3）
    expect(screen.getByText("3")).toBeInTheDocument();
    // 不允许普通用户互相回复，不存在“回复”按钮
    expect(screen.queryByRole("button", { name: "回复" })).not.toBeInTheDocument();
  });
});
