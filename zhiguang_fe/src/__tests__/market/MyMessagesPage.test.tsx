import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MyMessagesPage from "@/pages/MyMessagesPage";
import { marketService } from "@/services/marketService";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "1001", nickname: "测试用户" },
    tokens: { accessToken: "token-123" }
  })
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    pendingApplicationCount: vi.fn(),
    noticeStatus: vi.fn(),
    noticesPage: vi.fn(),
    markNoticesRead: vi.fn()
  }
}));

const mockedMarket = vi.mocked(marketService);

describe("MyMessagesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedMarket.pendingApplicationCount.mockResolvedValue({ count: 0 });
    mockedMarket.noticeStatus.mockResolvedValue({ unreadCount: 1, lastReadId: "1" });
  });

  it("按标题首列与状态靠尾顺序展示表格，并常驻显示分页控件", async () => {
    mockedMarket.noticesPage.mockResolvedValueOnce({
      items: [
        {
          id: "2",
          postId: "202",
          title: "测试发布",
          event: "APPROVAL_REJECTED",
          remark: "测试驳回",
          createdAt: "2026-12-13T02:02:00Z"
        },
        {
          id: "1",
          postId: "201",
          title: "你好，我叫大鼠",
          event: "APPROVAL_APPROVED",
          remark: null,
          createdAt: "2026-12-12T16:59:00Z"
        }
      ],
      total: 2,
      unreadCount: 1,
      lastReadId: "1",
      page: 1,
      size: 20
    });

    render(
      <MemoryRouter>
        <MyMessagesPage />
      </MemoryRouter>
    );

    const headers = await screen.findAllByRole("columnheader");
    expect(headers.map(h => h.textContent)).toEqual([
      "知文标题",
      "说明",
      "通知时间",
      "状态",
      "操作"
    ]);

    expect(screen.getByText("共 2 条")).toBeInTheDocument();
    expect(screen.getByLabelText("每页条数")).toHaveValue("20");
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(screen.getByLabelText("上一页")).toBeDisabled();
    expect(screen.getByLabelText("下一页")).toBeDisabled();
  });

  it("支持按阅读状态、消息类型、关键词和每页条数远程筛选与分页", async () => {
    const user = userEvent.setup();
    mockedMarket.noticesPage.mockResolvedValue({
      items: [],
      total: 0,
      unreadCount: 0,
      lastReadId: "0",
      page: 1,
      size: 20
    });

    render(
      <MemoryRouter>
        <MyMessagesPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(mockedMarket.noticesPage).toHaveBeenCalledTimes(1));

    await user.selectOptions(screen.getByLabelText("阅读状态筛选"), "unread");
    await waitFor(() =>
      expect(mockedMarket.noticesPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, size: 20, unreadOnly: true }),
        expect.any(AbortSignal)
      )
    );

    await user.selectOptions(screen.getByLabelText("消息类型筛选"), "APPROVAL_REJECTED");
    await waitFor(() =>
      expect(mockedMarket.noticesPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, size: 20, unreadOnly: true, event: "APPROVAL_REJECTED" }),
        expect.any(AbortSignal)
      )
    );

    await user.type(screen.getByLabelText("搜索知文标题或说明"), "驳回");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    await waitFor(() =>
      expect(mockedMarket.noticesPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 1,
          size: 20,
          unreadOnly: true,
          event: "APPROVAL_REJECTED",
          keyword: "驳回"
        }),
        expect.any(AbortSignal)
      )
    );

    await user.selectOptions(screen.getByLabelText("每页条数"), "10");
    await waitFor(() =>
      expect(mockedMarket.noticesPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, size: 10, keyword: "驳回" }),
        expect.any(AbortSignal)
      )
    );
  });
});
