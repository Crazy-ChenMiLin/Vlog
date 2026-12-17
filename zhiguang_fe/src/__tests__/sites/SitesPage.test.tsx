import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const authState = {
  user: { id: "1001", nickname: "测试用户" },
  tokens: { accessToken: "token-123" },
  isLoading: false,
  logout: vi.fn()
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    pendingApplicationCount: vi.fn().mockResolvedValue({ count: 0 }),
    noticeStatus: vi.fn().mockResolvedValue({ unreadCount: 0, lastReadId: "0" })
  }
}));

const { default: SitesPage } = await import("@/pages/SitesPage");

describe("SitesPage 站点导航", () => {
  it("展示 job.chenmilin.xyz 并可跳转", () => {
    render(
      <MemoryRouter initialEntries={["/sites"]}>
        <SitesPage />
      </MemoryRouter>
    );

    expect(screen.getByText("job.chenmilin.xyz")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /访问站点/ });
    expect(links.some(link => link.getAttribute("href") === "https://job.chenmilin.xyz")).toBe(true);
  });
});
