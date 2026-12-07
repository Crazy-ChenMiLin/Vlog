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

  test("邮箱与密码浮动标签：空态居中、聚焦上浮、有值不重叠、清空回落", async ({ page }) => {
    await page.goto("/login");
    const emailInput = page.locator("#loginEmail");
    const emailLabel = page.locator("label[for='loginEmail']");
    const submitBtn = page.getByRole("button", { name: "登录", exact: true });

    await expect(emailInput).toBeVisible();
    await expect(submitBtn).toBeDisabled();

    const inputBox = await emailInput.boundingBox();
    const restBox = await emailLabel.boundingBox();
    expect(inputBox).not.toBeNull();
    expect(restBox).not.toBeNull();
    expect(restBox!.y - inputBox!.y).toBeGreaterThanOrEqual(13);

    // 聚焦上浮
    await emailInput.click();
    await page.waitForTimeout(260);
    const focusBox = await emailLabel.boundingBox();
    expect(focusBox!.y).toBeLessThanOrEqual(restBox!.y - 6);

    // 填值失焦保持上浮
    await emailInput.fill("e2e@example.com");
    await page.locator("#loginPassword").fill("Pass1234");
    await page.getByRole("heading", { name: "欢迎" }).click();
    await page.waitForTimeout(260);
    const filledBox = await emailLabel.boundingBox();
    expect(filledBox!.y).toBeLessThanOrEqual(restBox!.y - 6);
    await expect(submitBtn).toBeEnabled();

    // 清空失焦回落居中
    await emailInput.fill("");
    await page.getByRole("heading", { name: "欢迎" }).click();
    await page.waitForTimeout(260);
    const clearedBox = await emailLabel.boundingBox();
    expect(Math.abs(clearedBox!.y - restBox!.y)).toBeLessThanOrEqual(2.5);
    await expect(submitBtn).toBeDisabled();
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
