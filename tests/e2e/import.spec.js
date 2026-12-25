import { readFile } from "node:fs/promises";
import { TEXT, expect, openApp, openTab, test } from "./helpers.js";

const GEMINI = "https://generativelanguage.googleapis.com";
const SAMPLES = "fixtures/import-samples";

// The one request a person asks for; it is answered here and never sent.
test.use({ ignoreErrors: [new RegExp(`^request to another origin: ${GEMINI}$`)] });

test("a picked PDF is shown next to what was read from it", async ({ browserName, context, page }) => {
  const { response } = JSON.parse(await readFile(`${SAMPLES}/responses/minimal.pdf.json`, "utf8"));

  await context.route(`${GEMINI}/**`, (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      json: { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(response) }] } }] },
    }),
  );

  // The import assistant is shown only when asked for (src/lib/aiFeature.js).
  await openApp(page, "/?ai=on");
  await openTab(page, TEXT.program);
  await page.getByRole("button", { name: TEXT.importAssistant }).click();

  const keyField = page.getByRole("textbox", { name: TEXT.geminiKeyField });
  if (!(await keyField.isVisible())) {
    await page.getByRole("button", { name: TEXT.geminiKeyField }).click();
  }
  await keyField.fill("not-a-real-key");
  await page.getByRole("button", { name: TEXT.geminiKeySave }).click();

  await page.getByRole("tab", { name: TEXT.sourceFile }).click();
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: TEXT.chooseFile }).click();
  await (await choosing).setFiles(`${SAMPLES}/minimal.pdf`);
  await page.getByRole("button", { name: TEXT.extract }).click();
  await expect(page.getByText(response.days[0].exercises[0].name).first()).toBeVisible();
  await page.getByRole("tab", { name: TEXT.source, exact: true }).click();
  await expect(page.getByText(/^minimal\.pdf \(/).last()).toBeVisible();

  // Anything the security policy blocks fails the test in helpers.js. The
  // viewer itself is looked for only where it is a frame of the page and the
  // browser says it has one; without a viewer the app shows a text instead.
  if (browserName === "chromium" && (await page.evaluate(() => navigator.pdfViewerEnabled))) {
    await expect.poll(() => page.frames().some((frame) => frame.url().startsWith("blob:"))).toBe(true);
    await expect(page.getByText(TEXT.cannotShowPdf)).toBeHidden();
  }
});
