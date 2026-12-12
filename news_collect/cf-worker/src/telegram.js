/**
 * 解析 Telegram 公开频道 Web 预览页（https://t.me/s/<channel>）。
 *
 * 纯字符串处理，不依赖 DOM / HTMLRewriter，便于在 Node 里用 fixture 做单测。
 * 输入是 t.me/s 的 HTML，输出与站内 know_posts_bot 字段对齐的消息数组。
 */

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " "
};

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
    if (code[0] === "#") {
      const hex = code[1] === "x" || code[1] === "X";
      const value = parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** 把一段消息 HTML 转成纯文本：保留换行，去掉标签。 */
export function htmlToText(inner) {
  const withBreaks = inner
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(p|div|blockquote|li)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|blockquote|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(withBreaks)
    .replace(/\r/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 从 startIndex 处的 `<div ...>` 开始，找到配对的 `</div>`，返回内部 HTML。
 * 用于抽取 tgme_widget_message_text（可能含嵌套 div）。
 */
export function extractBalancedDiv(html, startIndex) {
  const open = html.indexOf(">", startIndex);
  if (open < 0) return "";
  let depth = 1;
  let cursor = open + 1;
  const tagRe = /<div\b|<\/div>/gi;
  tagRe.lastIndex = cursor;
  let match;
  while ((match = tagRe.exec(html)) !== null) {
    if (match[0][1] === "/") {
      depth -= 1;
      if (depth === 0) return html.slice(cursor, match.index);
    } else {
      depth += 1;
    }
  }
  // 结构不完整时退化为到结尾
  return html.slice(cursor);
}

const LIMITS = { title: 300, description: 1000, content: 60000, source: 1024 };
/** 标题在卡片上展示更友好，超过这个长度就在句子边界切开，剩余进摘要。 */
const TITLE_SOFT_LIMIT = 48;

function cut(text, max) {
  return text.length > max ? text.slice(0, max) : text;
}

/**
 * 把首行拆成「标题 + 剩余」，避免整段话（没有换行的长消息）把卡片标题撑爆。
 * 优先在中文句号/问号/感叹号处切，其次按软上限硬截断。
 */
function splitHeadline(lines) {
  let head = lines[0];
  const rest = lines.slice(1);
  if (head.length <= TITLE_SOFT_LIMIT) {
    return { head, rest };
  }
  const sentenceEnd = head.search(/[。！？!?；;]/);
  if (sentenceEnd > 10 && sentenceEnd < TITLE_SOFT_LIMIT) {
    const tail = head.slice(sentenceEnd + 1).trim();
    if (tail) rest.unshift(tail);
    return { head: head.slice(0, sentenceEnd + 1), rest };
  }
  const tail = head.slice(TITLE_SOFT_LIMIT).trim();
  if (tail) rest.unshift(tail);
  return { head: `${head.slice(0, TITLE_SOFT_LIMIT).trim()}…`, rest };
}

/** 一条消息块 → 待入库对象；无正文返回 null。 */
export function parseBlock(block, channel) {
  const postMatch = block.match(/data-post="[^"/]+\/(\d+)"/);
  if (!postMatch) return null;
  const messageId = postMatch[1];

  const timeMatch = block.match(/<time[^>]+datetime="([^"]+)"/);
  const publishedAt = timeMatch ? timeMatch[1] : null;

  const textStart = block.search(/<div[^>]+class="[^"]*tgme_widget_message_text[^"]*"/);
  if (textStart < 0) return null;
  const text = htmlToText(extractBalancedDiv(block, textStart));
  if (!text) return null;

  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return null;

  const { head, rest } = splitHeadline(lines);
  const title = cut(head, LIMITS.title);
  const description = cut(rest.join(" ").trim(), LIMITS.description) || null;

  return {
    channel,
    messageId,
    title,
    description,
    content: cut(text, LIMITS.content),
    sourceUrl: cut(`https://t.me/${channel}/${messageId}`, LIMITS.source),
    publishedAt
  };
}

/** 解析整页 HTML。 */
export function parseChannelPage(html, channel, maxItems = 20) {
  const blocks = html.split("tgme_widget_message_wrap").slice(1);
  const items = [];
  const seen = new Set();
  for (const block of blocks) {
    const item = parseBlock(block, channel);
    if (!item || seen.has(item.messageId)) continue;
    seen.add(item.messageId);
    items.push(item);
    if (items.length >= maxItems) break;
  }
  // t.me 返回按时间正序，统一转成「新→旧」，便于下游按发布时间倒序展示
  return items.reverse();
}
