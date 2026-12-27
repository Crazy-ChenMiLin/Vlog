import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";

const auth = {
  user: { id: 1, nickname: "Alice", role: "USER" } as { id: number; nickname: string; role: string } | null,
  tokens: { accessToken: "alice" } as { accessToken: string } | null,
  isLoading: false
};
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/features/rag/components/GlobalRagChat", () => ({ default: () => null }));
vi.mock("@/pages/HomePage", () => ({ default: () => null }));
vi.mock("@/pages/LoginPage", () => ({ default: () => null }));
vi.mock("@/services/marketService", () => ({
  marketService: { pendingApplicationCount: async () => ({ count: 0 }), noticeStatus: async () => ({ unreadCount: 0 }) }
}));

const base = "/api/v1/agent-workspace/conversations";
const admin = "/api/v1/agent-workspace/admin/conversations";
const updatedAt = "2026-01-02T03:04:00Z";
const alpha = { id: "9007199254740993", title: "Alpha", updatedAt };
const beta = { id: "b", title: "Beta", updatedAt };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json" }
});
const message = (content: string, role = "assistant") => ({ id: content, role, content, createdAt: updatedAt });
const detail = (conversation = alpha, messages: ReturnType<typeof message>[] = []) => ({ ...conversation, messages, running: false });

function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

function Location() {
  return <output aria-label="当前路由">{useLocation().pathname}</output>;
}
function page(path = "/my-agent/conversations") {
  return <MemoryRouter initialEntries={[path]}><App /><Location /></MemoryRouter>;
}

beforeEach(() => {
  auth.user = { id: 1, nickname: "Alice", role: "USER" };
  auth.tokens = { accessToken: "alice" };
});
afterEach(() => { vi.restoreAllMocks(); });

const select = async (name: string) => fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));
const draft = () => screen.getByRole("textbox", { name: "消息" });
const send = () => fireEvent.click(screen.getByRole("button", { name: "发送" }));

