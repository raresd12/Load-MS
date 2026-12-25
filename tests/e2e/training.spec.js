import {
  TEXT,
  expect,
  logFullWorkout,
  logSet,
  openApp,
  openFirstTrainingDay,
  openTab,
  readStoredSessions,
  replaceStoredSessions,
  test,
} from "./helpers.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const heading = (page) => page.getByRole("main").getByRole("heading").first();

test("saving a set goes on to the next one with the same weight", async ({ page }) => {
  await openApp(page);
  const card = (await openFirstTrainingDay(page)).first();
  const weight = card.getByRole("textbox", { name: TEXT.weight });
  const chooser = card.getByRole("button", { name: TEXT.chooseSet });

  await weight.fill("42,5");
  await logSet(card, 1);
  await expect(chooser).toContainText("Set 2");
  await expect(weight).toHaveValue("42.5");

  // Going back to a saved set shows what was saved, then the workout goes on.
  await weight.fill("45");
  await logSet(card, 2);
  await chooser.click();
  await card.getByRole("button", { name: /^Set 1/ }).click();
  await expect(weight).toHaveValue("42.5");
  await logSet(card, 1);
  await expect(chooser).toContainText("Set 3");
  await expect(weight).toHaveValue("45");
});

test("after a saved workout the next one starts at set 1", async ({ page }) => {
  await openApp(page);
  await logFullWorkout(page);
  const card = (await openFirstTrainingDay(page)).first();

  await expect(card.getByRole("button", { name: TEXT.chooseSet })).toContainText("Set 1");
});

test("a refused save shows what is missing and leads there", async ({ page }) => {
  await openApp(page);
  await logSet((await openFirstTrainingDay(page)).first(), 1);
  await page.getByRole("button", { name: TEXT.saveWorkout }).click();

  const summary = page.getByRole("alert").filter({ hasText: TEXT.workoutIncomplete });
  await expect(summary).toBeInViewport();
  await expect(summary).toBeFocused();

  await summary.getByRole("button", { name: TEXT.showProblem }).first().click();
  await expect(page.getByRole("textbox", { name: TEXT.sessionScore })).toBeFocused();
});

test("the rest goes on across pages and a reload", async ({ page }) => {
  await openApp(page);
  await logSet((await openFirstTrainingDay(page)).first(), 1);
  const resting = page.getByText(TEXT.resting);

  await expect(resting).toBeVisible();
  await openTab(page, TEXT.progress);
  await expect(resting).toBeVisible();
  await page.reload();
  await expect(resting).toBeVisible();
  await page.getByRole("button", { name: TEXT.skipRest, exact: true }).click();
  await expect(resting).toBeHidden();
});

test("the Back button returns to the page before, where it was left", async ({ page }) => {
  await openApp(page);
  const firstPage = await heading(page).innerText();

  await openTab(page, TEXT.workouts);
  const workoutsPage = await heading(page).innerText();
  await page.evaluate(() => window.scrollTo(0, 600));
  await openTab(page, TEXT.settings);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.goBack();
  await page.goBack();
  await expect(heading(page)).toHaveText(workoutsPage);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
  await page.goBack();
  await expect(heading(page)).toHaveText(firstPage);
});

test("an unfinished workout is offered on the first page", async ({ page }) => {
  await openApp(page);
  await logSet((await openFirstTrainingDay(page)).first(), 1);
  await openTab(page, TEXT.dashboard);
  const card = page.getByTestId("unfinished-workouts");

  await expect(card.getByText(TEXT.unfinishedWorkout)).toBeVisible();
  await card.getByRole("button", { name: TEXT.continueWorkout }).click();
  await expect(page.getByRole("article").first().getByRole("button", { name: TEXT.chooseSet })).toContainText("Set 2");

  await openTab(page, TEXT.dashboard);
  await card.getByRole("button", { name: TEXT.discardWorkout }).click();
  await card.getByRole("button", { name: TEXT.confirmDiscard }).click();
  await expect(card).toBeHidden();
  await openTab(page, TEXT.log);
  await expect(page.getByRole("article").first().getByRole("button", { name: TEXT.chooseSet })).toContainText("Set 1");
});

test("after a long break the weight is lower and the app says why", async ({ page }) => {
  await openApp(page);
  await logFullWorkout(page);
  const [session] = await readStoredSessions(page);
  const earlier = (text) => new Date(new Date(text).getTime() - 60 * DAY_MS).toISOString();

  await replaceStoredSessions(
    page,
    JSON.parse(
      JSON.stringify([session])
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, earlier)
        .replace(/"(\d{4}-\d\d-\d\d)"/g, (_text, day) => `"${earlier(day).slice(0, 10)}"`),
    ),
  );
  await openFirstTrainingDay(page);
  await expect(page.getByText(TEXT.afterBreak).first()).toBeVisible();
  await openTab(page, TEXT.workouts);
  await expect(page.getByText(TEXT.afterBreak).first()).toBeVisible();
});

test("after three workouts a guest is asked to save a copy", async ({ page }) => {
  await openApp(page);
  await logFullWorkout(page);
  await openTab(page, TEXT.dashboard);
  await expect(page.getByText(TEXT.keepWorkoutsSafe)).toBeHidden();

  const [session] = await readStoredSessions(page);
  await replaceStoredSessions(page, ["a", "b", "c"].map((id) => ({ ...session, id: `${session.id}-${id}` })));
  const reminder = page.getByTestId("backup-reminder");
  await expect(reminder.getByText(TEXT.keepWorkoutsSafe)).toBeVisible();

  const downloading = page.waitForEvent("download");
  await reminder.getByRole("button", { name: TEXT.saveCopy }).click();
  expect((await downloading).suggestedFilename()).toMatch(/\.json$/);
  await expect(page.getByText(TEXT.copySaved)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  await expect(reminder).toBeHidden();
});
