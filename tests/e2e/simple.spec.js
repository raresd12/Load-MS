import { TEXT, expect, readStoredSessions, test } from "./helpers.js";

test("a new person answers two questions, trains in plain words and sees the week move", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: /just starting/i }).click();
  await page.getByRole("button", { name: /3 days/i }).click();
  await page.getByRole("button", { name: /let's go/i }).click();
  await page.getByRole("button", { name: "Start workout" }).click();

  for (const card of await page.getByRole("article").all()) {
    // The next exercise opens by itself after the last set of the one before.
    const effort = card.getByRole("group", { name: /How hard was set/i });
    const sets = await card.getByRole("button", { name: /^Set \d/ }).count();

    for (let number = 1; number <= sets; number += 1) {
      const weight = card.getByRole("textbox", { name: /kg/i });

      if ((await weight.count()) && (await weight.inputValue()) === "") {
        await weight.fill("20");
      }

      await expect(effort).toHaveAccessibleName(`How hard was set ${number}?`);
      await effort.getByRole("button", { name: /^Good/ }).click();
      // Two sets in less than DOUBLE_TAP_MS count as one tap.
      await page.clock.fastForward(1000);
    }
  }

  await page.getByRole("button", { name: "Finish workout" }).click();
  const missing = page.getByRole("alert").filter({ hasText: "Almost there" });
  await expect(missing).toBeFocused();
  await missing.getByRole("button", { name: TEXT.showProblem }).click();

  const whole = page.getByRole("group", { name: /How did the whole workout feel/i });
  await whole.getByRole("button", { name: "Good" }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await expect(page.getByRole("heading", { name: "Nice work!" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("1 of 3 workouts")).toBeVisible();

  const [session] = await readStoredSessions(page);
  expect(session.sessionRpe).toBe(7);
});
