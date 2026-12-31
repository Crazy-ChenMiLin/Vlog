export const INTERACTIVE_HTML_POST_TYPE = "interactive_html";
export const MAX_INTERACTIVE_HTML_BYTES = 2 * 1024 * 1024;
export const SANDBOX_MESSAGE_SOURCE = "zhiguang-html-sandbox";
export const SANDBOX_MIN_HEIGHT = 360;
export const SANDBOX_MAX_HEIGHT = 4000;

export const SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'"
].join("; ");

export function isInteractiveHtmlPost(
  detail?: { type?: string | null; contentUrl?: string | null } | null
): boolean {
  if (!detail) return false;
  if (detail.type === INTERACTIVE_HTML_POST_TYPE) return true;
  if (!detail.contentUrl) return false;
  try {
    const pathname = new URL(detail.contentUrl, "https://zhiguang.local").pathname.toLowerCase();
    return pathname.endsWith(".html") || pathname.endsWith(".htm");
  } catch {
    const clean = detail.contentUrl.split(/[?#]/)[0].toLowerCase();
    return clean.endsWith(".html") || clean.endsWith(".htm");
  }
}

export function clampSandboxHeight(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.max(SANDBOX_MIN_HEIGHT, Math.min(SANDBOX_MAX_HEIGHT, Math.ceil(value)));
}

function buildResizeBridgeScript(channelId: string): string {
  const safeChannel = JSON.stringify(channelId);
  const safeSource = JSON.stringify(SANDBOX_MESSAGE_SOURCE);
  return `<script>(function(){var c=${safeChannel},s=${safeSource},last=0,raf=0;function measure(){raf=0;try{var d=document.documentElement,b=document.body;var h=Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0);if(h>0&&Math.abs(h-last)>2){last=h;window.parent.postMessage({source:s,channelId:c,type:"resize",height:h},"*");}}catch(e){}}function schedule(){if(!raf){raf=typeof requestAnimationFrame==="function"?requestAnimationFrame(measure):setTimeout(measure,16);}}window.addEventListener("load",function(){schedule();setTimeout(schedule,160);});window.addEventListener("resize",schedule);if(typeof ResizeObserver!=="undefined"){var ro=new ResizeObserver(schedule);if(document.documentElement)ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}if(typeof MutationObserver!=="undefined"&&document.documentElement){new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});}setTimeout(schedule,60);})();</script>`;
}

export function buildSandboxedHtml(rawHtml: string, channelId: string): string {
  const cleaned = rawHtml
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, "");
  const securityMeta =
    `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">` +
    `<meta name="referrer" content="no-referrer">`;
  const bridgeScript = buildResizeBridgeScript(channelId);

  const hasHead = /<head\b[^>]*>/i.test(cleaned);
  const hasHtml = /<html\b[^>]*>/i.test(cleaned);

  if (!hasHead && !hasHtml) {
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">${securityMeta}<meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${cleaned}${bridgeScript}</body></html>`;
  }

  let result = cleaned;
  if (hasHead) {
    result = result.replace(/<head\b[^>]*>/i, match => `${match}${securityMeta}`);
  } else {
    result = result.replace(/<html\b[^>]*>/i, match => `${match}<head>${securityMeta}</head>`);
  }

  if (/<\/body>/i.test(result)) {
    result = result.replace(/<\/body>/i, `${bridgeScript}</body>`);
  } else if (/<\/html>/i.test(result)) {
    result = result.replace(/<\/html>/i, `${bridgeScript}</html>`);
  } else {
    result = `${result}${bridgeScript}`;
  }

  return result;
}

export function extractHtmlSummary(rawHtml: string, maxLen = 50): string {
  const withoutBlocks = rawHtml
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const plain = withoutBlocks
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return "";
  const chars = Array.from(plain);
  return chars.length > maxLen ? chars.slice(0, maxLen).join("") : plain;
}
