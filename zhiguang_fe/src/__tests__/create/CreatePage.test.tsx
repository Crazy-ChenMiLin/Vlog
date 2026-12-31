import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { knowpostService, uploadToPresigned } from "@/services/knowpostService";

const authState = {
  user: { id: "1001", nickname: "测试用户" },
  tokens: { accessToken: "token-123" },
  isLoading: false,
  logout: vi.fn(),
  refresh: vi.fn()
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

vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    createDraft: vi.fn(),
    presign: vi.fn(),
    confirmContent: vi.fn(),
    update: vi.fn(),
    publish: vi.fn()
  },
  uploadToPresigned: vi.fn(),
  computeSha256: vi.fn()
}));

const mockedKnowpost = vi.mocked(knowpostService);
const mockedUpload = vi.mocked(uploadToPresigned);

const { default: CreatePage } = await import("@/pages/CreatePage");

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/create"]}>
      <CreatePage />
    </MemoryRouter>
  );

describe("CreatePage 发布图文笔记", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.refresh.mockResolvedValue(undefined);
    mockedKnowpost.createDraft.mockResolvedValue({ id: "9001" });
    mockedKnowpost.presign.mockImplementation(async (req) => ({
      objectKey: `${req.scene}/key`,
      putUrl: `https://upload.example.com/${req.scene}`,
      publicUrl: `https://cdn.example.com/${req.scene}.png`,
      headers: {},
      expiresIn: 600
    }));
    mockedKnowpost.confirmContent.mockResolvedValue(undefined);
    mockedKnowpost.update.mockResolvedValue(undefined);
    mockedKnowpost.publish.mockResolvedValue(undefined);
    mockedUpload.mockResolvedValue({ etag: "etag-1" });
  });

  it("标题与正文带必填红星并可通过标签访问", () => {
    renderPage();

    const title = screen.getByLabelText(/标题/);
    const content = screen.getByLabelText(/正文/);
    expect(title).toHaveAttribute("aria-required", "true");
    expect(content).toHaveAttribute("aria-required", "true");

    const titleLabel = document.querySelector('label[for="note-title"]');
    const contentLabel = document.querySelector('label[for="note-content"]');
    expect(titleLabel).toHaveTextContent("标题*");
    expect(contentLabel).toHaveTextContent("正文*");
    expect(titleLabel?.querySelector('[aria-hidden="true"]')).toHaveTextContent("*");
    expect(contentLabel?.querySelector('[aria-hidden="true"]')).toHaveTextContent("*");
    expect(screen.getByText("封面（选填）")).toBeInTheDocument();
    expect(screen.getByText("图片编辑（选填）")).toBeInTheDocument();
  });

  it("空表单发布时在顶部弹出可关闭的错误提示，并聚焦缺失字段", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: "发布" }));

    const toast = screen.getByRole("alert");
    expect(toast).toHaveTextContent("请填写笔记标题");
    expect(screen.getByLabelText(/标题/)).toHaveFocus();
    expect(screen.queryByText("请填写笔记正文描述")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "关闭提示" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/标题/), "一篇笔记");
    await user.click(screen.getByRole("button", { name: "发布" }));

    expect(screen.getByRole("alert")).toHaveTextContent("请填写笔记正文描述");
    expect(screen.getByLabelText(/正文/)).toHaveFocus();
  });

  it("顶部错误提示 4 秒后自动消失", () => {
    vi.useFakeTimers();
    try {
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "发布" }));
      expect(screen.getByText("请填写笔记标题")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.queryByText("请填写笔记标题")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("上传封面后移除再发布时显式传空串以清空后端 coverUrl", async () => {
    const user = userEvent.setup();
    renderPage();

    const coverInput = screen.getByLabelText("上传笔记封面") as HTMLInputElement;
    const coverFile = new File(["cover"], "cover.png", { type: "image/png" });
    await user.upload(coverInput, coverFile);

    await waitFor(() => expect(screen.getByRole("button", { name: "移除封面" })).toBeInTheDocument());
    expect(mockedKnowpost.presign).toHaveBeenCalledWith(
      expect.objectContaining({ scene: "knowpost_cover", postId: "9001" })
    );

    await user.click(screen.getByRole("button", { name: "移除封面" }));
    await user.type(screen.getByLabelText(/标题/), "测试标题");
    await user.type(screen.getByLabelText(/正文/), "测试正文内容");
    await user.click(screen.getByRole("button", { name: "发布" }));

    await waitFor(() => expect(mockedKnowpost.update).toHaveBeenCalled());
    expect(mockedKnowpost.update).toHaveBeenCalledWith(
      "9001",
      expect.objectContaining({ coverUrl: "" })
    );
  });

  it("封面上传失败时由上传组件自动清理失败项并提示，重新上传后可正常随封面发布", async () => {
    const user = userEvent.setup();
    mockedUpload.mockRejectedValueOnce(new Error("网络异常"));
    renderPage();

    const coverInput = screen.getByLabelText("上传笔记封面") as HTMLInputElement;
    const failedFile = new File(["bad"], "bad-cover.png", { type: "image/png" });
    await user.upload(coverInput, failedFile);

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts.some(el => el.textContent?.includes("上传失败：网络异常"))).toBe(true);
    });
    expect(screen.queryByRole("button", { name: "移除封面" })).not.toBeInTheDocument();

    const validFile = new File(["ok"], "good-cover.png", { type: "image/png" });
    await user.upload(screen.getByLabelText("上传笔记封面"), validFile);
    await waitFor(() => expect(screen.getByRole("button", { name: "移除封面" })).toBeInTheDocument());

    await user.type(screen.getByLabelText(/标题/), "测试标题");
    await user.type(screen.getByLabelText(/正文/), "测试正文内容");
    await user.click(screen.getByRole("button", { name: "发布" }));

    await waitFor(() => expect(mockedKnowpost.update).toHaveBeenCalledWith(
      "9001",
      expect.objectContaining({ coverUrl: "https://cdn.example.com/knowpost_cover.png" })
    ));
  });

  it("未触碰封面直接发布时不传 coverUrl，避免覆盖既有封面", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/标题/), "纯文本笔记");
    await user.type(screen.getByLabelText(/正文/), "不传封面的正文内容");
    await user.click(screen.getByRole("button", { name: "发布" }));

    await waitFor(() => expect(mockedKnowpost.update).toHaveBeenCalledTimes(1));
    const updatePayload = mockedKnowpost.update.mock.calls[0]?.[1];
    expect(updatePayload?.coverUrl).toBeUndefined();
  });

  it("切换到交互网页模式后可上传 HTML 文件、实时沙箱预览并按 .html 发布", async () => {
    const user = userEvent.setup();
    mockedKnowpost.presign.mockResolvedValueOnce({
      objectKey: "posts/9001/content.html",
      putUrl: "https://upload.example.com/posts/9001/content.html",
      publicUrl: "https://cdn.example.com/posts/9001/content.html",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
      expiresIn: 600
    });
    renderPage();

    await user.click(screen.getByRole("button", { name: "交互网页 (HTML)" }));

    const htmlSource = "<!doctype html><html><body><h1>系统架构图</h1><p>点击节点看详情</p></body></html>";
    const htmlFile = new File([htmlSource], "系统架构演示.html", { type: "text/html" });
    await user.upload(screen.getByLabelText("上传交互网页 HTML 文件"), htmlFile);

    await waitFor(() => {
      expect(screen.getByText("系统架构演示.html")).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/标题/)).toHaveValue("系统架构演示");

    const previewFrame = screen.getByTitle("系统架构演示");
    expect(previewFrame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(previewFrame.getAttribute("srcdoc")).toContain("系统架构图");

    await user.click(screen.getByRole("button", { name: "发布" }));

    await waitFor(() => expect(mockedKnowpost.publish).toHaveBeenCalledWith("9001"));
    // 前端按契约声明 text/html + .html，直传时透传服务端归一化后的 text/plain; charset=utf-8 请求头
    expect(mockedKnowpost.presign).toHaveBeenCalledWith(
      expect.objectContaining({
        scene: "knowpost_content",
        postId: "9001",
        contentType: "text/html",
        ext: ".html"
      })
    );
    expect(mockedUpload).toHaveBeenCalledWith(
      "https://upload.example.com/posts/9001/content.html",
      { "Content-Type": "text/plain; charset=utf-8" },
      expect.any(File)
    );
    expect(mockedKnowpost.update).toHaveBeenCalledWith(
      "9001",
      expect.objectContaining({
        title: "系统架构演示",
        description: "系统架构图 点击节点看详情"
      })
    );
  });

  it("交互网页模式未提供 HTML 内容时阻止发布并提示，且移除文件后不会回写过期读取结果", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: "交互网页 (HTML)" }));
    await user.type(screen.getByLabelText(/标题/), "空的交互页");
    await user.click(screen.getByRole("button", { name: "发布" }));

    expect(screen.getByRole("alert")).toHaveTextContent("请上传 HTML 文件或粘贴 HTML 代码");
    expect(mockedKnowpost.publish).not.toHaveBeenCalled();

    let resolveText!: (value: string) => void;
    const slowFile = new File(["<h1>延迟到达</h1>"], "slow.html", { type: "text/html" });
    Object.defineProperty(slowFile, "text", {
      value: () => new Promise<string>(resolve => { resolveText = resolve; })
    });

    await user.upload(screen.getByLabelText("上传交互网页 HTML 文件"), slowFile);
    await waitFor(() => expect(screen.getByText("slow.html")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "移除" }));
    await act(async () => {
      resolveText("<h1>延迟到达</h1>");
    });

    expect(screen.queryByTitle("空的交互页")).not.toBeInTheDocument();
  });
});
