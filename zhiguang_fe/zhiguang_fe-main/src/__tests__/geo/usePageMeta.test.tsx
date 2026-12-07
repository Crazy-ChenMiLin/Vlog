import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { buildExcerpt, usePageMeta } from "@/hooks/usePageMeta";

const Harness = (props: Parameters<typeof usePageMeta>[0]) => {
  usePageMeta(props);
  return null;
};

describe("usePageMeta & buildExcerpt", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.title = "";
  });

  it("清理 Markdown 语法并截断过长摘要", () => {
    const text = buildExcerpt("## 标题\n\n```ts\nconst x = 1;\n```\n详见 [CFS 调度](https://example.com) 说明", 30);
    expect(text).toContain("CFS 调度");
    expect(text).not.toContain("const x = 1");
    expect(text).not.toContain("##");
  });

  it("动态注入 title、canonical、description、Markdown alternate 与 JSON-LD，并在卸载时清理", () => {
    const { unmount } = render(
      <Harness
        title="操作系统调度算法 - 知光"
        description="详解 CFS 与时间片轮转调度。"
        canonicalPath="/post/101"
        ogType="article"
        markdownAlternateUrl="https://web.chenmilin.xyz/api/v1/geo/posts/101.md"
        jsonLd={{ "@context": "https://schema.org", "@type": "TechArticle", headline: "操作系统调度算法" }}
      />
    );

    expect(document.title).toBe("操作系统调度算法 - 知光");
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://web.chenmilin.xyz/post/101"
    );
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
      "详解 CFS 与时间片轮转调度。"
    );
    expect(
      document.head.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute("href")
    ).toBe("https://web.chenmilin.xyz/api/v1/geo/posts/101.md");
    expect(document.getElementById("zhiguang-page-jsonld")?.textContent).toContain("TechArticle");

    unmount();
    expect(document.getElementById("zhiguang-page-jsonld")).toBeNull();
    expect(document.head.querySelector('link[rel="alternate"][type="text/markdown"]')).toBeNull();
  });
});
