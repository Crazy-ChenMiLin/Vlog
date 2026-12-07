import { useEffect } from "react";

export const SITE_NAME = "知光";
export const SITE_ORIGIN = "https://web.chenmilin.xyz";
export const DEFAULT_TITLE = "知光 - 让知识发光";
export const DEFAULT_DESCRIPTION =
  "知光是面向开发者与学习者的原创知识与技术专栏社区，汇聚操作系统、计算机网络、系统架构与 AI 工程实践等结构化知文，并内置 AI 智能检索问答助手，让知识发光。";
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/favicon-192x192.png`;
const DEFAULT_ROBOTS =
  "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1";

export interface PageMetaOptions {
  title: string;
  description?: string;
  canonicalPath?: string;
  ogType?: "website" | "article";
  ogImage?: string;
  robots?: string;
  markdownAlternateUrl?: string;
  jsonLd?: Record<string, unknown> | null;
}

const upsertMeta = (attr: "name" | "property", key: string, content: string) => {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
};

const upsertLink = (rel: string, href: string, extra?: Record<string, string>) => {
  const selector = extra?.type
    ? `link[rel="${rel}"][type="${extra.type}"]`
    : `link[rel="${rel}"]`;
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        el.setAttribute(k, v);
      }
    }
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
  return el;
};

export const buildExcerpt = (raw?: string | null, maxLength = 160): string => {
  if (!raw) return "";
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1).trim()}…` : cleaned;
};

export const usePageMeta = (options: PageMetaOptions) => {
  const {
    title,
    description = DEFAULT_DESCRIPTION,
    canonicalPath,
    ogType = "website",
    ogImage = DEFAULT_OG_IMAGE,
    robots = DEFAULT_ROBOTS,
    markdownAlternateUrl,
    jsonLd
  } = options;

  const jsonLdString = jsonLd ? JSON.stringify(jsonLd) : "";

  useEffect(() => {
    document.title = title;

    const canonicalUrl = canonicalPath
      ? canonicalPath.startsWith("http")
        ? canonicalPath
        : `${SITE_ORIGIN}${canonicalPath.startsWith("/") ? canonicalPath : `/${canonicalPath}`}`
      : `${SITE_ORIGIN}${window.location.pathname}`;

    const resolvedDescription = description.trim() || DEFAULT_DESCRIPTION;
    const resolvedImage = ogImage.trim() || DEFAULT_OG_IMAGE;

    upsertMeta("name", "description", resolvedDescription);
    upsertMeta("name", "robots", robots);
    upsertLink("canonical", canonicalUrl);

    upsertMeta("property", "og:type", ogType);
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:title", title);
    upsertMeta("property", "og:description", resolvedDescription);
    upsertMeta("property", "og:url", canonicalUrl);
    upsertMeta("property", "og:image", resolvedImage);

    upsertMeta("name", "twitter:card", resolvedImage !== DEFAULT_OG_IMAGE ? "summary_large_image" : "summary");
    upsertMeta("name", "twitter:title", title);
    upsertMeta("name", "twitter:description", resolvedDescription);
    upsertMeta("name", "twitter:image", resolvedImage);

    const existingMdLink = document.head.querySelector<HTMLLinkElement>(
      'link[rel="alternate"][type="text/markdown"]'
    );
    if (markdownAlternateUrl) {
      upsertLink("alternate", markdownAlternateUrl, {
        type: "text/markdown",
        title: `${title} (Markdown)`
      });
    } else if (existingMdLink) {
      existingMdLink.remove();
    }

    const scriptId = "zhiguang-page-jsonld";
    let scriptEl = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (jsonLdString) {
      if (!scriptEl) {
        scriptEl = document.createElement("script");
        scriptEl.id = scriptId;
        scriptEl.type = "application/ld+json";
        document.head.appendChild(scriptEl);
      }
      scriptEl.textContent = jsonLdString;
    } else if (scriptEl) {
      scriptEl.remove();
    }

    return () => {
      const cleanupJsonLd = document.getElementById(scriptId);
      if (cleanupJsonLd) cleanupJsonLd.remove();
      const cleanupMd = document.head.querySelector<HTMLLinkElement>(
        'link[rel="alternate"][type="text/markdown"]'
      );
      if (cleanupMd) cleanupMd.remove();
    };
  }, [title, description, canonicalPath, ogType, ogImage, robots, markdownAlternateUrl, jsonLdString]);
};
