import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { artifactDownloadName } from "@/features/agentWorkspace/ProjectPanels";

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

const owner = "/api/v1/agent-workspace/projects";
const admin = "/api/v1/agent-workspace/admin/projects";
const now = "2026-01-02T03:04:00Z";
const alpha = { id: "alpha", title: "Alpha", updatedAt: now };
const beta = { id: "beta", title: "Beta", updatedAt: now };
const first = { id: "9007199254740993", name: "report.txt", createdAt: now };
const second = { id: "f2", name: "second.md", createdAt: now };
const detail = (project = alpha, files = [first], tasks: object[] = []) => ({ ...project, files, tasks });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const deferred = () => {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
};
function Location() { return <output aria-label="当前路由">{useLocation().pathname}</output>; }
const page = (path = "/my-agent") => <MemoryRouter initialEntries={[path]}><App /><Location /></MemoryRouter>;
const choose = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const instruction = () => screen.getByRole("textbox", { name: "任务指令" });
const preview = () => screen.getByRole("region", { name: "产物预览" });
const adminUser = () => { auth.user = { id: 3, nickname: "Auditor", role: "ADMIN" }; auth.tokens = { accessToken: "auditor" }; };

beforeEach(() => { auth.user = { id: 1, nickname: "Alice", role: "USER" }; auth.tokens = { accessToken: "alice" }; });
afterEach(() => { vi.restoreAllMocks(); });

