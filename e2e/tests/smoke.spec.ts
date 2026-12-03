import { expect, test } from "@playwright/test";

/**
 * 知光 Web 冒烟测试（只读，不写数据）。
 * 覆盖：首页内容、登录页多渠道、搜索、未登录守卫、详情页问答面板。
 */

test("首页能加载 feed 内容", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/知光/);
  await expect(page.getByRole("link", { name: /首页/ }).first()).toBeVisible();
  // 至少渲染出一个知文卡片（首屏内容加载完成）
  await expect(page.locator('a[href^="/post/"]').first()).toBeVisible({ timeout: 15_000 });
});

test("登录页展示全部第三方登录方式", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "欢迎" })).toBeVisible();
  await expect(page.getByLabel("邮箱")).toBeVisible();
  await expect(page.getByRole("button", { name: /GitHub 登录/ })).toBeVisible({ timeout: 15_000 });
  for (const name of ["Google 登录", "Cloudflare 登录", "校园账号登录"]) {
    await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible();
  }
});

test("未登录访问创作页会跳转登录", async ({ page }) => {
  await page.goto("/create");
  await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
});

test("搜索能返回结果", async ({ page }) => {
  await page.goto("/search");
  const input = page.getByPlaceholder(/搜索你想学习的知识/);
  await expect(input).toBeVisible();
  await input.fill("调度算法");
  await input.press("Enter");
  await expect(page.locator('a[href^="/post/"]').first()).toBeVisible({ timeout: 20_000 });
});

test("详情页展示问答面板", async ({ page }) => {
  await page.goto("/");
  const firstCard = page.locator('a[href^="/post/"]').first();
  await expect(firstCard).toBeVisible({ timeout: 15_000 });
  await firstCard.click();
  await expect(page.getByRole("complementary", { name: "知文问答" })).toBeVisible({ timeout: 15_000 });
});
