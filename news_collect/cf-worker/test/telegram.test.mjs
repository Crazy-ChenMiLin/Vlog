/**
 * 解析器单测：node --test news_collect/cf-worker/test/telegram.test.mjs
 * fixture 按 t.me/s 真实结构简化而来（含嵌套 div、<br>、链接、纯媒体消息）。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { htmlToText, parseChannelPage } from "../src/telegram.js";

const PAGE = `
<div class="tgme_channel_info">...</div>
<div class="tgme_widget_message_wrap js-widget_message_wrap">
  <div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="TestFlightCN/101">
    <div class="tgme_widget_message_bubble">
      <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn/x.jpg')" href="https://t.me/TestFlightCN/101"></a>
      <div class="tgme_widget_message_text js-message_text" dir="auto">Home Assistant 发布安全更新<br/>修复 orjson &amp; 依赖漏洞，建议尽快升级。<br/><br/><a href="https://example.com/release">发布说明</a></div>
      <div class="tgme_widget_message_footer">
        <span class="tgme_widget_message_date"><a href="https://t.me/TestFlightCN/101"><time datetime="2025-12-12T08:30:00+00:00">08:30</time></a></span>
      </div>
    </div>
  </div>
</div>
<div class="tgme_widget_message_wrap js-widget_message_wrap">
  <div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="TestFlightCN/102">
    <div class="tgme_widget_message_bubble">
      <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn/y.jpg')" href="https://t.me/TestFlightCN/102"></a>
    </div>
  </div>
</div>
<div class="tgme_widget_message_wrap js-widget_message_wrap">
  <div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="TestFlightCN/103">
    <div class="tgme_widget_message_bubble">
      <div class="tgme_widget_message_text js-message_text" dir="auto"><div class="tgme_widget_message_text_div">引用块内容</div><p>第一段</p><p>第二段 &lt;tag&gt;</p></div>
      <div class="tgme_widget_message_footer"><time datetime="2025-12-12T09:00:00+00:00">09:00</time></div>
    </div>
  </div>
</div>
`;

test("htmlToText 保留换行并解码实体", () => {
  const text = htmlToText("A<br/>B &amp; C &lt;x&gt;<p>D</p>");
  assert.equal(text, "A\nB & C <x>\nD");
});

test("整页解析：跳过纯媒体、按新→旧排序、字段对齐", () => {
  const items = parseChannelPage(PAGE, "TestFlightCN", 20);
  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map((item) => item.messageId),
    ["103", "101"]
  );

  const first = items.find((item) => item.messageId === "101");
  assert.equal(first.title, "Home Assistant 发布安全更新");
  assert.match(first.description, /修复 orjson & 依赖漏洞/);
  assert.equal(first.sourceUrl, "https://t.me/TestFlightCN/101");
  assert.equal(first.publishedAt, "2025-12-12T08:30:00+00:00");

  const nested = items.find((item) => item.messageId === "103");
  assert.match(nested.content, /引用块内容/);
  assert.match(nested.content, /第二段 <tag>/);
});

test("maxItems 生效", () => {
  assert.equal(parseChannelPage(PAGE, "TestFlightCN", 1).length, 1);
});

test("长单行消息在句子边界切成标题 + 摘要", () => {
  const longLine =
    "微软呼吁美国明年上半年立法，禁止发布破解加密等危险 AI 能力。史密斯表示，五点方案包括禁止用于破解加密的 AI，并对最先进模型实施政府监管。";
  const html = `<div class="tgme_widget_message_wrap"><div data-post="sspai/9">
    <div class="tgme_widget_message_text">${longLine}</div>
    <time datetime="2025-12-12T10:00:00+00:00"></time></div></div>`;
  const [item] = parseChannelPage(html, "sspai", 5);

  assert.ok(item.title.length <= 81, `title too long: ${item.title.length}`);
  assert.equal(item.title, "微软呼吁美国明年上半年立法，禁止发布破解加密等危险 AI 能力。");
  assert.match(item.description, /史密斯表示/);
  assert.match(item.content, /五点方案/);
});
