import {
  TEXT,
  expect,
  logFullWorkout,
  logSet,
  openApp,
  openFirstTrainingDay,
  openTab,
  readStoredSessions,
  test,
} from "./helpers.js";

test("a workout is logged set by set, saved, and still there after a reload", async ({ page }) => {
  await openApp(page);
  const setCount = await logFullWorkout(page);
  const [session, ...others] = await readStoredSessions(page);

  expect(others).toHaveLength(0);
  expect(setCount).toBeGreaterThan(5);
  expect(Object.values(session.exercises).flatMap((exercise) => exercise.sets)).toHaveLength(setCount);

  await page.reload();
  expect(await readStoredSessions(page)).toEqual([session]);
  await openTab(page, TEXT.history);
  await expect(page.getByRole("heading", { name: session.dayName })).toBeVisible();
});

test("a half-finished workout is not saved, and its sets survive a reload", async ({ page }) => {
  await openApp(page);
  const cards = await openFirstTrainingDay(page);
  await logSet(cards.first(), 1);
  const savedSetLine = cards.first().getByText(/^S1 /).first();
  const savedSetText = await savedSetLine.innerText();

  await page.getByRole("button", { name: TEXT.saveWorkout }).click();
  await expect(page.getByText(TEXT.workoutIncomplete)).toBeVisible();
  expect(await readStoredSessions(page)).toEqual([]);

  await page.reload();
  await openFirstTrainingDay(page);
  await expect(savedSetLine).toHaveText(savedSetText);
  await openTab(page, TEXT.history);
  await expect(page.getByText(TEXT.noHistory)).toBeVisible();
});