describe("Agent 工作台", () => {
  it("guards both routes without making workspace requests", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    auth.user = null;
    auth.tokens = null;
    const view = render(page());
    await waitFor(() => expect(screen.getByLabelText("当前路由")).toHaveTextContent("/login"));
    view.unmount();
    auth.user = { id: 1, nickname: "Alice", role: "USER" };
    auth.tokens = { accessToken: "alice" };
    render(page("/admin/agent-workspace/conversations"));
    await waitFor(() => expect(screen.getByLabelText("当前路由").textContent).toBe("/"));
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("validates, creates, and renders only the server-confirmed turn", async () => {
    const pending = deferred();
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (url === base) return options?.method === "POST" ? json(alpha, 201) : json([]);
      if (url === `${base}/${alpha.id}`) return json(detail());
      if (url === `${base}/${alpha.id}/messages`) return pending.promise;
      throw new Error(`Unexpected request: ${url}`);
    });
    render(page("/my-agent/conversations?uid=999"));
    expect(screen.getByRole("link", { name: "我的 Agent" })).toHaveAttribute("href", "/my-agent");
    expect(screen.queryByRole("link", { name: "Agent 会话" })).not.toBeInTheDocument();
    await screen.findByText("暂无会话");
    const title = screen.getByRole("textbox", { name: "会话标题" });
    const create = screen.getByRole("button", { name: "新建会话" });
    fireEvent.click(create);
    expect(screen.getByRole("alert")).toHaveTextContent("请输入会话标题");
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveFocus();
    fireEvent.change(title, { target: { value: " Alpha " } });
    fireEvent.click(create);
    await screen.findByRole("heading", { name: "Alpha" });
    expect(fetcher).toHaveBeenCalledWith(base, expect.objectContaining({
      method: "POST", body: '{"title":"Alpha"}', cache: "no-store", headers: expect.objectContaining({ Authorization: "Bearer alice" })
    }));
    fireEvent.change(draft(), { target: { value: "  prompt\n" } });
    send();
    expect(screen.getByRole("button", { name: "发送中…" })).toBeDisabled();
    expect(screen.queryByRole("list", { name: "会话消息" })).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith(`${base}/${alpha.id}/messages`, expect.objectContaining({
      method: "POST", body: JSON.stringify({ content: "  prompt\n" })
    }));
    await act(async () => pending.resolve(json(detail(alpha, [message("prompt", "user"), message("<b>server reply</b>")]))));
    expect(await screen.findByText("<b>server reply</b>")).toBeInTheDocument();
    expect(draft()).toHaveValue("");
  });

  it("preserves the draft and never invents a response on 503", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === base) return json([alpha]);
      if (url === `${base}/${alpha.id}`) return json(detail());
      return json({ message: "worker internals" }, 503);
    });
    render(page());
    await select("Alpha");
    fireEvent.change(await screen.findByRole("textbox", { name: "消息" }), { target: { value: "retry me" } });
    send();
    expect(await screen.findByRole("alert")).toHaveTextContent("Agent 暂不可用");
    expect(screen.queryByText("worker internals")).not.toBeInTheDocument();
    expect(draft()).toHaveValue("retry me");
    expect(screen.getByText("暂无消息")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送" })).toBeEnabled();
  });

  it("requires reading the authoritative history before retrying an uncertain send", async () => {
    const post = vi.fn().mockRejectedValue(new TypeError("network disconnected"));
    let reads = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === base) return json([alpha]);
      if (url === `${base}/${alpha.id}`) {
        return json(reads++ === 0 ? detail() : detail(alpha, [message("committed reply")]));
      }
      return post();
    });
    render(page());
    await select("Alpha");
    fireEvent.change(await screen.findByRole("textbox", { name: "消息" }), { target: { value: "confirm first" } });
    send();
    expect(await screen.findByRole("alert")).toHaveTextContent("发送结果未确认");
    expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "刷新会话" }));
    expect(await screen.findByText("committed reply")).toBeInTheDocument();
    expect(draft()).toHaveValue("confirm first");
    expect(post).toHaveBeenCalledOnce();
  });

  it("discards late reads and sends after the selection changes", async () => {
    const lateRead = deferred();
    const lateSend = deferred();
    let alphaReads = 0;
    let readSignal: AbortSignal | null | undefined;
    let sendSignal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (url === base) return json([alpha, beta]);
      if (url === `${base}/${alpha.id}`) {
        if (alphaReads++ > 0) return json(detail());
        readSignal = options?.signal;
        return lateRead.promise;
      }
      if (url === `${base}/${beta.id}`) return json(detail(beta));
      sendSignal = options?.signal;
      return lateSend.promise;
    });
    render(page());
    await select("Alpha");
    await select("Beta");
    expect(readSignal?.aborted).toBe(true);
    await act(async () => lateRead.resolve(json(detail(alpha, [message("late read")]))));
    expect(screen.queryByText("late read")).not.toBeInTheDocument();
    await select("Alpha");
    fireEvent.change(await screen.findByRole("textbox", { name: "消息" }), { target: { value: "alpha draft" } });
    send();
    await select("Beta");
    expect(sendSignal?.aborted).toBe(true);
    await act(async () => lateSend.resolve(json(detail(alpha, [message("late send")]))));
    expect(screen.getByRole("heading", { name: "Beta" })).toBeInTheDocument();
    expect(draft()).toHaveValue("");
    expect(screen.queryByText("late send")).not.toBeInTheDocument();
  });

  it("resets visible history and drafts when credentials change, using the new token even if uid is unchanged", async () => {
    const pending = deferred();
    let sentSignal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      const token = new Headers(options?.headers).get("Authorization");
      if (url === base) return json(token === "Bearer alice" ? [alpha] : [beta]);
      if (url === `${base}/${alpha.id}`) return json(detail(alpha, [message("private history")]));
      sentSignal = options?.signal;
      return pending.promise;
    });
    const view = render(page());
    await select("Alpha");
    await screen.findByText("private history");
    fireEvent.change(draft(), { target: { value: "private draft" } });
    send();
    auth.tokens = { accessToken: "replacement" };
    view.rerender(page());
    expect(sentSignal?.aborted).toBe(true);
    expect(screen.queryByText("private history")).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("private draft")).not.toBeInTheDocument();
    await act(async () => pending.resolve(json(detail(alpha, [message("stale secret")]))));
    expect(await screen.findByRole("button", { name: /Beta/ })).toBeInTheDocument();
    expect(screen.queryByText("stale secret")).not.toBeInTheDocument();
  });

  it("provides a read-only admin viewer with remote exact-text owner filter and pagination", async () => {
    auth.user = { id: 1, nickname: "Admin", role: "ADMIN" };
    const ownerId = "9007199254740993123";
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      expect(options?.method).toBe("GET");
      if (url === `${admin}/${alpha.id}`) return json(detail(alpha, [message("read only")]));
      const parsed = new URL(String(url), "https://example.test");
      expect(parsed.pathname).toBe(admin);
      const page = Number(parsed.searchParams.get("page"));
      const size = Number(parsed.searchParams.get("size"));
      return json({ items: page === 1 ? [{ ...alpha, ownerId }] : [], total: size + 1, page, size });
    });
    render(page("/admin/agent-workspace/conversations"));
    expect(screen.getByRole("link", { name: "Agent 项目" })).toHaveAttribute("href", "/admin/agent-workspace");
    fireEvent.click(await screen.findByRole("button", { name: "Alpha" }));
    expect(await screen.findByText("read only")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "会话详情" })).queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "发送" })).not.toBeInTheDocument();
    const title = screen.getByRole("button", { name: "Alpha" });
    expect(title).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(title);
    expect(title).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "会话详情" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: /用户 ID/ }), { target: { value: ownerId } });
    fireEvent.click(screen.getByRole("button", { name: "查询" }));
    expect(screen.queryByText("read only")).not.toBeInTheDocument();
    await screen.findByRole("button", { name: "查看详情 Alpha" });
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText(/没有符合条件的会话/)).toBeInTheDocument();
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      `${admin}?page=1&size=20`, `${admin}/${alpha.id}`,
      `${admin}?page=1&size=20&ownerId=${ownerId}`, `${admin}?page=2&size=20&ownerId=${ownerId}`
    ]);
    expect(screen.getByRole("combobox", { name: "每页条数" })).toBeInTheDocument();
  });

  it("renders the valid server page without retrying a stale requested page", async () => {
    auth.user = { id: 1, nickname: "Admin", role: "ADMIN" };
    const fetcher = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ items: [{ ...alpha, ownerId: "101" }], total: 21, page: 1, size: 20 }))
      .mockResolvedValueOnce(json({ items: [{ ...alpha, ownerId: "101" }], total: 1, page: 1, size: 20 }));
    render(page("/admin/agent-workspace/conversations"));
    await screen.findByRole("table", { name: "Agent 会话列表" });
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("1 / 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([`${admin}?page=1&size=20`, `${admin}?page=2&size=20`]);
  });
});
