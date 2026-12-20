import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "cli.mjs");

function runCli(args, { env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function startMockServer(handler) {
  const server = http.createServer(async (req, res) => {
    try {
      const body = await readRequestBody(req);
      await handler(req, res, body);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      }
      res.end(JSON.stringify({ code: "MOCK_ERROR", message: String(err?.stack || err) }));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, base: `http://127.0.0.1:${port}` };
}

async function closeServer(server) {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

function json(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function noContent(res) {
  res.writeHead(204);
  res.end();
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "zg-cli-test-"));
}

function testEnv(base, configDir, extra = {}) {
  const env = {
    ...process.env,
    ZG_API_BASE: base,
    ZG_WEB_BASE: "https://example.test",
    ZG_CONFIG_DIR: configDir,
    ...extra,
  };
  delete env.ZG_TOKEN;
  delete env.ZG_IDENTIFIER;
  return env;
}

test("publish：草稿 → 预签名直传 → 确认 → 元数据 → 发布", async (t) => {
  const presignBodies = [];
  let uploadedImage = null;
  let uploadedContent = null;
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const { server, base } = await startMockServer(async (req, res, body) => {
    const url = new URL(req.url, "http://localhost");
    const isJsonBody = String(req.headers["content-type"] || "").includes("application/json");
    const jsonBody = isJsonBody && body.length ? JSON.parse(body.toString("utf8")) : null;

    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      assert.equal(jsonBody.identifier, "tester@example.com");
      assert.equal(jsonBody.identifierType, "EMAIL");
      assert.equal(jsonBody.password, "secret");
      json(res, 200, {
        user: { id: 1, nickname: "测试用户", zhId: "tester" },
        token: {
          accessToken: "access-1",
          accessTokenExpiresAt: future,
          refreshToken: "refresh-1",
          refreshTokenExpiresAt: future,
        },
      });
      return;
    }

    if (req.method === "PUT" && url.pathname === "/upload/img.png") {
      uploadedImage = body;
      assert.equal(req.headers["content-type"], "image/png");
      res.writeHead(200, { ETag: '"etag-img"' });
      res.end();
      return;
    }
    if (req.method === "PUT" && url.pathname === "/upload/content.md") {
      uploadedContent = body;
      assert.equal(req.headers["content-type"], "text/markdown");
      res.writeHead(200, { ETag: '"etag-content"' });
      res.end();
      return;
    }

    assert.equal(req.headers.authorization, "Bearer access-1", `${req.method} ${url.pathname}`);

    if (req.method === "POST" && url.pathname === "/api/v1/knowposts/drafts") {
      json(res, 200, { id: "1001" });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/storage/presign") {
      presignBodies.push(jsonBody);
      if (jsonBody.scene === "knowpost_image") {
        json(res, 200, {
          objectKey: "posts/1001/images/cover.png",
          putUrl: `${base}/upload/img.png`,
          publicUrl: `${base}/public/cover.png`,
          headers: { "Content-Type": jsonBody.contentType },
          expiresIn: 600,
        });
        return;
      }
      if (jsonBody.scene === "knowpost_content") {
        json(res, 200, {
          objectKey: `posts/1001/content${jsonBody.ext}`,
          putUrl: `${base}/upload/content${jsonBody.ext}`,
          publicUrl: `${base}/public/content${jsonBody.ext}`,
          headers: { "Content-Type": jsonBody.contentType },
          expiresIn: 600,
        });
        return;
      }
      json(res, 400, { code: "BAD_REQUEST", message: `unexpected scene: ${jsonBody.scene}` });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/knowposts/1001/content/confirm") {
      assert.deepEqual(jsonBody, {
        objectKey: "posts/1001/content.md",
        etag: '"etag-content"',
        size: uploadedContent.length,
        sha256: createHash("sha256").update(uploadedContent).digest("hex"),
      });
      noContent(res);
      return;
    }
    if (req.method === "PATCH" && url.pathname === "/api/v1/knowposts/1001") {
      assert.deepEqual(jsonBody, {
        title: "测试文章",
        tags: ["java", "测试"],
        imgUrls: [`${base}/public/cover.png`],
        visible: "public",
        isTop: false,
        description: "自定义摘要",
      });
      noContent(res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/knowposts/1001/publish") {
      noContent(res);
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const env = testEnv(base, tmp, { ZG_PASSWORD: "secret" });
  const markdownPath = path.join(tmp, "article.md");
  fs.writeFileSync(markdownPath, "# 测试文章\n\n第一段正文。\n第二行。\n", "utf8");
  const imagePath = path.join(tmp, "cover.png");
  const imageBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  fs.writeFileSync(imagePath, imageBytes);

  const login = await runCli(["login", "--identifier", "tester@example.com"], { env });
  assert.equal(login.code, 0, login.stderr || login.stdout);
  assert.match(login.stdout, /登录成功/);

  const publish = await runCli(
    [
      "publish",
      markdownPath,
      "--image",
      imagePath,
      "--tags",
      "java，测试,java",
      "--description",
      "自定义摘要",
    ],
    { env },
  );
  assert.equal(publish.code, 0, publish.stderr || publish.stdout);
  assert.match(publish.stdout, /发布成功/);
  assert.match(publish.stdout, /https:\/\/example\.test\/post\/1001/);

  assert.equal(uploadedContent.toString("utf8"), "第一段正文。\n第二行。\n");
  assert.deepEqual(uploadedImage, imageBytes);
  assert.deepEqual(presignBodies, [
    { scene: "knowpost_image", postId: "1001", contentType: "image/png", ext: ".png" },
    { scene: "knowpost_content", postId: "1001", contentType: "text/markdown", ext: ".md" },
  ]);

  const store = JSON.parse(fs.readFileSync(path.join(tmp, "tokens.json"), "utf8"));
  assert.equal(store.tokens[base].accessToken, "access-1");
  assert.equal(store.tokens[base].refreshToken, "refresh-1");
});

test("401 时自动刷新令牌并重试，刷新后的令牌写回登录态", async (t) => {
  let refreshAttempts = 0;
  let mineAttempts = 0;
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const { server, base } = await startMockServer(async (req, res, body) => {
    const url = new URL(req.url, "http://localhost");
    const isJsonBody = String(req.headers["content-type"] || "").includes("application/json");
    const jsonBody = isJsonBody && body.length ? JSON.parse(body.toString("utf8")) : null;

    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      json(res, 200, {
        user: { id: 2, nickname: "刷新测试" },
        token: {
          accessToken: "old-access",
          accessTokenExpiresAt: future,
          refreshToken: "old-refresh",
          refreshTokenExpiresAt: future,
        },
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/auth/token/refresh") {
      refreshAttempts++;
      assert.equal(req.headers.authorization, undefined);
      assert.deepEqual(jsonBody, { refreshToken: "old-refresh" });
      json(res, 200, {
        accessToken: "new-access",
        accessTokenExpiresAt: future,
        refreshToken: "new-refresh",
        refreshTokenExpiresAt: future,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/knowposts/mine") {
      mineAttempts++;
      if (req.headers.authorization === "Bearer old-access") {
        json(res, 401, { code: "UNAUTHORIZED", message: "access token expired" });
        return;
      }
      assert.equal(req.headers.authorization, "Bearer new-access");
      json(res, 200, {
        items: [{ id: "77", title: "刷新后的文章" }],
        page: 1,
        size: 20,
        hasMore: false,
      });
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const env = testEnv(base, tmp, { ZG_PASSWORD: "secret" });
  const login = await runCli(["login", "--identifier", "13800138000"], { env });
  assert.equal(login.code, 0, login.stderr || login.stdout);

  const mine = await runCli(["mine"], { env });
  assert.equal(mine.code, 0, mine.stderr || mine.stdout);
  assert.match(mine.stdout, /刷新后的文章/);
  assert.equal(refreshAttempts, 1);
  assert.equal(mineAttempts, 2);

  const store = JSON.parse(fs.readFileSync(path.join(tmp, "tokens.json"), "utf8"));
  assert.equal(store.tokens[base].accessToken, "new-access");
  assert.equal(store.tokens[base].refreshToken, "new-refresh");
});

test("发布失败时保留草稿 ID 并给出 --draft 续跑提示", async (t) => {
  const { server, base } = await startMockServer(async (req, res, body) => {
    const url = new URL(req.url, "http://localhost");
    const isJsonBody = String(req.headers["content-type"] || "").includes("application/json");
    const jsonBody = isJsonBody && body.length ? JSON.parse(body.toString("utf8")) : null;

    if (req.method === "POST" && url.pathname === "/api/v1/auth/login") {
      json(res, 200, {
        user: { id: 3, nickname: "失败测试" },
        token: {
          accessToken: "access-3",
          accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
          refreshToken: "refresh-3",
          refreshTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
        },
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/knowposts/drafts") {
      json(res, 200, { id: "555" });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/storage/presign") {
      assert.equal(jsonBody.scene, "knowpost_content");
      json(res, 400, { code: "BAD_REQUEST", message: "预签名失败了" });
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const env = testEnv(base, tmp, { ZG_PASSWORD: "secret" });
  const markdownPath = path.join(tmp, "article.md");
  fs.writeFileSync(markdownPath, "# 会失败的文章\n\n正文。\n", "utf8");

  const login = await runCli(["login", "--identifier", "13800138000"], { env });
  assert.equal(login.code, 0, login.stderr || login.stdout);

  const publish = await runCli(["publish", markdownPath], { env });
  assert.equal(publish.code, 1);
  assert.match(publish.stderr, /预签名失败了/);
  assert.match(publish.stderr, /--draft 555/);
});

test("publish --dry-run：不登录、不请求，只展示计划", async () => {
  const tmp = makeTempDir();
  try {
    const markdownPath = path.join(tmp, "draft.md");
    fs.writeFileSync(markdownPath, "# 只看看\n\n正文。\n", "utf8");
    const env = testEnv("http://127.0.0.1:1", path.join(tmp, "config"));
    const result = await runCli(["publish", markdownPath, "--dry-run", "--tags", "随笔"], { env });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /dry-run/);
    assert.match(result.stdout, /标题：只看看/);
    assert.match(result.stdout, /标签：随笔/);
    assert.equal(fs.existsSync(path.join(tmp, "config", "tokens.json")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("浏览与检索命令：feed / search / suggest / markdown / news / channels / sites / directory / comments", async (t) => {
  const { server, base } = await startMockServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");

    if (req.method === "GET" && url.pathname === "/api/v1/knowposts/feed") {
      assert.equal(url.searchParams.get("page"), "2");
      assert.equal(url.searchParams.get("size"), "10");
      assert.equal(url.searchParams.get("priceType"), "paid");
      assert.equal(req.headers.authorization, "Bearer token-read");
      json(res, 200, {
        items: [
          {
            id: "101",
            title: "付费文章",
            authorNickname: "作者甲",
            isPaid: true,
            priceFen: 1990,
            tags: ["java"],
          },
        ],
        page: 2,
        size: 10,
        hasMore: true,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/search") {
      assert.equal(url.searchParams.get("q"), "MCP");
      assert.equal(url.searchParams.get("size"), "5");
      assert.equal(url.searchParams.get("tags"), "java,编程");
      assert.equal(url.searchParams.get("priceType"), "free");
      assert.equal(url.searchParams.get("after"), "cursor-1");
      assert.equal(req.headers.authorization, undefined);
      json(res, 200, {
        items: [
          {
            id: "202",
            title: "MCP 指南",
            authorNickname: "作者乙",
            isPaid: false,
            tags: ["编程"],
          },
        ],
        nextAfter: "cursor-2",
        hasMore: true,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/search/suggest") {
      assert.equal(url.searchParams.get("prefix"), "知");
      assert.equal(url.searchParams.get("size"), "3");
      json(res, 200, { items: ["知光", "知识"] });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/geo/posts/101.md") {
      res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8" });
      res.end("# 正文\n\nMarkdown 内容\n");
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/know-posts-bot/feed") {
      assert.equal(url.searchParams.get("page"), "1");
      assert.equal(url.searchParams.get("size"), "5");
      assert.equal(url.searchParams.get("channel"), "GitHub");
      json(res, 200, {
        items: [
          { id: "301", channel: "GitHub", title: "资讯一", publishedAt: "2026-12-20T08:00:00Z" },
        ],
        page: 1,
        size: 5,
        hasMore: false,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/know-posts-bot/channels") {
      json(res, 200, { channels: [{ channel: "GitHub", count: 12 }] });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/sites") {
      assert.equal(url.searchParams.get("q"), "导航");
      assert.equal(url.searchParams.get("category"), "ai");
      json(res, 200, {
        categories: [{ key: "ai", label: "AI", count: 1 }],
        items: [
          {
            id: "s1",
            name: "知光站点导航",
            domain: "site.example.test",
            url: "https://site.example.test",
            category: "ai",
            categoryLabel: "AI",
            statusText: "在线",
            description: "站点导航示例",
          },
        ],
        total: 1,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/geo/llms.txt") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("# 知光站点目录\n");
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/v1/comments") {
      assert.equal(url.searchParams.get("postId"), "101");
      assert.equal(url.searchParams.get("page"), "2");
      assert.equal(url.searchParams.get("size"), "5");
      json(res, 200, [
        {
          id: 1,
          postId: 101,
          userId: 2,
          authorType: "USER",
          content: "主评论",
          nickname: "用户甲",
          replies: [
            {
              id: 2,
              postId: 101,
              userId: 3,
              authorType: "AGENT",
              replyCommentId: 1,
              content: "Agent 回复",
              nickname: "知光 Agent",
            },
          ],
        },
      ]);
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const env = testEnv(base, tmp);
  const envWithToken = { ...env, ZG_TOKEN: "token-read" };

  const feed = await runCli(["feed", "--page", "2", "--size", "10", "--price-type", "paid"], {
    env: envWithToken,
  });
  assert.equal(feed.code, 0, feed.stderr || feed.stdout);
  assert.match(feed.stdout, /付费文章/);
  assert.match(feed.stdout, /付费 ¥19\.9/);
  assert.match(feed.stdout, /还有更多/);

  const search = await runCli(
    ["search", "MCP", "--size", "5", "--tags", "java,编程", "--price-type", "free", "--after", "cursor-1"],
    { env },
  );
  assert.equal(search.code, 0, search.stderr || search.stdout);
  assert.match(search.stdout, /MCP 指南/);
  assert.match(search.stdout, /--after cursor-2/);

  const suggest = await runCli(["suggest", "知", "--size", "3"], { env });
  assert.equal(suggest.code, 0, suggest.stderr || suggest.stdout);
  assert.match(suggest.stdout, /1\. 知光/);
  assert.match(suggest.stdout, /2\. 知识/);

  const markdown = await runCli(["markdown", "101"], { env });
  assert.equal(markdown.code, 0, markdown.stderr || markdown.stdout);
  assert.equal(markdown.stdout, "# 正文\n\nMarkdown 内容\n");

  const news = await runCli(["news", "--page", "1", "--size", "5", "--channel", "GitHub"], { env });
  assert.equal(news.code, 0, news.stderr || news.stdout);
  assert.match(news.stdout, /\[GitHub\]/);
  assert.match(news.stdout, /资讯一/);

  const channels = await runCli(["channels", "--json"], { env });
  assert.equal(channels.code, 0, channels.stderr || channels.stdout);
  assert.deepEqual(JSON.parse(channels.stdout), { channels: [{ channel: "GitHub", count: 12 }] });

  const sites = await runCli(["sites", "导航", "--category", "ai"], { env });
  assert.equal(sites.code, 0, sites.stderr || sites.stdout);
  assert.match(sites.stdout, /知光站点导航/);
  assert.match(sites.stdout, /站点导航示例/);

  const directory = await runCli(["directory"], { env });
  assert.equal(directory.code, 0, directory.stderr || directory.stdout);
  assert.equal(directory.stdout, "# 知光站点目录\n");

  const comments = await runCli(["comments", "101", "--page", "2", "--size", "5"], { env });
  assert.equal(comments.code, 0, comments.stderr || comments.stdout);
  assert.match(comments.stdout, /用户甲：主评论/);
  assert.match(comments.stdout, /知光 Agent：Agent 回复/);
});

test("管理类命令：update / visibility / top / comment / delete", async (t) => {
  let deleted = 0;
  const { server, base } = await startMockServer(async (req, res, body) => {
    const url = new URL(req.url, "http://localhost");
    const jsonBody = body.length ? JSON.parse(body.toString("utf8")) : null;
    assert.equal(req.headers.authorization, "Bearer token-write");

    if (req.method === "PATCH" && url.pathname === "/api/v1/knowposts/101") {
      assert.deepEqual(jsonBody, {
        title: "新标题",
        tags: ["a", "b"],
        description: "",
        visible: "private",
        isTop: true,
      });
      noContent(res);
      return;
    }
    if (req.method === "PATCH" && url.pathname === "/api/v1/knowposts/101/visibility") {
      assert.deepEqual(jsonBody, { visible: "followers" });
      noContent(res);
      return;
    }
    if (req.method === "PATCH" && url.pathname === "/api/v1/knowposts/101/top") {
      assert.deepEqual(jsonBody, { isTop: false });
      noContent(res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/comments") {
      assert.deepEqual(jsonBody, { postId: "101", content: "写得好" });
      noContent(res);
      return;
    }
    if (req.method === "DELETE" && url.pathname === "/api/v1/knowposts/101") {
      deleted++;
      noContent(res);
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const env = { ...testEnv(base, tmp), ZG_TOKEN: "token-write" };
  const badUpdate = await runCli(["update", "101", "--description", "x".repeat(51)], { env });
  assert.equal(badUpdate.code, 1);
  assert.match(badUpdate.stderr, /50/);

  const update = await runCli(
    ["update", "101", "--title", " 新标题 ", "--tags", "a,b", "--description", "", "--visible", "private", "--top"],
    { env },
  );
  assert.equal(update.code, 0, update.stderr || update.stdout);
  assert.match(update.stdout, /元数据已更新/);

  const visibility = await runCli(["visibility", "101", "followers"], { env });
  assert.equal(visibility.code, 0, visibility.stderr || visibility.stdout);
  assert.match(visibility.stdout, /followers/);

  const top = await runCli(["top", "101", "--off"], { env });
  assert.equal(top.code, 0, top.stderr || top.stdout);
  assert.match(top.stdout, /取消置顶/);

  const comment = await runCli(["comment", "101", "写得好"], { env });
  assert.equal(comment.code, 0, comment.stderr || comment.stdout);
  assert.match(comment.stdout, /评论已发表/);

  const denied = await runCli(["delete", "101"], { env });
  assert.equal(denied.code, 1);
  assert.match(denied.stderr, /--yes/);

  const del = await runCli(["delete", "101", "--yes"], { env });
  assert.equal(del.code, 0, del.stderr || del.stdout);
  assert.equal(deleted, 1);
  assert.match(del.stdout, /已删除文章 101/);
});

test("注册与重置密码：agreeTerms 必填，注册保存登录态，重置后清除本地登录态", async (t) => {
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const { server, base } = await startMockServer(async (req, res, body) => {
    const url = new URL(req.url, "http://localhost");
    const jsonBody = body.length ? JSON.parse(body.toString("utf8")) : null;

    if (req.method === "POST" && url.pathname === "/api/v1/auth/register") {
      assert.deepEqual(jsonBody, {
        identifier: "new@example.com",
        identifierType: "EMAIL",
        code: "123456",
        password: "secret",
        agreeTerms: true,
      });
      json(res, 200, {
        user: { id: 9, nickname: "新用户" },
        token: {
          accessToken: "new-access",
          accessTokenExpiresAt: future,
          refreshToken: "new-refresh",
          refreshTokenExpiresAt: future,
        },
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/auth/password/reset") {
      assert.deepEqual(jsonBody, {
        identifier: "new@example.com",
        identifierType: "EMAIL",
        code: "654321",
        newPassword: "new-password",
      });
      noContent(res);
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const env = testEnv(base, tmp);

  const noTerms = await runCli(
    ["register", "--identifier", "new@example.com", "--code", "123456"],
    { env },
  );
  assert.equal(noTerms.code, 1);
  assert.match(noTerms.stderr, /--agree-terms/);

  const register = await runCli(
    [
      "register",
      "--identifier",
      "new@example.com",
      "--code",
      "123456",
      "--password",
      "secret",
      "--agree-terms",
    ],
    { env },
  );
  assert.equal(register.code, 0, register.stderr || register.stdout);
  assert.match(register.stdout, /注册成功/);

  const storeAfterRegister = JSON.parse(fs.readFileSync(path.join(tmp, "tokens.json"), "utf8"));
  assert.equal(storeAfterRegister.tokens[base].accessToken, "new-access");

  const reset = await runCli(
    ["reset-password", "--identifier", "new@example.com", "--code", "654321", "--new-password", "new-password"],
    { env },
  );
  assert.equal(reset.code, 0, reset.stderr || reset.stdout);
  assert.match(reset.stdout, /密码已重置/);

  const storeAfterReset = JSON.parse(fs.readFileSync(path.join(tmp, "tokens.json"), "utf8"));
  assert.equal(storeAfterReset.tokens[base], undefined);
});

test("阅读类显式令牌失效时不会静默降级为匿名请求", async (t) => {
  let feedAttempts = 0;
  const { server, base } = await startMockServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/v1/knowposts/feed") {
      feedAttempts++;
      assert.equal(req.headers.authorization, "Bearer expired-token");
      json(res, 401, { code: "UNAUTHORIZED", message: "token expired" });
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const env = { ...testEnv(base, tmp), ZG_TOKEN: "expired-token" };

  const feed = await runCli(["feed"], { env });
  assert.equal(feed.code, 1);
  assert.match(feed.stderr, /token expired/);
  assert.equal(feedAttempts, 1);
});

test("存储登录态刷新失败时阅读命令提示并按匿名身份回退", async (t) => {
  const { server, base } = await startMockServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/v1/knowposts/feed") {
      assert.equal(req.headers.authorization, undefined);
      json(res, 200, { items: [{ id: "1", title: "公开内容" }], page: 1, size: 20, hasMore: false });
      return;
    }
    json(res, 404, { code: "NOT_FOUND", message: `${req.method} ${url.pathname}` });
  });

  const tmp = makeTempDir();
  t.after(async () => {
    await closeServer(server);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  fs.writeFileSync(
    path.join(tmp, "tokens.json"),
    JSON.stringify({
      version: 1,
      tokens: {
        [base]: {
          accessToken: "expired-access",
          accessTokenExpiresAt: "2000-01-01T00:00:00.000Z",
          refreshToken: null,
          refreshTokenExpiresAt: null,
        },
      },
    }),
    "utf8",
  );
  const env = testEnv(base, tmp);

  const feed = await runCli(["feed"], { env });
  assert.equal(feed.code, 0, feed.stderr || feed.stdout);
  assert.match(feed.stdout, /公开内容/);
  assert.match(feed.stderr, /登录态已过期/);
});