describe("Agent 项目工作台", () => {
  it("guards both routes and keeps the old history reachable without loading it in the workbench", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    auth.user = null; auth.tokens = null;
    const view = render(page());
    await waitFor(() => expect(screen.getByLabelText("当前路由").textContent).toBe("/login"));
    view.unmount();
    auth.user = { id: 1, nickname: "Alice", role: "USER" }; auth.tokens = { accessToken: "alice" };
    const adminView = render(page("/admin/agent-workspace"));
    await waitFor(() => expect(screen.getByLabelText("当前路由").textContent).toBe("/"));
    adminView.unmount();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockImplementation(async () => json([]));
    render(page());
    const history = await screen.findByRole("link", { name: "历史会话" });
    expect(history).toHaveAttribute("href", "/my-agent/conversations");
    await screen.findByText("暂无项目");
    expect(fetcher).not.toHaveBeenCalledWith(expect.stringContaining("/conversations"), expect.anything());
    fireEvent.click(history);
    await screen.findByText("暂无会话");
    expect(screen.getByRole("link", { name: "返回工作台" })).toHaveAttribute("href", "/my-agent");
  });

  it("keeps history reachable when projects are not yet enabled", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async url => url === owner
      ? json({ message: "项目工作台暂未启用" }, 503) : json([]));
    render(page());
    expect(await screen.findByText("项目工作台尚未开放。历史会话仍可查看。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建文件夹" })).toBeDisabled();
    fireEvent.click(screen.getByRole("link", { name: "历史会话" }));
    await screen.findByText("暂无会话");
  });

  it("creates a folder, validates a task, and previews only the artifact confirmed by the API as literal text", async () => {
    const pending = deferred();
    const content = "<img src=x onerror=alert(1)>\n# raw heading";
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (url === owner) return options?.method === "POST" ? json(alpha, 201) : json([]);
      if (url === `${owner}/${alpha.id}`) return json(detail(alpha, []));
      if (url === `${owner}/${alpha.id}/tasks`) return pending.promise;
      if (url === `${owner}/${alpha.id}/files/${first.id}`) return json({ ...first, content });
      throw new Error(`Unexpected request: ${url}`);
    });
    render(page("/my-agent?uid=999"));
    await screen.findByText("暂无项目");
    await choose("新建文件夹");
    const title = screen.getByRole("textbox", { name: "文件夹名称" });
    expect(title).toHaveFocus();
    await choose("创建");
    expect(screen.getByRole("alert")).toHaveTextContent("请输入文件夹名称");
    expect(title).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(title, { target: { value: " Alpha " } });
    await choose("创建");
    await screen.findByRole("heading", { name: "Alpha" });
    expect(screen.getByRole("button", { name: "新建文件夹" })).toHaveFocus();
    expect(fetcher).toHaveBeenCalledWith(owner, expect.objectContaining({
      method: "POST", body: '{"title":"Alpha"}', cache: "no-store", headers: expect.objectContaining({ Authorization: "Bearer alice" })
    }));
    await choose("运行任务");
    expect(instruction()).toHaveFocus();
    expect(instruction()).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(instruction(), { target: { value: "  生成报告\n" } });
    await choose("运行任务");
    expect(screen.getByRole("button", { name: "运行中…" })).toBeDisabled();
    expect(screen.getByText("暂无任务")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith(`${owner}/${alpha.id}/tasks`, expect.objectContaining({
      method: "POST", body: JSON.stringify({ instruction: "  生成报告\n" })
    }));
    await act(async () => pending.resolve(json(detail(alpha, [first], [{
      id: "t1", instruction: "生成报告", status: "succeeded", createdAt: now, fileId: first.id
    }]))));
    const download = await within(preview()).findByRole("button", { name: "下载文件" });
    expect(preview().querySelector("pre")?.textContent).toBe(content);
    // JSDOM cannot save files; validate the exact payload and inert name handed to the browser.
    const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const toUrl = vi.fn((_blob: Blob) => "blob:agent-artifact-test");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.href).toBe("blob:agent-artifact-test");
      expect(this.download).toBe(artifactDownloadName(first.name));
    });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: toUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    vi.useFakeTimers();
    try {
      fireEvent.click(download);
      expect(click).toHaveBeenCalledOnce();
      const blob = toUrl.mock.calls[0]?.[0];
      expect(blob?.type).toBe("text/plain;charset=utf-8");
      expect(blob?.size).toBe(new TextEncoder().encode(content).byteLength);
      vi.advanceTimersByTime(1000);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:agent-artifact-test");
    } finally {
      vi.useRealTimers();
      click.mockRestore();
      if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
    expect(preview().querySelector("img")).toBeNull();
    expect(screen.getByText("已完成")).toBeInTheDocument();
    expect(instruction()).toHaveValue("");
    await choose(first.name);
    expect(within(preview()).getByRole("heading")).toHaveFocus();
  });

  it("adds a newly created project without overriding a project chosen while creation was in flight", async () => {
    const pending = deferred();
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (url === owner) return options?.method === "POST" ? pending.promise : json([beta]);
      if (url === `${owner}/${beta.id}`) return json(detail(beta));
      throw new Error(`Unexpected request: ${url}`);
    });
    render(page());
    await screen.findByRole("button", { name: "Beta" });
    await choose("新建文件夹");
    fireEvent.change(screen.getByRole("textbox", { name: "文件夹名称" }), { target: { value: "Alpha" } });
    await choose("创建");
    await choose("Beta");
    await screen.findByRole("heading", { name: "Beta" });
    await act(async () => pending.resolve(json(alpha, 201)));
    expect(screen.getByRole("button", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Beta" })).toHaveAttribute("aria-current", "true");
    expect(fetcher).not.toHaveBeenCalledWith(`${owner}/${alpha.id}`, expect.anything());
  });

  it("does not let stale detail, file, or task replies overwrite newer selections", async () => {
    const staleDetail = deferred();
    const staleFile = deferred();
    const staleTask = deferred();
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async url => {
      if (url === owner) return json([alpha, beta]);
      if (url === `${owner}/${alpha.id}`) return staleDetail.promise;
      if (url === `${owner}/${beta.id}`) return json(detail(beta, [first, second]));
      if (url === `${owner}/${beta.id}/files/${first.id}`) return staleFile.promise;
      if (url === `${owner}/${beta.id}/files/${second.id}`) return json({ ...second, content: "second payload" });
      if (url === `${owner}/${beta.id}/tasks`) return staleTask.promise;
      throw new Error(`Unexpected request: ${url}`);
    });
    render(page());
    await choose("Alpha");
    await choose("Beta");
    await choose(first.name);
    await choose(second.name);
    expect(await screen.findByText("second payload")).toBeInTheDocument();
    await act(async () => { staleDetail.resolve(json(detail())); staleFile.resolve(json({ ...first, content: "stale payload" })); });
    expect(screen.queryByRole("heading", { name: "Alpha" })).not.toBeInTheDocument();
    expect(screen.queryByText("stale payload")).not.toBeInTheDocument();
    const oldFileRequest = fetcher.mock.calls.find(([url]) => url === `${owner}/${beta.id}/files/${first.id}`);
    expect(oldFileRequest?.[1]?.signal?.aborted).toBe(true);
    fireEvent.change(instruction(), { target: { value: "stale task" } });
    await choose("运行任务");
    await choose("Alpha");
    await screen.findByRole("heading", { name: "Alpha" });
    await act(async () => staleTask.resolve(json(detail(beta, [], [{ id: "t1", instruction: "stale task", status: "failed", createdAt: now }]))));
    expect(screen.queryByText("stale task")).not.toBeInTheDocument();
    expect(instruction()).toHaveValue("");
    expect(screen.queryByText("second payload")).not.toBeInTheDocument();
  });

  it("clears private selection and draft on account switch, including a late unauthorized response", async () => {
    const stale = deferred();
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (url === owner) return json((options?.headers as Record<string, string>).Authorization === "Bearer alice" ? [alpha] : [beta]);
      if (url === `${owner}/${alpha.id}`) return json(detail());
      if (url === `${owner}/${alpha.id}/files/${first.id}`) return stale.promise;
      throw new Error(`Unexpected request: ${url}`);
    });
    const view = render(page());
    await choose("Alpha");
    fireEvent.change(await screen.findByRole("textbox", { name: "任务指令" }), { target: { value: "Alice private draft" } });
    await choose(first.name);
    auth.user = { id: 2, nickname: "Bob", role: "USER" }; auth.tokens = { accessToken: "bob" };
    view.rerender(page());
    expect(screen.queryByRole("textbox", { name: "任务指令" })).not.toBeInTheDocument();
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    await screen.findByRole("button", { name: "Beta" });
    await act(async () => stale.resolve(json({}, 401)));
    expect(screen.getByLabelText("当前路由").textContent).toBe("/my-agent");
    const oldRequest = fetcher.mock.calls.find(([url]) => url === `${owner}/${alpha.id}/files/${first.id}`);
    expect(oldRequest?.[1]?.signal?.aborted).toBe(true);
  });

  it("keeps drafts through uncertainty and refresh, then lists a recorded failure without fabricating an artifact", async () => {
    let attempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async url => {
      if (url === owner) return json([alpha]);
      if (url === `${owner}/${alpha.id}`) return json(detail(alpha, []));
      if (url === `${owner}/${alpha.id}/tasks`) return ++attempts === 1 ? json({}, 500) :
        json(detail(alpha, [], [{ id: "t1", instruction: "待确认任务", status: "failed", createdAt: now }]));
      throw new Error(`Unexpected request: ${url}`);
    });
    render(page());
    await choose("Alpha");
    fireEvent.change(await screen.findByRole("textbox", { name: "任务指令" }), { target: { value: "待确认任务" } });
    await choose("运行任务");
    expect(await screen.findByText("任务结果未确认，请先刷新工作区")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "运行任务" })).toBeDisabled();
    await choose("刷新工作区");
    expect(await screen.findByRole("textbox", { name: "任务指令" })).toHaveValue("待确认任务");
    await choose("运行任务");
    expect(await screen.findByText("失败")).toBeInTheDocument();
    expect(screen.getByText("暂无文件")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "下载文件" })).not.toBeInTheDocument();
  });

  it("bounds download names and keeps non-text and reserved extensions inert", () => {
    expect(artifactDownloadName("../../a\u202e.exe")).not.toMatch(/[/\\\u202e]/);
    expect(artifactDownloadName("attack.html")).toBe("attack.html.txt");
    expect(artifactDownloadName("CON.txt")).toBe("_CON.txt");
    expect(artifactDownloadName(".. ")).toBe("artifact.txt");
    const bounded = artifactDownloadName(`${"🌲".repeat(200)}.md`);
    expect(bounded).toMatch(/\.md$/);
    expect(new TextEncoder().encode(bounded)).toHaveLength(58 * 4 + 3);
  });
});

