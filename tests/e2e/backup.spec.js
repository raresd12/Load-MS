import { readFile } from "node:fs/promises";
import { getDeviceStorageKeys, getSecretStorageKeys } from "../../src/lib/storage.js";
import {
  TEXT,
  expect,
  logFullWorkout,
  logSet,
  openApp,
  openFirstTrainingDay,
  openTab,
  readStorage,
  readStoredSessions,
  test,
} from "./helpers.js";

const READINESS_KEY = "rpe-tracker.readiness-by-date.v1";
const DRAFTS_KEY = "rpe-tracker.workout-drafts.v1";
const PROGRAMS_KEY = "rpe-tracker.programs.v1";
// Only which screen is open; the app rewrites it on its own.
const SCREEN_KEY = "rpe-tracker.app-ui-state.v1";

// Keys and values of this device only are left out of a backup on purpose.
const LEFT_OUT = [...getSecretStorageKeys(), ...getDeviceStorageKeys()];

const TIME = /\d{4}-\d\d-\d\dT[\d:.]+Z/g;
const sameText = (text) => text;
const withoutTimes = (text) => text?.replace(TIME, "<time>");

/** The names of the stored keys that differ, so a failure stays readable. */
function changedKeys(left, right, normalize = sameText) {
  return Object.keys({ ...left, ...right }).filter(
    (key) => key !== SCREEN_KEY && normalize(left[key]) !== normalize(right[key]),
  );
}

test("a backup is downloaded, everything is reset, and the backup brings it all back", async ({ page }) => {
  await openApp(page);
  const untouched = await readStorage(page);

  // A check-in, a finished workout, an unfinished one and an own program.
  await openTab(page, TEXT.readiness);
  await page.getByRole("button", { name: TEXT.saveReadiness }).click();
  await expect(page.getByText(TEXT.readinessSaved).first()).toBeVisible();
  await logFullWorkout(page);
  await logSet((await openFirstTrainingDay(page)).first(), 1);
  await openTab(page, TEXT.program);
  await page.getByRole("button", { name: TEXT.duplicateProgram }).first().click();

  await expect
    .poll(async () => changedKeys(untouched, await readStorage(page)))
    .toEqual(expect.arrayContaining([READINESS_KEY, DRAFTS_KEY, PROGRAMS_KEY]));

  await openTab(page, TEXT.settings);
  const before = await readStorage(page);
  const sessions = await readStoredSessions(page);
  expect(sessions).toHaveLength(1);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: TEXT.exportBackup }).click();
  const download = await downloading;
  const file = {
    name: download.suggestedFilename(),
    mimeType: "application/json",
    buffer: await readFile(await download.path()),
  };
  expect(file.name).toMatch(/\.json$/);
  const { data } = JSON.parse(file.buffer.toString("utf8"));
  expect(Object.keys(before).filter((key) => !(key in data) && !LEFT_OUT.includes(key))).toEqual([]);

  await page.getByRole("button", { name: TEXT.resetData }).click();
  await page.getByRole("textbox", { name: TEXT.resetField }).fill("RESET");
  let reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: TEXT.confirmReset }).click();
  await reloaded;
  // Like a first start, which writes the default program with the current time.
  await expect.poll(async () => changedKeys(untouched, await readStorage(page), withoutTimes)).toEqual([]);

  await openTab(page, TEXT.settings);
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: TEXT.importBackup }).click();
  await (await choosing).setFiles(file);
  reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: TEXT.confirmImport }).click();
  await reloaded;

  await openTab(page, TEXT.history);
  await expect(page.getByRole("heading", { name: sessions[0].dayName })).toBeVisible();
  const lost = changedKeys(before, await readStorage(page)).filter((key) => !LEFT_OUT.includes(key));
  expect(lost).toEqual([]);
});
