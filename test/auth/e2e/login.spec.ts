import { expect, test } from "@playwright/test";

test.describe("登录 · 登录页", () => {
  test("展示全部第三方登录方式", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "欢迎" })).toBeVisible();
    await expect(page.getByLabel("邮箱")).toBeVisible();
    await expect(page.getByRole("button", { name: /GitHub 登录/ })).toBeVisible({ timeout: 15_000 });
    for (const name of ["Google 登录", "Cloudflare 登录", "校园账号登录"]) {
      await expect(page.getByRole("button", { name: new RegExp(name) })).toBeVisible();
    }
  });

  test("第三方按钮尺寸一致（不闪跳）", async ({ page }) => {
    await page.goto("/login");
    const buttons = page.locator("button:has-text('登录')");
    await expect(buttons.first()).toBeVisible({ timeout: 15_000 });
    const boxes = await buttons.evaluateAll(nodes =>
      nodes.map(node => Math.round(node.getBoundingClientRect().height))
    );
    expect(new Set(boxes).size).toBe(1);
  });
});

test.describe("登录 · 未登录守卫", () => {
  test("访问创作页跳转登录", async ({ page }) => {
    await page.goto("/create");
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });

  test("访问我的页跳转登录", async ({ page }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  });
});
