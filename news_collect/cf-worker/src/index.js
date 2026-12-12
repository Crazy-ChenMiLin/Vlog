/**
 * 知光资讯采集 Worker。
 *
 * 两个职责：
 *  1. scheduled（cron）：抓取 t.me/s/<channel> 公开预览页，解析后写入 D1（按 channel+message_id 去重）。
 *  2. fetch：给内网拉取器提供只读接口，用 Bearer 令牌鉴权，避免暴露 D1 API Token。
 *
 * 数据流：CF Cron → D1 → 内网 d1_pull.py → POST /api/internal/botpost/ingest → MySQL
 */
import { parseChannelPage } from "./telegram.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const FETCH_TIMEOUT_MS = 15000;
const MAX_LIMIT = 500;

function channelsOf(env) {
  return (env.CHANNELS || "")
    .split(",")
    .map((name) => name.trim().replace(/^@/, ""))
    .filter(Boolean);
}

async function fetchChannel(channel) {
  const url = `https://t.me/s/${encodeURIComponent(channel)}`;
  const response = await fetch(url, {
    headers: { "user-agent": UA, "accept-language": "zh-CN,zh;q=0.9,en;q=0.8" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!response.ok) {
    throw new Error(`t.me ${channel} HTTP ${response.status}`);
  }
  return response.text();
}

async function insertItems(env, items) {
  if (items.length === 0) return 0;
  const statements = items.map((item) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO news (channel, message_id, title, description, content, source_url, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      item.channel,
      item.messageId,
      item.title,
      item.description,
      item.content,
      item.sourceUrl,
      item.publishedAt
    )
  );
  const results = await env.DB.batch(statements);
  return results.reduce((sum, result) => sum + (result.meta?.changes ?? 0), 0);
}

export async function sync(env) {
  const channels = channelsOf(env);
  const maxPerChannel = Math.max(1, Number(env.MAX_PER_CHANNEL || 20));
  let fetched = 0;
  let inserted = 0;
  const errors = [];

  for (const channel of channels) {
    try {
      const html = await fetchChannel(channel);
      const items = parseChannelPage(html, channel, maxPerChannel);
      fetched += items.length;
      inserted += await insertItems(env, items);
    } catch (error) {
      errors.push(`${channel}: ${String(error?.message || error).slice(0, 200)}`);
    }
  }

  try {
    await env.DB.prepare(
      `INSERT INTO sync_run (channels, fetched, inserted, errors) VALUES (?, ?, ?, ?)`
    )
      .bind(channels.length, fetched, inserted, errors.length ? errors.join(" | ") : null)
      .run();
  } catch {
    // 统计失败不影响采集结果
  }

  return { channels: channels.length, fetched, inserted, errors };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

function authorized(request, env) {
  const expected = (env.SYNC_TOKEN || "").trim();
  if (!expected) return false;
  const header = request.headers.get("authorization") || "";
  const supplied = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  return supplied.length === expected.length && supplied === expected;
}

async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (url.pathname === "/health") {
    const row = await env.DB.prepare("SELECT COUNT(1) AS total FROM news").first();
    return json({ ok: true, total: row?.total ?? 0 });
  }

  if (!authorized(request, env)) {
    return json({ error: "unauthorized" }, 401);
  }

  if (url.pathname === "/items") {
    const after = Math.max(0, Number(url.searchParams.get("after") || 0));
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number(url.searchParams.get("limit") || 200)));
    const { results } = await env.DB.prepare(
      `SELECT id, channel, message_id AS messageId, title, description, content, source_url AS sourceUrl, published_at AS publishedAt
         FROM news WHERE id > ? ORDER BY id ASC LIMIT ?`
    )
      .bind(after, limit)
      .all();
    const lastId = results.length ? results[results.length - 1].id : after;
    return json({ items: results, lastId, hasMore: results.length === limit });
  }

  if (url.pathname === "/stats") {
    const { results } = await env.DB.prepare(
      `SELECT id, started_at AS startedAt, channels, fetched, inserted, errors
         FROM sync_run ORDER BY id DESC LIMIT 20`
    ).all();
    return json({ runs: results });
  }

  // 手动触发一次采集（cron 之外补跑，便于首次验证与排障）
  if (url.pathname === "/sync" && request.method === "POST") {
    const result = await sync(env);
    return json(result, result.errors.length ? 207 : 200);
  }

  return json({ error: "not found" }, 404);
}

export default {
  async scheduled(_event, env, ctx) {
    const result = await sync(env);
    console.log("news sync", JSON.stringify(result));
    ctx.waitUntil(Promise.resolve());
  },

  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      return json({ error: String(error?.message || error) }, 500);
    }
  }
};
