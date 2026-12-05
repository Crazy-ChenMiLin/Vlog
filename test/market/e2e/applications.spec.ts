import { expect, test } from "@playwright/test";

test.describe("我的申请 · 未登录守卫", () => {
  test("未登录访问申请列表跳转登录页", async ({ page }) => {
    await page.goto("/applications");
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });
});
