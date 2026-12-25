import { test as base, expect } from "@playwright/test";

export { expect };

export const E2E_DIST = ".e2e/dist";

// Every visible name the tests rely on. When the wording of a screen changes,
// this is the only place to update. Names match any part of the text, in any
// letter case.
export const TEXT = {
  mainNavigation: "Main navigation",
  more: "More",
  log: "Log",
  history: "History",
  settings: "Settings",
  trainingDay: "Training day",
  chooseSet: /^Selected set/i,
  setOption: /^Set \d+/i,
  reps: /^(Reps|Seconds|Meters)/i,
  weight: /^(kg|Weight|Load|Added)/i,
  effort: /^RPE/i,
  saveSet: "Save set",
  setSaved: (number) => `Set ${number} saved`,
  sessionScore: /1-10 score/i,
  saveWorkout: /^Save workout/i,
  workoutSaved: "Workout saved",
  workoutIncomplete: /Not saved yet/i,
  showProblem: /Show$/,
  dashboard: "Dashboard",
  workouts: "Workouts",
  progress: "Progress",
  resting: /^Resting/,
  skipRest: "Skip",
  unfinishedWorkout: /^You have an unfinished workout/i,
  continueWorkout: "Continue",
  discardWorkout: "Discard",
  confirmDiscard: "Discard it",
  afterBreak: /^It has been/i,
  keepWorkoutsSafe: "Keep your workouts safe",
  saveCopy: "Save a copy",
  copySaved: /^Copy saved/,
  noHistory: /No sessions logged yet/i,
  exportBackup: "Export data",
  importBackup: "Import data",
  confirmImport: "Import backup",
  resetData: "Reset local data",
  resetField: /Type RESET/i,
  confirmReset: "Confirm reset",
  saveReadiness: /^Save today's readiness/i,
  readinessSaved: /Readiness loaded for today/i,
  duplicateProgram: /^Duplicate Program/i,
  program: "Program",
  readiness: "Readiness",
  importAssistant: /AI Program Import Assistant/i,
  geminiKeyField: "Gemini API key",
  geminiKeySave: "Save key",
  sourceFile: "File",
  chooseFile: /^Choose file/i,
  extract: /^Extract/i,
  source: "Source",
  cannotShowPdf: /cannot show the PDF/i,
};

/** Phone navigation: the buttons of the bottom bar, then the ones under More. */
export const MAIN_TABS = ["Dashboard", "Readiness", "Workouts", "Log"];
export const MORE_TABS = ["Program", "Library", "Progress", "History", "Settings"];

export const SESSIONS_KEY = "rpe-tracker.sessions.v1";
export const UI_STATE_KEY = "rpe-tracker.app-ui-state.v1";

/**
 * Every test fails on a console error, an uncaught exception, a blocked
 * Content-Security-Policy load or a request to another origin. `ignoreErrors`
 * (a list of patterns) is for the few tests that cause one on purpose.
 */
export const test = base.extend({
  ignoreErrors: [[], { option: true }],
  problems: [
    async ({ context, ignoreErrors }, use) => {
      const problems = [];
      const add = (text) => {
        if (!ignoreErrors.some((pattern) => pattern.test(text))) {
          problems.push(text);
        }
      };

      await context.exposeBinding("reportCspViolation", (_source, detail) => add(`CSP blocked ${detail}`));
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          window.reportCspViolation(`${event.effectiveDirective}: ${event.blockedURI}`);
        });
      });
      context.on("console", (message) => {
        if (message.type() === "error") {
          add(`console: ${message.text()} (${message.location().url})`);
        }
      });
      context.on("weberror", (webError) => add(`exception: ${webError.error()}`));
      context.on("request", (request) => {
        const url = new URL(request.url());

        if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== "127.0.0.1") {
          add(`request to another origin: ${url.origin}`);
        }
      });

      await use(problems);
      expect(problems, "console errors, CSP violations and foreign requests").toEqual([]);
    },
    { auto: true },
  ],
});

