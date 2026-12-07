import { chromium } from "playwright";

const BASE = (process.env.CHECK_BASE_URL || "https://web.chenmilin.xyz").replace(/\/+$/, "");

const assert = (cond, msg) => {
  if (!cond) throw new Error(`UI Check Failed: ${msg}`);
};

const checkFloatingField = async (page, inputSelector, labelText, sampleValue) => {
  const input = page.locator(inputSelector);
  const label = page.locator("label", { hasText: labelText }).first();

  await input.waitFor({ state: "visible", timeout: 15_000 });
  const inputBox = await input.boundingBox();
  const restBox = await label.boundingBox();
  assert(inputBox && restBox, `${labelText}: unable to measure boundingBox`);

  const restOffset = restBox.y - inputBox.y;
  assert(
    restOffset >= 13 && restOffset <= 24,
    `${labelText}: expected centered resting label (13..24px from input top), got ${restOffset.toFixed(1)}px`
  );

  // Focus empty -> floats up
  await input.click();
  await page.waitForTimeout(300);
  const focusBox = await label.boundingBox();
  assert(
    focusBox && focusBox.y <= restBox.y - 6 && focusBox.height < restBox.height,
    `${labelText}: label did not float on focus (rest y=${restBox.y.toFixed(1)}, focus y=${focusBox?.y?.toFixed(1)})`
  );

  // Blur empty -> returns to center
  await page.locator("h1").first().click();
  await page.waitForTimeout(300);
  const backBox = await label.boundingBox();
  assert(
    backBox && Math.abs(backBox.y - restBox.y) <= 2.5,
    `${labelText}: label did not return to center on empty blur (rest y=${restBox.y.toFixed(1)}, back y=${backBox?.y?.toFixed(1)})`
  );

  // Fill + blur -> stays floated without overlap
  await input.fill(sampleValue);
  await page.locator("h1").first().click();
  await page.waitForTimeout(300);
  const filledBox = await label.boundingBox();
  assert(
    filledBox && filledBox.y <= restBox.y - 6,
    `${labelText}: label did not stay floated with value (rest y=${restBox.y.toFixed(1)}, filled y=${filledBox?.y?.toFixed(1)})`
  );

  // Clear + blur -> returns to center
  await input.fill("");
  await page.locator("h1").first().click();
  await page.waitForTimeout(300);
  const clearedBox = await label.boundingBox();
  assert(
    clearedBox && Math.abs(clearedBox.y - restBox.y) <= 2.5,
    `${labelText}: label stuck at top after clearing (rest y=${restBox.y.toFixed(1)}, cleared y=${clearedBox?.y?.toFixed(1)})`
  );
};

const run = async () => {
  const browser = await chromium.launch();
  try {
    // 1) Desktop floating-label + pageerror regression on /login and /register
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desktopCtx.newPage();
    const pageErrors = [];
    page.on("pageerror", err => pageErrors.push(err.message));

    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 30_000 });
    await page.waitForTimeout(400);
    await checkFloatingField(page, "#loginEmail", "邮箱", "ci-check@example.com");
    await checkFloatingField(page, "#loginPassword", "密码", "CiPass1234");

    // Verify submit button toggles properly
    const submitBtn = page.getByRole("button", { name: "登录" });
    assert(await submitBtn.isDisabled(), "Login submit button should be disabled when empty");
    await page.locator("#loginEmail").fill("ci-check@example.com");
    await page.locator("#loginPassword").fill("CiPass1234");
    assert(await submitBtn.isEnabled(), "Login submit button should be enabled when filled");

    await page.goto(`${BASE}/register`, { waitUntil: "networkidle", timeout: 30_000 });
    await page.waitForTimeout(400);
    await checkFloatingField(page, "#registerEmail", "邮箱", "ci-check@example.com");
    await checkFloatingField(page, "#password", "设置密码", "CiPass1234");

    // Verify public home & search routes render cleanly
    for (const route of ["/", "/search"]) {
      await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30_000 });
      const title = await page.title();
      assert(title.includes("知光"), `${route}: unexpected document.title=${title}`);
    }

    assert(pageErrors.length === 0, `Desktop pageerror detected: ${pageErrors.join(" | ")}`);
    await desktopCtx.close();

    // 2) Mobile viewport horizontal overflow & error check
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const mPage = await mobileCtx.newPage();
    const mobileErrors = [];
    mPage.on("pageerror", err => mobileErrors.push(err.message));

    for (const route of ["/", "/login", "/register", "/search"]) {
      await mPage.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30_000 });
      await mPage.waitForTimeout(500);
      const overflow = await mPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      assert(overflow <= 2, `Mobile horizontal overflow on ${route}: +${overflow}px`);
    }

    assert(mobileErrors.length === 0, `Mobile pageerror detected: ${mobileErrors.join(" | ")}`);
    await mobileCtx.close();

    console.log(`Post-deploy UI check passed on ${BASE} (desktop + mobile).`);
  } finally {
    await browser.close();
  }
};

run().catch(err => {
  console.error(err);
  process.exit(1);
});
