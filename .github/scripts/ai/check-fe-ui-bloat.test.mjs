import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  extractLeadCopyBlocks,
  findRedundantLeadCopy,
  inspectAddedLine,
  scanRedundantLeadCopy,
  scanUnifiedDiff
} from "./check-fe-ui-bloat.mjs";

const LEAD_COPY_SOURCE = [
  '<MainHeader subtitle="用 CLI 或 MCP 接入知光的内容与接口能力" />',
  '<h2 className={styles.heroTitle}>用 CLI 或 MCP 把知光接进你的工作流</h2>',
  '<p className={styles.heroDesc}>知光同时提供命令行工具 zhiguang-cli 与远程 MCP Server：在终端里登录、发布和管理文章，或把搜索、阅读与全量接口能力接进 AI 客户端。</p>',
  '<h3 className={styles.accessTitle}>接进 AI 客户端</h3>',
  '<p className={styles.prose}>正文里的普通说明不参与导语重复检查。</p>'
].join("\n");

test("blocks AI explanatory filterTip and tabHint lines", () => {
  assert.ok(inspectAddedLine(`<span className={styles.filterTip}>`).length > 0);
  assert.ok(inspectAddedLine(`<span className={styles.tabHint}>`).length > 0);
  assert.ok(inspectAddedLine(`{priceType === "paid" ? "点开付费文章可直接查看并扫码解锁" : "支持按公开与付费专栏筛选"}`).length > 0);
  assert.ok(inspectAddedLine(`{tab === "posts" ? "站内原创专栏与深度教程" : "技术频道实时聚合 · 点击卡片直达原文"}`).length > 0);
});

test("allows legitimate upload, payment, status, and accessibility strings", () => {
  assert.deepEqual(inspectAddedLine(`<span className={styles.qrTip}>请使用支付宝扫码完成支付，付款后自动解锁</span>`), []);
  assert.deepEqual(inspectAddedLine(`<span className={styles.pasteHint}>点击 / 拖拽</span>`), []);
  assert.deepEqual(inspectAddedLine(`<span className={styles.ragHint}>Enter 发送 · Shift + Enter 换行</span>`), []);
  assert.deepEqual(inspectAddedLine(`<span className={styles.subHint}>商品已停售</span>`), []);
  assert.deepEqual(inspectAddedLine(`placeholder="支持按标题筛选"`), []);
  assert.deepEqual(inspectAddedLine(`// 获取首页 Feed 列表（公开内容，支持按公开/付费筛选）`), []);
});

test("blocks repeated lead copy across subtitle / hero / card titles", () => {
  const blocks = extractLeadCopyBlocks(LEAD_COPY_SOURCE);
  const hits = findRedundantLeadCopy(blocks);
  assert.ok(hits.some((hit) => hit.common === "用cli或mcp"));
  assert.ok(hits.some((hit) => hit.common === "接进ai客户端"));
  assert.ok(!hits.some((hit) => hit.line === 5));
});

test("lead copy duplication only fires for changed lines and can be ignored", () => {
  const blocks = extractLeadCopyBlocks(LEAD_COPY_SOURCE);
  assert.equal(findRedundantLeadCopy(blocks, new Set([99])).length, 0);
  assert.ok(findRedundantLeadCopy(blocks, new Set([2])).length > 0);

  const ignoredSource = LEAD_COPY_SOURCE.replace(
    "</h2>",
    "{/* ui-lint-ignore */}</h2>"
  );
  const ignoredHits = findRedundantLeadCopy(extractLeadCopyBlocks(ignoredSource));
  assert.ok(!ignoredHits.some((hit) => hit.common === "用cli或mcp"));
});

test("scanRedundantLeadCopy reads touched TSX files from the repo root", () => {
  const root = mkdtempSync(join(tmpdir(), "zg-ui-copy-"));
  const relative = "zhiguang_fe/src/pages/Demo.tsx";
  const lines = LEAD_COPY_SOURCE.split("\n");
  try {
    mkdirSync(join(root, dirname(relative)), { recursive: true });
    writeFileSync(join(root, relative), LEAD_COPY_SOURCE, "utf8");
    const diff = [`+++ b/${relative}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
    const hits = scanRedundantLeadCopy(diff, root);
    assert.ok(hits.length > 0);
    assert.equal(hits[0].file, relative);
    assert.match(hits[0].reason, /重复/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("scans unified diff only for non-test tsx/jsx files", () => {
  const diff = [
    "+++ b/zhiguang_fe/src/pages/HomePage.tsx",
    "@@ -658,0 +659,2 @@",
    '+                  <span className={styles.filterTip}>',
    '+                    支持按公开与付费专栏筛选',
    "+++ b/zhiguang_fe/src/__tests__/market/HomePagePaidFilter.test.tsx",
    "@@ -10,0 +11,1 @@",
    '+                  <span className={styles.filterTip}>支持按公开与付费专栏筛选</span>'
  ].join("\n");

  const hits = scanUnifiedDiff(diff);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].file, "zhiguang_fe/src/pages/HomePage.tsx");
  assert.equal(hits[0].line, 659);
  assert.equal(hits[1].line, 660);
});
