import { expect, test } from "@playwright/test";

test("搜索能返回结果", async ({ page }) => {
  await page.goto("/search");
  const input = page.getByPlaceholder(/搜索你想学习的知识/);
  await expect(input).toBeVisible();
  await input.fill("调度算法");
  await input.press("Enter");
  await expect(page.locator('a[href^="/post/"]').first()).toBeVisible({ timeout: 20_000 });
});
