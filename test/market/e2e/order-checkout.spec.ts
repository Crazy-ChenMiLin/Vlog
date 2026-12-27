import { expect, test } from "@playwright/test";

const qrUrl = "https://checkout-fixture.invalid/qr.png";
const buyer = { id: "1001", nickname: "测试买家", roles: [] };
const order = {
  id: "1", orderNo: "10001", listingId: "201", postId: "301", title: "付费知文",
  sellerId: "501", sellerNickname: "测试作者", amountFen: 100,
  status: "PENDING_PAYMENT", statusLabel: "待支付", hasEntitlement: false,
  purchaseUrl: null, purchaseQrCode: qrUrl, listingStatus: "OFF_SALE",
  expiresAt: null, alipayTradeNo: null, paidAt: null, createdAt: "2026-12-07T08:10:00Z"
};

test("仅有二维码也能打开独立收银台，关闭或支付完成后恢复订单列表", async ({ page }) => {
  let paid = false;
  const paidOrder = { ...order, status: "PAID", statusLabel: "已支付", hasEntitlement: true, purchaseQrCode: null };
  await page.addInitScript(user => {
    localStorage.setItem("zhiguang_current_user", JSON.stringify(user));
    localStorage.setItem("zhiguang_auth_tokens", JSON.stringify({
      accessToken: "mock-buyer", refreshToken: "mock-refresh", expiresAt: Date.now() + 3_600_000
    }));
  }, buyer);
  await page.route("**/api/**", route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/v1/auth/me") return route.fulfill({ json: buyer });
    if (pathname.endsWith("/listing-order-lines")) return route.fulfill({ json: {
      items: [paid ? paidOrder : order], total: 1, page: 1, size: 20,
      paidCount: Number(paid), purchasedCount: Number(paid), paidTotalFen: paid ? 100 : 0
    } });
    if (pathname.endsWith("/10001/refresh")) return route.fulfill({ json: paid ? paidOrder : order });
    return route.fulfill({ json: { count: 0, items: [] } });
  });
  let brokenQr = true;
  await page.route(qrUrl, route => brokenQr ? route.fulfill({ status: 404 }) : route.fulfill({
    contentType: "image/png",
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=", "base64")
  }));

  await page.goto("/orders");
  const checkout = page.getByRole("dialog", { name: "扫码支付" });
  const pay = page.getByRole("button", { name: "去支付" });
  const back = checkout.getByRole("button", { name: "返回订单" });

  await pay.click();
  await expect(checkout).toBeVisible();
  await expect(checkout.getByRole("link", { name: "打开扫码入口" })).toBeVisible();
  await expect(back).toBeFocused();
  expect(await checkout.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.matches(":modal") && rect.left === 0 && rect.top === 0 &&
      rect.width === window.innerWidth && rect.height === window.innerHeight &&
      getComputedStyle(el).backgroundColor === "rgb(36, 33, 30)";
  })).toBe(true);
  const table = page.getByRole("table", { name: "我的订单列表" });
  expect(await table.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.left + 1, innerWidth - 1));
    const y = Math.max(0, Math.min(rect.top + 1, innerHeight - 1));
    return Boolean(document.elementFromPoint(x, y)?.closest("dialog:modal"));
  })).toBe(true);
  await page.getByLabel("订单状态").evaluate((el: HTMLElement) => el.focus());
  await expect(back).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("hidden");

  await back.click();
  await expect(checkout).toBeHidden();
  await expect(pay).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");

  brokenQr = false;
  await pay.click();
  const qr = checkout.getByRole("img", { name: "支付宝付款二维码" });
  await expect(qr).toBeVisible();
  await expect.poll(() => qr.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(checkout).toBeHidden();
  await expect(pay).toBeFocused();

  await pay.click();
  paid = true;
  await checkout.getByRole("button", { name: "确认支付" }).click();
  await expect(checkout).toBeHidden();
  await expect(page.getByRole("link", { name: "阅读知文" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
});
