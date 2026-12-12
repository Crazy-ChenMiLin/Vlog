#!/usr/bin/env node
// 用 Git Data API 一次性提交多个文档文件，避免每条文件一个 commit。
// 只允许写 docs/ 与 zhiguang_be/docs/ 下的文件；内容没变就不提交。

import { readFileSync, statSync } from "node:fs";

const token = process.env.GITHUB_TOKEN;
const repoFull = process.env.GITHUB_REPOSITORY;
const branch = process.env.GITHUB_REF_NAME || "main";
if (!token || !repoFull) {
  console.error("缺少 GITHUB_TOKEN / GITHUB_REPOSITORY");
  process.exit(1);
}

const [owner, repo] = repoFull.split("/");
const files = (process.env.DOCS_FILES ??
  "zhiguang_be/docs/API interface/openapi.json,zhiguang_be/docs/API interface/自动生成_API接口总览.md")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean);

const MAX_BYTES = 2 * 1024 * 1024;
const MESSAGE = "docs(auto): 同步 API 文档 [skip ci]";

async function api(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "zhiguang-docs-bot",
      ...(init.headers ?? {})
    }
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    throw new Error(`${path} -> HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  return json;
}

function allowed(path) {
  return path.startsWith("docs/") || path.startsWith("zhiguang_be/docs/");
}

// 1. 取当前提交与树
const ref = await api(`/repos/${owner}/${repo}/git/ref/heads/${branch}`);
const headSha = ref.object.sha;
const headCommit = await api(`/repos/${owner}/${repo}/git/commits/${headSha}`);
const baseTree = headCommit.tree.sha;

// 2. 逐文件比较，收集真正变化的
const entries = [];
for (const path of files) {
  if (!allowed(path)) {
    console.error(`越界路径，拒绝提交: ${path}`);
    process.exit(1);
  }
  const bytes = statSync(path).size;
  if (bytes > MAX_BYTES) {
    console.error(`${path} 太大（${bytes} 字节）`);
    process.exit(1);
  }
  const content = readFileSync(path, "utf8");

  let existing = "";
  try {
    const cur = await api(`/repos/${owner}/${repo}/contents/${encodeURI(path)}?ref=${branch}`);
    if (cur?.content) existing = Buffer.from(cur.content, "base64").toString("utf8");
  } catch (e) {
    if (!String(e.message).includes("HTTP 404")) throw e;
  }

  if (existing === content) {
    console.log(`未变化：${path}`);
    continue;
  }

  const blob = await api(`/repos/${owner}/${repo}/git/blobs`, {
    method: "POST",
    body: JSON.stringify({ content, encoding: "utf-8" })
  });
  entries.push({ path, sha: blob.sha });
  console.log(`待提交：${path}`);
}

if (entries.length === 0) {
  console.log("文档无变化，不提交");
  process.exit(0);
}

// 3. 建树 → 建提交 → 移动分支（单次提交）
const tree = await api(`/repos/${owner}/${repo}/git/trees`, {
  method: "POST",
  body: JSON.stringify({
    base_tree: baseTree,
    tree: entries.map(e => ({ path: e.path, mode: "100644", type: "blob", sha: e.sha }))
  })
});

const commit = await api(`/repos/${owner}/${repo}/git/commits`, {
  method: "POST",
  body: JSON.stringify({ message: MESSAGE, tree: tree.sha, parents: [headSha] })
});

await api(`/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
  method: "PATCH",
  body: JSON.stringify({ sha: commit.sha, force: false })
});

console.log(`已提交 ${entries.length} 个文件：${commit.sha.slice(0, 8)}`);
