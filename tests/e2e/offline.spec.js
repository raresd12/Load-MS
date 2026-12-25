import { cpSync, readdirSync, renameSync } from "node:fs";
import path from "node:path";
import { startDistServer } from "../../scripts/serve-dist.mjs";
import { E2E_DIST, MAIN_TABS, MORE_TABS, expect, openApp, openTab, test } from "./helpers.js";

test.use({
  // The browser reports the failed look for a new app version.
  ignoreErrors: [/ERR_CONNECTION_REFUSED|Failed to update a ServiceWorker|Could not connect|Failed to load resource/i],
});

// The server is really switched off, which works the same in every browser.
test("after one visit the app opens with no network", async ({ context, page }) => {
  const server = await startDistServer({ dir: E2E_DIST });

  try {
    await openApp(page, server.url);
    await page.evaluate(async () => {
      const { active } = await navigator.serviceWorker.ready;

      if (active.state !== "activated") {
        await new Promise((resolve) => {
          active.addEventListener("statechange", () => active.state === "activated" && resolve());
        });
      }
    });
    await page.close();
  } finally {
    await server.close();
  }

  await expect(fetch(server.url)).rejects.toThrow();

  const offlinePage = await context.newPage();
  await openApp(offlinePage, server.url);

  for (const name of [...MAIN_TABS, ...MORE_TABS]) {
    await openTab(offlinePage, name);
    await expect(offlinePage.getByRole("main").getByRole("heading").first()).toBeVisible();
    await expect(offlinePage.getByRole("main").getByRole("alert")).toHaveCount(0);
  }
});

// Hosting sends the one-year cache header with a missing /assets/ file too.
// When an earlier release is published again its files exist, but a browser
// that asked for one in between still holds the "not found" answer.
test("a file that was missing for a while does not keep the app from working offline", async ({ page }, testInfo) => {
  const dir = testInfo.outputPath("dist");

  cpSync(E2E_DIST, dir, { recursive: true });
  const name = readdirSync(path.join(dir, "assets")).find((file) => /^SettingsPage-.*\.js$/.test(file));
  const chunk = path.join(dir, "assets", name);
  const server = await startDistServer({ dir });
  const askForChunk = () => page.evaluate(async (url) => (await fetch(url)).status, `/assets/${name}`);
  const hasWorker = () => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active));

  try {
    renameSync(chunk, `${chunk}.away`);
    await openApp(page, server.url);
    expect(await askForChunk()).toBe(404);
    expect(await hasWorker()).toBe(false);

    renameSync(`${chunk}.away`, chunk);
    await openApp(page, server.url);
    await expect.poll(hasWorker, { timeout: 15_000 }).toBe(true);
  } finally {
    await server.close();
  }
});
