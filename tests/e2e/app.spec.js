import { MAIN_TABS, MORE_TABS, expect, openApp, openTab, test } from "./helpers.js";

test("the app starts under the real security headers", async ({ page }) => {
  const response = await page.request.get("/");

  expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");
  await openApp(page);
  await expect(page).toHaveTitle(/Load MS/);

  // Chromium only: Safari has no way to ask.
  const canKeepScreenOn = await page.evaluate(
    () => document.featurePolicy?.allowsFeature("screen-wake-lock") ?? true,
  );
  expect(canKeepScreenOn, "the screen may be kept on during a workout").toBe(true);
});

test.describe("security policy", () => {
  test.use({ ignoreErrors: [/script-src/] });

  test("an injected script does not run", async ({ page }) => {
    await openApp(page);
    const didRun = await page.evaluate(() => {
      const script = document.createElement("script");

      script.textContent = "window.injectedScriptRan = true";
      document.head.append(script);
      return Boolean(window.injectedScriptRan);
    });

    expect(didRun).toBe(false);
  });
});

test("every tab opens and a guest contacts nobody else", async ({ page }) => {
  // The other-origin check itself is in helpers.js and runs in every test.
  await openApp(page);
  const main = page.getByRole("main");
  let previousText = "";

  for (const name of [...MAIN_TABS, ...MORE_TABS]) {
    await test.step(name, async () => {
      await openTab(page, name);
      await expect(main.getByRole("heading").first()).toBeVisible();
      await expect(main.getByRole("alert")).toHaveCount(0);

      const text = await main.innerText();
      expect(text, `${name} shows its own page`).not.toBe(previousText);
      previousText = text;
    });
  }

  await page.waitForLoadState("networkidle");
});