const navigation = (page) => page.getByRole("navigation", { name: TEXT.mainNavigation });
const exact = (name) => ({ name, exact: true });

/**
 * Opens the app in the detailed view and waits until it is on screen. A new
 * device starts with the questions of the simple view (simple.spec.js).
 */
export async function openApp(page, url = "/") {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify({ viewMode: "detailed", onboarding: { completedAt: "2026-01-01T00:00:00.000Z" } }));
    }
  }, UI_STATE_KEY);
  await page.goto(url);
  await expect(navigation(page)).toBeVisible();
}

/** Opens a page from the bottom bar, or through More for the ones listed there. */
export async function openTab(page, name) {
  const isUnderMore = MORE_TABS.includes(name);
  const barName = isUnderMore ? TEXT.more : name;

  await navigation(page).getByRole("button", exact(barName)).click();
  await expect(navigation(page).getByRole("button", exact(barName))).toHaveAttribute("aria-current", "page");

  if (isUnderMore) {
    await page.getByRole("main").getByRole("button", { name }).first().click();
  }
}

/** The sessions as they are stored on the device. */
export function readStoredSessions(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]"), SESSIONS_KEY);
}

/** Replaces the stored sessions and starts the app again. */
export async function replaceStoredSessions(page, sessions) {
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [SESSIONS_KEY, JSON.stringify(sessions)]);
  await page.reload();
}

/** Everything the app keeps in localStorage: { key: stored text }. */
export function readStorage(page) {
  return page.evaluate(() => ({ ...localStorage }));
}

async function fillWhenEmpty(field, value) {
  if ((await field.count()) && (await field.inputValue()) === "") {
    await field.fill(value);
  }
}

/** Opens the Log on the first training day; returns that day's exercise cards. */
export async function openFirstTrainingDay(page) {
  await openTab(page, TEXT.log);
  await page.getByRole("combobox", { name: TEXT.trainingDay }).selectOption({ index: 0 });
  await expect(page.getByRole("article").first()).toBeVisible();

  return page.getByRole("article");
}

/** Saves set `number` (from 1) of one exercise card and waits for the confirmation. */
export async function logSet(card, number) {
  const chooser = card.getByRole("button", { name: TEXT.chooseSet });

  if ((await chooser.innerText()).trim() !== `Set ${number}`) {
    await chooser.click();
    await card.getByRole("button", { name: `Set ${number}` }).click();
  }

  await fillWhenEmpty(card.getByRole("spinbutton", { name: TEXT.reps }), "8");
  await fillWhenEmpty(card.getByRole("textbox", { name: TEXT.weight }), "20");
  await fillWhenEmpty(card.getByRole("textbox", { name: TEXT.effort }), "8");
  await card.getByRole("button", { name: TEXT.saveSet }).click();
  await expect(card.getByText(TEXT.setSaved(number))).toBeVisible();
}

async function countSets(card) {
  const chooser = card.getByRole("button", { name: TEXT.chooseSet });

  await chooser.click();
  // The chooser itself is not in the count: its name starts differently.
  const count = await card.getByRole("button", { name: TEXT.setOption }).count();
  await chooser.click();

  return count;
}

/** Logs every set of the first training day and saves the workout; returns the number of sets. */
export async function logFullWorkout(page) {
  const cards = await openFirstTrainingDay(page);
  let total = 0;

  for (const card of await cards.all()) {
    const setCount = await countSets(card);

    for (let number = 1; number <= setCount; number += 1) {
      await logSet(card, number);
    }

    total += setCount;
  }

  await page.getByRole("textbox", { name: TEXT.sessionScore }).fill("8");
  await page.getByRole("button", { name: TEXT.saveWorkout }).click();
  await expect(page.getByText(TEXT.workoutSaved, { exact: true })).toBeVisible();

  return total;
}
