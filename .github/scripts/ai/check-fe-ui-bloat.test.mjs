import assert from "node:assert/strict";
import test from "node:test";
import { inspectAddedLine, scanUnifiedDiff } from "./check-fe-ui-bloat.mjs";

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
