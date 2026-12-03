import { expect, test } from "@playwright/test";

test("首页能加载 feed 内容", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/知光/);
  await expect(page.locator('a[href^="/post/"]').first()).toBeVisible({ timeout: 15_000 });
});