describe("Agent 项目管理台账", () => {
  it("uses authenticated admin reads, exact owner filters, pagination and read-only previews", async () => {
    adminUser();
    const ownerId = "9007199254740994";
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async url => {
      if (url === `${admin}?page=1&size=20`) return json({ items: [{ ...alpha, ownerId }], page: 1, size: 20, total: 21 });
      if (url === `${admin}?page=2&size=20`) return json({ items: [{ ...beta, ownerId }], page: 2, size: 20, total: 21 });
      if (url === `${admin}?page=1&size=20&ownerId=${ownerId}`) return json({ items: [{ ...alpha, ownerId }], page: 1, size: 20, total: 1 });
      if (url === `${admin}/${alpha.id}`) return json(detail());
      if (url === `${admin}/${alpha.id}/files/${first.id}`) return json({ ...first, content: "audit content" });
      throw new Error(`Unexpected request: ${url}`);
    });
    render(page("/admin/agent-workspace"));
    expect(screen.getByRole("link", { name: "历史会话" })).toHaveAttribute("href", "/admin/agent-workspace/conversations");
    await choose("下一页");
    await screen.findByRole("button", { name: "Beta" });
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "用户 ID（选填）" }), { target: { value: ` ${ownerId} ` } });
    await choose("查询");
    await choose("查看详情 Alpha");
    expect(await screen.findByRole("heading", { name: "Alpha" })).toHaveFocus();
    await choose(first.name);
    expect(await within(preview()).findByText("audit content")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "任务指令" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建文件夹" })).not.toBeInTheDocument();
    expect(fetcher.mock.calls.every(([url, options]) => String(url).startsWith(admin) && options?.method === "GET" &&
      (options?.headers as Record<string, string>).Authorization === "Bearer auditor")).toBe(true);
  });
});
