import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import DocumentFileUpload from "@/components/common/DocumentFileUpload";
import type {
  DocumentFileUploadHandle,
  UploadFileItem
} from "@/components/common/DocumentFileUpload";

describe("DocumentFileUpload", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalGetClientRects = HTMLElement.prototype.getClientRects;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:mock-url");
    URL.revokeObjectURL = vi.fn();
    HTMLElement.prototype.getClientRects = vi.fn(
      () => [{ width: 100, height: 40, top: 0, left: 0, bottom: 40, right: 100 }] as unknown as DOMRectList
    );
  });

  afterEach(() => {
    cleanup();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    HTMLElement.prototype.getClientRects = originalGetClientRects;
    vi.restoreAllMocks();
  });

  it("按页面级 accept 拦截不支持格式，且默认不限制格式", async () => {
    const uploadRequest = vi.fn().mockResolvedValue({ url: "https://cdn.example/ok.png" });
    const { rerender } = render(
      <DocumentFileUpload accept=".png,.jpg" uploadRequest={uploadRequest} ariaLabel="受限上传" />
    );

    const input = screen.getByLabelText("受限上传") as HTMLInputElement;
    const badFile = new File(["excel"], "report.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
    fireEvent.change(input, { target: { files: [badFile] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("「report.xlsx」格式不支持");
    expect(uploadRequest).not.toHaveBeenCalled();

    // 默认 accept 为 undefined 时全放开
    rerender(<DocumentFileUpload uploadRequest={uploadRequest} ariaLabel="默认上传" />);
    const openInput = screen.getByLabelText("默认上传") as HTMLInputElement;
    fireEvent.change(openInput, { target: { files: [badFile] } });

    await waitFor(() => expect(uploadRequest).toHaveBeenCalledTimes(1));
  });

  it("同名拦截与删光后可重新选择同一文件", async () => {
    const uploadRequest = vi.fn().mockResolvedValue({ url: "https://cdn.example/a.png" });
    render(<DocumentFileUpload accept=".png" uploadRequest={uploadRequest} ariaLabel="附件" />);

    const input = screen.getByLabelText("附件") as HTMLInputElement;
    const file = new File(["img"], "a.png", { type: "image/png" });

    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("a.png")).toBeInTheDocument();

    // 同名再次上传被拦截
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("「a.png」已上传");
    expect(uploadRequest).toHaveBeenCalledTimes(1);

    // 删除后可再次选择
    fireEvent.click(screen.getByRole("button", { name: "移除「a.png」" }));
    await waitFor(() => expect(screen.queryByText("a.png")).not.toBeInTheDocument());

    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(uploadRequest).toHaveBeenCalledTimes(2));
  });

  it("即时上传显示全屏进度遮罩，失败时关闭遮罩并清理残留条目", async () => {
    let rejectUpload!: (err: Error) => void;
    const uploadRequest = vi.fn(
      (_file: File, { onProgress }: { onProgress: (p: number) => void }) =>
        new Promise<{ url: string }>((_resolve, reject) => {
          onProgress(45);
          rejectUpload = reject;
        })
    );

    render(<DocumentFileUpload uploadRequest={uploadRequest} ariaLabel="即时上传" />);
    const input = screen.getByLabelText("即时上传") as HTMLInputElement;
    const file = new File(["abc"], "fail.png", { type: "image/png" });

    fireEvent.change(input, { target: { files: [file] } });

    const overlay = await screen.findByRole("status");
    expect(overlay).toHaveTextContent("45%");
    expect(overlay).toHaveTextContent("正在上传「fail.png」…");

    rejectUpload(new Error("网络超时"));

    expect(await screen.findByRole("alert")).toHaveTextContent("「fail.png」上传失败：网络超时");
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(screen.queryByText("fail.png")).not.toBeInTheDocument();
  });

  it("延迟上传模式仅进本地列表，调用 uploadPending 才触发上传", async () => {
    const ref = createRef<DocumentFileUploadHandle>();
    const uploadRequest = vi.fn().mockResolvedValue({ url: "https://cdn.example/doc.pdf" });
    const onChange = vi.fn();

    render(
      <DocumentFileUpload
        ref={ref}
        autoUpload={false}
        uploadRequest={uploadRequest}
        onChange={onChange}
        ariaLabel="延迟附件"
      />
    );

    const input = screen.getByLabelText("延迟附件") as HTMLInputElement;
    const file = new File(["pdf"], "doc.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText("doc.pdf")).toBeInTheDocument();
    expect(uploadRequest).not.toHaveBeenCalled();

    await act(async () => {
      await ref.current?.uploadPending();
    });
    expect(uploadRequest).toHaveBeenCalledTimes(1);
  });

  it("同名覆盖确认被取消时仍提示已上传，不会静默跳过", async () => {
    const uploadRequest = vi.fn().mockResolvedValue({ url: "https://cdn.example/a.png" });
    const onDuplicate = vi.fn().mockResolvedValue(false);
    render(
      <DocumentFileUpload
        uploadRequest={uploadRequest}
        onDuplicate={onDuplicate}
        ariaLabel="覆盖确认"
      />
    );

    const input = screen.getByLabelText("覆盖确认") as HTMLInputElement;
    const file = new File(["img"], "a.png", { type: "image/png" });

    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("a.png")).toBeInTheDocument();
    await waitFor(() => expect(uploadRequest).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("「a.png」已上传");
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(uploadRequest).toHaveBeenCalledTimes(1);
  });

  it("即时模式下本地待传条目也算上传中，延迟模式不显示遮罩", () => {
    const uploadRequest = vi.fn(() => new Promise<{ url: string }>(() => {}));
    const localItem: UploadFileItem = {
      uid: "local-1",
      name: "pending.png",
      size: 10,
      type: "image/png",
      status: "local"
    };

    const { unmount } = render(
      <DocumentFileUpload
        defaultValue={[localItem]}
        uploadRequest={uploadRequest}
        ariaLabel="即时本地条目"
      />
    );
    expect(screen.getByRole("status")).toBeInTheDocument();

    unmount();
    render(
      <DocumentFileUpload
        defaultValue={[localItem]}
        autoUpload={false}
        uploadRequest={uploadRequest}
        ariaLabel="延迟本地条目"
      />
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("自定义触发区的自定义按钮可用 Enter 打开文件选择", () => {
    const clickSpy = vi
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(() => {});
    render(
      <DocumentFileUpload ariaLabel="键盘上传">
        <div role="button" tabIndex={0}>
          上传附件
        </div>
      </DocumentFileUpload>
    );

    fireEvent.keyDown(screen.getByText("上传附件"), { key: "Enter" });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("支持快捷粘贴路由、匿名截图命名、文本优先与只读态跳过", async () => {
    const uploadA = vi.fn().mockResolvedValue({ url: "https://cdn.example/a" });
    const uploadB = vi.fn().mockResolvedValue({ url: "https://cdn.example/b" });

    render(
      <div>
        <input type="text" aria-label="标题输入框" />
        <DocumentFileUpload uploadRequest={uploadA} ariaLabel="区域A" placeholder="区域A" />
        <DocumentFileUpload uploadRequest={uploadB} ariaLabel="区域B" placeholder="区域B" />
      </div>
    );

    const shot = new File(["png"], "image.png", { type: "image/png" });

    // 1. 文本优先：焦点在文本输入框且带纯文本时，不拦截
    const textInput = screen.getByLabelText("标题输入框");
    textInput.focus();
    const textPasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(textPasteEvent, "clipboardData", {
      value: {
        files: [shot],
        getData: (type: string) => (type === "text/plain" ? "普通文本" : "")
      }
    });
    document.dispatchEvent(textPasteEvent);
    expect(uploadA).not.toHaveBeenCalled();
    expect(uploadB).not.toHaveBeenCalled();

    // 2. 多上传区且未指定区域时提示先点击
    (document.activeElement as HTMLElement)?.blur();
    const ambiguousPaste = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(ambiguousPaste, "clipboardData", {
      value: { files: [shot], getData: () => "" }
    });
    document.dispatchEvent(ambiguousPaste);
    expect(await screen.findByRole("alert")).toHaveTextContent("请先点击要粘贴的上传区域");

    // 3. 点击区域B 后粘贴，精确路由到区域B 并合名截图-yyyyMMdd-HHmmssSSS.png
    fireEvent.pointerDown(screen.getByText("区域B"));
    const pasteToB = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteToB, "clipboardData", {
      value: { files: [shot], getData: () => "" }
    });
    document.dispatchEvent(pasteToB);

    await waitFor(() => expect(uploadB).toHaveBeenCalledTimes(1));
    expect(uploadA).not.toHaveBeenCalled();
    const uploadedFile = uploadB.mock.calls[0][0] as File;
    expect(uploadedFile.name).toMatch(/^截图-\d{8}-\d{9}\.png$/);
  });
});
