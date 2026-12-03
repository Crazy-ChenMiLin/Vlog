import { expect, test } from "@playwright/test";

test("详情页展示问答面板", async ({ page }) => {
  await page.goto("/");
  const firstCard = page.locator('a[href^="/post/"]').first();
  await expect(firstCard).toBeVisible({ timeout: 15_000 });
  await firstCard.click();
  await expect(page.getByRole("complementary", { name: "知文问答" })).toBeVisible({ timeout: 15_000 });
});
