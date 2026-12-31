import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import InteractiveHtmlViewer from "@/components/common/InteractiveHtmlViewer";
import {
  buildSandboxedHtml,
  clampSandboxHeight,
  extractHtmlSummary,
  isInteractiveHtmlPost,
  SANDBOX_CSP,
  SANDBOX_MESSAGE_SOURCE
} from "@/utils/htmlSandbox";

describe("htmlSandbox 工具函数", () => {
  it("仅根据服务端 type=interactive_html 识别交互网页", () => {
    expect(isInteractiveHtmlPost({ type: "interactive_html" })).toBe(true);
    expect(isInteractiveHtmlPost({ type: "image_text" })).toBe(false);
    expect(isInteractiveHtmlPost(null)).toBe(false);
  });

  it("注入严格 CSP 并移除 base 与 meta refresh 标签，用户自定义 CSP 无法削弱策略", () => {
    const raw = `<!doctype html><html><head><base href="https://evil.test/"><meta http-equiv="refresh" content="0;url=https://evil.test"><meta http-equiv="Content-Security-Policy" content="default-src *"><title>Demo</title></head><body><h1>Hello</h1><script>console.log(1)</script></body></html>`;
    const wrapped = buildSandboxedHtml(raw, "chan-1");

    const injectedIndex = wrapped.indexOf(SANDBOX_CSP);
    const userCspIndex = wrapped.indexOf("default-src *");
    expect(injectedIndex).toBeGreaterThan(-1);
    expect(injectedIndex).toBeLessThan(userCspIndex);
    expect(wrapped).toContain("connect-src 'none'");
    expect(wrapped).toContain("img-src data: blob:");
    expect(wrapped).not.toContain("img-src data: blob: https:");
    expect(wrapped).not.toMatch(/<base\b/i);
    expect(wrapped).not.toMatch(/http-equiv\s*=\s*["']?refresh/i);
    expect(wrapped).toContain(SANDBOX_MESSAGE_SOURCE);
    expect(wrapped).toContain("<h1>Hello</h1>");
  });

  it("片段 HTML 自动包成完整文档", () => {
    const wrapped = buildSandboxedHtml("<button>点我</button>", "chan-2");
    expect(wrapped).toMatch(/^<!DOCTYPE html>/i);
    expect(wrapped).toContain(SANDBOX_CSP);
    expect(wrapped).toContain("<button>点我</button>");
  });

  it("抽取纯文本摘要时忽略 script 与 style", () => {
    const html = `<html><head><style>.a{color:red}</style></head><body><h1>知光架构图</h1><p>点击节点查看详情</p><script>const secret = 1;</script></body></html>`;
    expect(extractHtmlSummary(html, 50)).toBe("知光架构图 点击节点查看详情");
  });

  it("高度限制在合法范围内", () => {
    expect(clampSandboxHeight(100)).toBe(360);
    expect(clampSandboxHeight(720.2)).toBe(721);
    expect(clampSandboxHeight(99999)).toBe(4000);
    expect(clampSandboxHeight("bad")).toBeNull();
  });
});

describe("InteractiveHtmlViewer 组件", () => {
  const sampleHtml = "<!doctype html><html><body><h1>交互架构图</h1></body></html>";

  it("使用无 allow-same-origin 的 iframe 沙箱渲染，对外不展示沙箱与重置按钮，并支持源码与真全屏切换", async () => {
    const user = userEvent.setup();
    render(<InteractiveHtmlViewer html={sampleHtml} title="系统架构" />);

    expect(screen.queryByText("沙箱隔离")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重置" })).not.toBeInTheDocument();

    const iframe = screen.getByTitle("系统架构") as HTMLIFrameElement;
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iframe.getAttribute("srcdoc")).toContain("connect-src 'none'");

    await user.click(screen.getByRole("button", { name: "源码" }));
    expect(screen.queryByTitle("系统架构")).not.toBeInTheDocument();
    expect(screen.getByText(/交互架构图/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "源码" }));
    const activeIframe = screen.getByTitle("系统架构") as HTMLIFrameElement;

    await user.click(screen.getByRole("button", { name: "全屏" }));
    expect(screen.getByRole("dialog", { name: "系统架构 全屏预览" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重置" })).not.toBeInTheDocument();
    const fsIframe = screen.getByTitle("系统架构") as HTMLIFrameElement;
    // 复用同一 iframe DOM 实例，切换全屏不丢失交互状态
    expect(fsIframe).toBe(activeIframe);
    expect(fsIframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "退出全屏" })).toHaveFocus();

    // iframe 内转发 Escape 也可退出全屏
    const channelId = fsIframe.getAttribute("data-sandbox-channel");
    expect(channelId).toBeTruthy();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId, type: "escape" },
          source: fsIframe.contentWindow
        })
      );
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTitle("系统架构")).toBe(activeIframe);
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "全屏" })).toHaveFocus();

    // 再次进入全屏并验证 Tab 焦点循环与窗口 Escape 退出
    await user.click(screen.getByRole("button", { name: "全屏" }));
    expect(screen.getByRole("button", { name: "退出全屏" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByTitle("系统架构")).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.getByRole("button", { name: "退出全屏" })).toHaveFocus();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("仅响应来自自身 iframe 且 channelId/type 合法的高度消息并按区间限制", () => {
    render(<InteractiveHtmlViewer html={sampleHtml} title="高度测试" />);
    const iframe = screen.getByTitle("高度测试") as HTMLIFrameElement;
    const channelId = iframe.getAttribute("data-sandbox-channel");
    expect(channelId).toBeTruthy();

    // 1. 来源不是当前 iframe（如 window）：应忽略，保持初始 520px
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId, type: "resize", height: 860 },
          source: window
        })
      );
    });
    expect(iframe.style.height).toBe("520px");

    // 2. 来源匹配但 channelId 或 type 不合法：应忽略
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId: "wrong-channel", type: "resize", height: 860 },
          source: iframe.contentWindow
        })
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId, type: "other", height: 860 },
          source: iframe.contentWindow
        })
      );
    });
    expect(iframe.style.height).toBe("520px");

    // 3. 合法来源 + 合法 channelId + type=resize：更新高度并按 [360, 4000] 夹紧
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId, type: "resize", height: 860 },
          source: iframe.contentWindow
        })
      );
    });
    expect(iframe.style.height).toBe("860px");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId, type: "resize", height: 120 },
          source: iframe.contentWindow
        })
      );
    });
    expect(iframe.style.height).toBe("360px");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { source: SANDBOX_MESSAGE_SOURCE, channelId, type: "resize", height: 99999 },
          source: iframe.contentWindow
        })
      );
    });
    expect(iframe.style.height).toBe("4000px");
  });
});
