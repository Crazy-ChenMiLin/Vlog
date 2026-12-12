#!/usr/bin/env node
// 用 GitHub Contents API 提交文档，绕开 git push 的 TLS 不稳定问题。
// 只允许写 docs/ 下的文件；内容没变就不提交。

import { readFileSync, statSync } from "node:fs";

const token = process.env.GITHUB_TOKEN;
const repoFull = process.env.GITHUB_REPOSITORY;
if (!token || !repoFull) {
  console.error("缺少 GITHUB_TOKEN / GITHUB_REPOSITORY");
  process.exit(1);
}

const [owner, repo] = repoFull.split("/");
const files = (process.env.DOCS_FILES ?? "zhiguang_be/docs/API interface/openapi.json,zhiguang_be/docs/API interface/自动生成_API接口总览.md")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean);

const MAX_BYTES = 2 * 1024 * 1024;

async function api(path, init = {}) {
  return fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "zhiguang-docs-bot",
      ...(init.headers ?? {})
    }
  });
}

let changed = 0;

for (const path of files) {
  if (!path.startsWith("docs/") && !path.startsWith("zhiguang_be/docs/")) {
    console.error(`越界路径，拒绝提交: ${path}`);
    process.exit(1);
  }
  const bytes = statSync(path).size;
  if (bytes > MAX_BYTES) {
    console.error(`${path} 太大（${bytes} 字节），拒绝提交`);
    process.exit(1);
  }

  const content = readFileSync(path, "utf8");
  let sha;
  const cur = await api(`/repos/${owner}/${repo}/contents/${path}`);
  if (cur.ok) {
    const meta = await cur.json();
    sha = meta.sha;
    const existing = Buffer.from(meta.content ?? "", "base64").toString("utf8");
    if (existing === content) {
      console.log(`未变化：${path}`);
      continue;
    }
  } else if (cur.status !== 404) {
    console.error(`读取 ${path} 失败：HTTP ${cur.status}`);
    process.exit(1);
  }

  const res = await api(`/repos/${owner}/${repo}/contents/${path}`, {
    method: "PUT",
    body: JSON.stringify({
      message: "docs(auto): 同步 API 文档 [skip ci]",
      content: Buffer.from(content, "utf8").toString("base64"),
      ...(sha ? { sha } : {})
    })
  });

  if (!res.ok) {
    console.error(`提交 ${path} 失败：HTTP ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  const json = await res.json();
  console.log(`已提交：${path} (${json.commit?.sha?.slice(0, 8)})`);
  changed += 1;
}

console.log(changed === 0 ? "文档无变化" : `共提交 ${changed} 个文件`);
