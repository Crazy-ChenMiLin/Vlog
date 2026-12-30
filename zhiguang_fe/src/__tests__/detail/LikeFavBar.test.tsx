import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const like = vi.fn();
const unlike = vi.fn();
const fav = vi.fn();
const unfav = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ tokens: { accessToken: "token" } })
}));
vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    like: (...args: unknown[]) => like(...args),
    unlike: (...args: unknown[]) => unlike(...args),
    fav: (...args: unknown[]) => fav(...args),
    unfav: (...args: unknown[]) => unfav(...args),
    counters: vi.fn().mockResolvedValue({ counts: { like: 0, fav: 0 } })
  }
}));

const { default: LikeFavBar } = await import("@/components/common/LikeFavBar");

describe("LikeFavBar 乐观更新", () => {
  beforeEach(() => {
    like.mockReset().mockResolvedValue({ liked: true, changed: true });
    unlike.mockReset().mockResolvedValue({ liked: false, changed: true });
    fav.mockReset().mockResolvedValue({ faved: true, changed: true });
    unfav.mockReset().mockResolvedValue({ faved: false, changed: true });
  });

  it("点赞立即更新状态，不等接口返回", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <LikeFavBar entityId="1" initialCounts={{ like: 3, fav: 0 }} />
      </MemoryRouter>
    );

    const likeButton = screen.getByRole("button", { name: /点赞/ });
    expect(likeButton).toHaveAttribute("aria-pressed", "false");

    await user.click(likeButton);

    // 点击后同步应变红，接口此时可能还没 resolve
    expect(likeButton).toHaveAttribute("aria-pressed", "true");
    expect(like).toHaveBeenCalledTimes(1);
  });

  it("接口失败时回滚状态", async () => {
    like.mockRejectedValueOnce(new Error("network"));
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <LikeFavBar entityId="1" initialCounts={{ like: 3, fav: 0 }} />
      </MemoryRouter>
    );

    const likeButton = screen.getByRole("button", { name: /点赞/ });
    await user.click(likeButton);

    await waitFor(() => {
      expect(likeButton).toHaveAttribute("aria-pressed", "false");
    });
  });

  it("收藏立即切换状态", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <LikeFavBar entityId="1" initialCounts={{ like: 0, fav: 2 }} />
      </MemoryRouter>
    );

    const favButton = screen.getByRole("button", { name: /收藏/ });
    await user.click(favButton);
    expect(favButton).toHaveAttribute("aria-pressed", "true");
  });

  it("compact 模式下大数字展示为万级缩写并保留精确 title，非 compact 模式保持完整计数", () => {
    const { rerender } = render(
      <MemoryRouter>
        <LikeFavBar entityId="1" compact initialCounts={{ like: 108708, fav: 25002 }} />
      </MemoryRouter>
    );

    expect(screen.getByText("10.9万")).toHaveAttribute("title", "108708");
    expect(screen.getByText("2.5万")).toHaveAttribute("title", "25002");

    rerender(
      <MemoryRouter>
        <LikeFavBar entityId="1" initialCounts={{ like: 108708, fav: 25002 }} />
      </MemoryRouter>
    );

    expect(screen.getByText("108708")).toBeInTheDocument();
    expect(screen.getByText("25002")).toBeInTheDocument();
  });
});
