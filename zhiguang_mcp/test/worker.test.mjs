// 独立 MCP Server 单测（node --test）：假上游替代知光 API，验证协议、工具目录、鉴权透传与错误处理。
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../dist/worker.js";

const BASE = "https://web.chenmilin.xyz";
const ENV = { ZG_API_BASE: BASE };
const upstream = [];

beforeEach(() => {
  upstream.length = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const headers = init.headers || {};
    upstream.push({ url, method: init.method || "GET", headers, body: init.body });
    const u = new URL(url);
    if (u.pathname === "/api/v1/auth/me") {
      if (!headers.Authorization) {
        return new Response(JSON.stringify({ code: "UNAUTHORIZED", message: "需要登录" }), { status: 401, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ user: "demo" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.pathname === "/api/v1/search") {
      return new Response(JSON.stringify({ items: [], q: u.searchParams.get("q") }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.pathname === "/api/v1/auth/login") {
      return new Response(JSON.stringify({ echoed: JSON.parse(init.body || "{}"), auth: headers.Authorization || null }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ path: u.pathname, method: init.method || "GET" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
});

async function rpc(body, headers = {}) {
  const req = new Request("https://mcp.chenmilin.xyz/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, ENV);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

test("health endpoint reports tool count", async () => {
  const res = await worker.fetch(new Request("https://mcp.chenmilin.xyz/health"), ENV);
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.ok(data.tools > 70, `expected >70 tools, got ${data.tools}`);
});

test("initialize negotiates protocol and returns server info", async () => {
  const { json } = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
  assert.equal(json.result.protocolVersion, "2025-03-26");
  assert.equal(json.result.serverInfo.name, "zhiguang-mcp");
  assert.deepEqual(json.result.capabilities, { tools: { listChanged: false } });
  const fallback = await rpc({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } });
  assert.equal(fallback.json.result.protocolVersion, "2025-06-18");
});

test("notifications return 202 and unknown method returns -32601", async () => {
  const notif = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(notif.status, 202);
  const bad = await rpc({ jsonrpc: "2.0", id: 3, method: "nope" });
  assert.equal(bad.json.error.code, -32601);
});

test("tools/list includes friendly and generated tools, excludes sse/internal/self", async () => {
  const { json } = await rpc({ jsonrpc: "2.0", id: 4, method: "tools/list" });
  const names = json.result.tools.map((t) => t.name);
  for (const friendly of ["search_posts", "get_post", "get_post_markdown", "get_feed", "list_news", "list_news_channels", "get_site_directory"]) {
    assert.ok(names.includes(friendly), `missing friendly ${friendly}`);
  }
  assert.ok(names.includes("search"));
  assert.ok(names.includes("login"));
  assert.ok(names.includes("me"));
  assert.ok(!names.includes("rpc"));
  assert.ok(!names.includes("chatStream"));
  for (const internalOp of ["ingest", "executeSingleCase", "getPost"]) {
    assert.ok(!names.includes(internalOp), `internal op ${internalOp} must be excluded`);
  }
});

test("friendly search_posts maps to /api/v1/search and returns content", async () => {
  const { json } = await rpc({
    jsonrpc: "2.0", id: 5, method: "tools/call",
    params: { name: "search_posts", arguments: { query: "知光", size: 3 } },
  });
  assert.equal(json.result.isError, false);
  assert.equal(JSON.parse(json.result.content[0].text).q, "知光");
  assert.equal(upstream.length, 1);
  assert.ok(upstream[0].url.includes("/api/v1/search?"));
  assert.ok(upstream[0].url.includes("size=3"));
});

test("generic tool forwards path/query/body and accessToken", async () => {
  const login = await rpc({
    jsonrpc: "2.0", id: 6, method: "tools/call",
    params: { name: "login", arguments: { body: { identifier: "a@b.c", password: "pw" } } },
  });
  assert.equal(login.json.result.isError, false);
  assert.equal(JSON.parse(login.json.result.content[0].text).echoed.identifier, "a@b.c");
  assert.equal(upstream[0].method, "POST");
  assert.ok(upstream[0].url.endsWith("/api/v1/auth/login"));

  const me = await rpc({
    jsonrpc: "2.0", id: 7, method: "tools/call",
    params: { name: "me", arguments: { accessToken: "tok-1" } },
  });
  assert.equal(me.json.result.isError, false);
  assert.equal(upstream[1].headers.Authorization, "Bearer tok-1");
  assert.equal(JSON.parse(me.json.result.content[0].text).user, "demo");
});

test("connection Authorization header is forwarded and upstream HTTP errors become isError", async () => {
  const noAuth = await rpc({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "me", arguments: {} } }, {});
  assert.equal(noAuth.json.result.isError, true);
  assert.ok(noAuth.json.result.content[0].text.startsWith("HTTP 401："));

  const withAuth = await rpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "me", arguments: {} } }, { Authorization: "Bearer header-tok" });
  assert.equal(withAuth.json.result.isError, false);

  const unknown = await rpc({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "nope", arguments: {} } });
  assert.equal(unknown.json.result.isError, true);
  assert.ok(unknown.json.result.content[0].text.includes("未知工具"));
});

test("tools/call notification gets 202 with no body", async () => {
  const notif = await rpc({ jsonrpc: "2.0", method: "tools/call", params: { name: "list_news_channels", arguments: {} } });
  assert.equal(notif.status, 202);
  assert.equal(notif.json, null);
});

test("POST to unknown path is 404 and GET-with-body is rejected clearly", async () => {
  const req = new Request("https://mcp.chenmilin.xyz/other", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const res = await worker.fetch(req, ENV);
  assert.equal(res.status, 404);

  const bad = await rpc({
    jsonrpc: "2.0", id: 12, method: "tools/call",
    params: { name: "me", arguments: { body: { x: 1 } } },
  });
  assert.equal(bad.json.result.isError, true);
  assert.ok(bad.json.result.content[0].text.includes("不接受 body"));
});

test("batch request returns results in order and skips notifications", async () => {
  const batch = await rpc([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ]);
  assert.ok(Array.isArray(batch.json));
  assert.equal(batch.json.length, 2);
  assert.equal(batch.json[0].id, 1);
  assert.equal(batch.json[1].id, 2);
});
