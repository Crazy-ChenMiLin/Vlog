import { expect, test } from "@playwright/test";

test("匿名访问知文详情时跳转到登录页", async ({ page }) => {
  await page.goto("/post/123");
  await expect(page).toHaveURL(/\/login$/);
});

test("登录后可以在详情页打开知文问答并查看相关推荐", async ({ page }) => {
  const user = { id: "1001", nickname: "测试读者", roles: [] };
  await page.addInitScript((currentUser) => {
    localStorage.setItem("zhiguang_current_user", JSON.stringify(currentUser));
    localStorage.setItem("zhiguang_auth_tokens", JSON.stringify({
      accessToken: "mock-reader",
      refreshToken: "mock-refresh",
      expiresAt: Date.now() + 3_600_000,
    }));
  }, user);
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/v1/auth/me") return route.fulfill({ json: user });
    if (pathname === "/api/v1/comments") return route.fulfill({ json: [] });
    if (pathname === "/api/v1/knowposts/detail/123") {
      return route.fulfill({ json: {
        id: "123", title: "测试知文", status: "published", visible: "public", tags: ["Java"], canRead: true,
      } });
    }
    if (pathname === "/api/v1/knowposts/123/related") {
      return route.fulfill({ json: {
        items: [{ id: "124", title: "相关知文", tags: ["Java"] }], nextCursor: null,
      } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/post/123");
  await expect(page.getByRole("heading", { name: "测试知文" })).toBeVisible();
  await expect(page.getByRole("link", { name: /相关知文/ })).toBeVisible();
  await page.getByRole("button", { name: "打开知文问答" }).click();
  await expect(page.getByRole("complementary", { name: "知文问答" })).toBeVisible();
});
