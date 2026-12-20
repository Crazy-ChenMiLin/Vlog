function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function formatPrice(item) {
  if (!item || !item.isPaid) return "";
  const price = Number(item.priceFen);
  if (Number.isFinite(price)) {
    const yuan = (price / 100).toFixed(2).replace(/\.00$/, "");
    return `付费 ¥${yuan}`;
  }
  return "付费";
}

export function formatPostLine(item) {
  const meta = [];
  if (item?.authorNickname) meta.push(item.authorNickname);
  const price = formatPrice(item);
  if (price) meta.push(price);
  if (asArray(item?.tags).length) meta.push(item.tags.map((tag) => `#${tag}`).join(" "));
  return `[${item?.id ?? "?"}] ${item?.title || "（无标题）"}${meta.length ? ` · ${meta.join(" · ")}` : ""}`;
}

export function printPostPage(data, { page, size, log = console.log, empty = "还没有内容" } = {}) {
  const items = asArray(data?.items);
  if (!items.length) {
    log(empty);
    return;
  }
  const currentPage = Number(data?.page ?? page ?? 1);
  const pageSize = Number(data?.size ?? size ?? 20);
  const offset = (currentPage - 1) * pageSize;
  items.forEach((item, index) => {
    log(`${offset + index + 1}. ${formatPostLine(item)}`);
  });
  if (data?.hasMore) log(`…还有更多（当前第 ${currentPage} 页）`);
}

export function printSearchResults(data, { log = console.log, empty = "没有找到匹配的内容" } = {}) {
  const items = asArray(data?.items);
  if (!items.length) {
    log(empty);
    return;
  }
  items.forEach((item, index) => {
    log(`${index + 1}. ${formatPostLine(item)}`);
  });
  if (data?.hasMore && data?.nextAfter) log(`…还有更多（用 --after ${data.nextAfter} 继续）`);
  else if (data?.hasMore) log("…还有更多");
}

export function printNewsPage(data, { page, size, log = console.log, empty = "暂无资讯" } = {}) {
  const items = asArray(data?.items);
  if (!items.length) {
    log(empty);
    return;
  }
  const currentPage = Number(data?.page ?? page ?? 1);
  const pageSize = Number(data?.size ?? size ?? 20);
  const offset = (currentPage - 1) * pageSize;
  items.forEach((item, index) => {
    const meta = [item?.channel ? `[${item.channel}]` : "", item?.publishedAt || ""].filter(Boolean).join(" ");
    log(`${offset + index + 1}. ${meta ? `${meta} ` : ""}${item?.title || "（无标题）"}`);
  });
  if (data?.hasMore) log(`…还有更多（当前第 ${currentPage} 页）`);
}

export function printChannels(data, { log = console.log, empty = "暂无频道" } = {}) {
  const channels = asArray(data?.channels);
  if (!channels.length) {
    log(empty);
    return;
  }
  channels.forEach((item, index) => {
    const count = item?.count === undefined || item?.count === null ? "" : `（${item.count} 条）`;
    log(`${index + 1}. ${item?.channel ?? "（未知频道）"}${count}`);
  });
}

export function printSites(data, { log = console.log, empty = "没有匹配的站点" } = {}) {
  const items = asArray(data?.items);
  if (!items.length) {
    log(empty);
    return;
  }
  items.forEach((item, index) => {
    const target = item?.url || item?.domain || "";
    const meta = [item?.categoryLabel || item?.category, item?.statusText].filter(Boolean).join(" · ");
    log(
      `${index + 1}. ${item?.name || "（未命名）"}${target ? ` — ${target}` : ""}${meta ? ` · ${meta}` : ""}`,
    );
    if (item?.description) log(`   ${item.description}`);
  });
}

export function printComments(comments, { log = console.log, empty = "暂无评论" } = {}) {
  const items = asArray(comments);
  if (!items.length) {
    log(empty);
    return;
  }
  const render = (comment, depth) => {
    const who =
      comment?.nickname ||
      (comment?.authorType === "AGENT" ? "知光 Agent" : `用户 ${comment?.userId ?? "?"}`);
    const replyTo = comment?.replyToNickname ? ` 回复 ${comment.replyToNickname}` : "";
    log(`${"  ".repeat(depth)}- [${comment?.id ?? "?"}] ${who}${replyTo}：${comment?.content ?? ""}`);
    for (const reply of asArray(comment?.replies)) render(reply, depth + 1);
  };
  items.forEach((comment) => render(comment, 0));
}
