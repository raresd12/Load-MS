// Simple view and starter plans (decisions LS-1 to LS-7).
// - which devices start in the simple view and see the first-run questions;
// - effort words store an RPE the engine already understands;
// - a starter plan is installed only on choice, add-only and in one batch;
// - a beginner logging in words gets the engine's own load increase.
import assert from "node:assert/strict";

class MemoryLocalStorage {
  constructor() {
    this.store = new Map();
    this.writes = [];
    this.failKey = null;
  }

  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }

  setItem(key, value) {
    if (this.failKey === key) {
      throw new DOMException(`Simulated write failure for ${key}`, "QuotaExceededError");
    }

    this.writes.push(key);
    this.store.set(key, String(value));
  }

  removeItem(key) {
    this.store.delete(key);
  }
}

const storage = new MemoryLocalStorage();
globalThis.localStorage = storage;
globalThis.window = { localStorage: storage, dispatchEvent() {}, addEventListener() {}, removeEventListener() {} };

const { starterPrograms } = await import("../src/config/starterPrograms.js");
const { STORAGE_KEYS } = await import("../src/lib/storage.js");
const programStorage = await import("../src/lib/programStorage.js");
const { getPlanForDay } = await import("../src/lib/progression.js");
const { createDraft, validateDraft } = await import("../src/lib/sessionNormalize.js");
const { getExerciseVideoUrl } = await import("../src/lib/prescriptionView.js");
const { getSetEntryProfile } = await import("../src/lib/setEntryView.js");
const { getDefaultSeedIndex } = await import("../src/lib/syncSeeds.js");
const { buildWorkoutSaveBundle } = await import("../src/lib/workoutSave.js");
const simple = await import("../src/lib/simpleMode.js");
const { DEFAULT_PROGRAM_ID } = programStorage;

const readJson = (key) => JSON.parse(storage.getItem(key) ?? "null");

// ------------------------------------------------------------------
// LS-1 / LS-3: which view, and who sees the questions
// ------------------------------------------------------------------
{
  const fresh = simple.isFreshDevice({ programs: [{ id: DEFAULT_PROGRAM_ID, isDefault: true }], activeProgramId: DEFAULT_PROGRAM_ID });
  assert.equal(fresh, true, "a new install is fresh");
  assert.equal(simple.resolveViewMode({}, true), "simple");
  assert.equal(simple.shouldShowOnboarding({}, true), true);
  assert.equal(simple.shouldShowOnboarding({ onboarding: { completedAt: "2026-12-25" } }, true), false);

  const used = {
    session: { sessions: [{ id: "s" }] },
    readiness: { readinessByDate: { "2026-12-25": {} } },
    draft: { workoutDrafts: { key: {} } },
    program: { programs: [{ id: "mine", isDefault: false }] },
    "active program": { activeProgramId: "other" },
    account: { hasAccount: true },
  };
  for (const [name, state] of Object.entries(used)) {
    assert.equal(simple.isFreshDevice(state), false, `a device with a ${name} is not fresh`);
  }
  assert.equal(simple.resolveViewMode({}, false), "detailed", "an existing user keeps the view they had");
  assert.equal(simple.shouldShowOnboarding({}, false), false, "an existing user sees no questions");
  assert.equal(simple.resolveViewMode({ viewMode: "simple" }, false), "simple", "the stored choice wins");
  assert.equal(simple.resolveViewMode({ viewMode: "detailed" }, true), "detailed");
  assert.equal(simple.resolveViewMode({ viewMode: "junk" }, true), "simple");
}

// ------------------------------------------------------------------
// LS-2: effort in words
// ------------------------------------------------------------------
{
  assert.deepEqual(simple.SET_EFFORTS.map(({ label, rpe }) => [label, rpe]), [["Very easy", 6], ["Easy", 7], ["Good", 8], ["Hard", 9], ["Max", 10]]);
  assert.ok(simple.SESSION_EFFORTS.find(({ label }) => label === "Hard").rpe < 9, "a Hard workout does not block increases");
  assert.equal(simple.SESSION_EFFORTS.at(-1).rpe, 9);
  for (const { rpe, label } of simple.SET_EFFORTS) {
    assert.equal(simple.describeEffort(rpe), label);
  }
  assert.equal(simple.describeEffort(8.5), "Hard", "a tie reads as the harder word");
  assert.equal(simple.describeEffort(""), "Not set");
}

// ------------------------------------------------------------------
// LS-4: starter plans
// ------------------------------------------------------------------
programStorage.seedDefaultProgramIfNeeded();
{
  const programs = readJson(STORAGE_KEYS.programs);
  for (const starter of starterPrograms) {
    assert.ok(!programs.some(({ id }) => id === starter.id), `${starter.id} is not seeded at launch`);
  }

  const defaultDays = readJson(STORAGE_KEYS.programDays).map(({ id }) => id);
  const starterDays = starterPrograms.flatMap(({ days }) => days.map(({ id }) => id));
  assert.equal(new Set([...defaultDays, ...starterDays]).size, defaultDays.length + starterDays.length, "day ids are unique across programs");

  const library = new Map(programStorage.getExerciseLibrary().map((entry) => [entry.id, entry]));
  for (const starter of starterPrograms) {
    assert.equal(starter.days.length, starter.daysPerWeek, `${starter.id} has a workout per training day`);
    for (const exercise of starter.days.flatMap(({ exercises }) => exercises)) {
      assert.ok(library.has(exercise.id), `${exercise.id} is a built-in Library exercise`);
      assert.ok(getExerciseVideoUrl(library.get(exercise.id)), `${exercise.id} has a video, as the first run promises`);
    }
  }
}

for (const level of simple.EXPERIENCE_LEVELS) {
  for (const days of level.days) {
    const { programId, viewMode } = simple.pickPlan(level.id, days);
    assert.ok(programId === DEFAULT_PROGRAM_ID || starterPrograms.some(({ id }) => id === programId), `${level.id}, ${days} days leads to a real plan`);
    assert.equal(viewMode, level.id === "advanced" ? "detailed" : "simple");
  }
}

const starterId = "default-starter-full-body-3";
{
  const before = new Map(storage.store);
  storage.failKey = STORAGE_KEYS.activeProgramId;
  const warn = console.warn;
  console.warn = () => {};
  const failed = programStorage.installStarterProgramChecked(starterId);
  console.warn = warn;
  storage.failKey = null;
  assert.equal(failed.ok, false, "a failed write is reported");
  assert.deepEqual([...storage.store], [...before], "and leaves nothing behind");

  assert.equal(programStorage.installStarterProgramChecked("nope").ok, false);
  assert.deepEqual(programStorage.installStarterProgramChecked(starterId), { ok: true, programId: starterId });
  assert.equal(programStorage.getActiveProgramId(), starterId);
  assert.equal(programStorage.getPrograms().find(({ id }) => id === starterId).isDefault, true, "a starter plan is protected like the other defaults");

  const index = getDefaultSeedIndex();
  assert.ok([...index.keys()].some((key) => key.includes(starterId)), "the sync knows a starter plan is built in (H6-38)");
}

// ------------------------------------------------------------------
// A whole beginner workout, logged in words
// ------------------------------------------------------------------
{
  const days = programStorage.getProgramDayViewModels(starterId);
  const day = days[0];
  const plan = getPlanForDay(day, {});
  const draft = createDraft(day, plan);
  const good = simple.findEffort(8);
  assert.equal(good.label, "Good");

  for (const exercise of day.exercises) {
    const profile = getSetEntryProfile(exercise);
    draft.exercises[exercise.id].sets = draft.exercises[exercise.id].sets.map(() => ({
      reps: "",
      ...(profile.measurement === "time" ? { seconds: String(exercise.repsMax) } : { reps: String(exercise.repsMax) }),
      weight: profile.loadType === "bodyweight" ? "BW" : "20",
      rpe: String(good.rpe),
    }));
  }

  assert.deepEqual(validateDraft(day, draft).map(simple.toPlainError), ["Tell us how the whole workout felt."]);
  draft.sessionRpe = String(simple.SESSION_EFFORTS.find(({ label }) => label === "Hard").rpe);
  assert.deepEqual(validateDraft(day, draft), []);

  const save = (sessionRpe) => buildWorkoutSaveBundle({
    day,
    draft: { ...draft, sessionRpe: String(sessionRpe) },
    plan,
    draftKey: "k",
    program: { id: starterId, name: "Full Body" },
    programDays: days,
    todayDateKey: "2026-12-25",
    now: new Date("2026-12-25T10:00:00.000Z"),
    id: "s1",
  });
  const { generatedPlan } = save(8);
  const press = generatedPlan.exercises.find(({ exerciseId }) => exerciseId === "machine-chest-press" || exerciseId.endsWith("machine-chest-press"));
  assert.equal(press.decision, "increase_load", "top reps that felt Good earn more weight");
  assert.ok(press.recommendedWeight > 20);
  const lines = simple.buildNextTimeLines(generatedPlan, day);
  assert.ok(lines.length > 0 && lines.length <= 3);
  assert.match(lines[0].weight, /kg/);
  assert.ok(save(9).generatedPlan.exercises.every(({ decision }) => decision !== "increase_load"), "a Too much workout adds no weight");

  // Nothing the simple view prints carries training jargon.
  const jargon = /\bRPE\b|\bRIR\b|e1RM|deload|hypertrophy|\bvolume\b/i;
  for (const entry of generatedPlan.exercises) {
    const exercise = day.exercises.find(({ id }) => id === entry.exerciseId);
    for (const text of [simple.formatSimplePlan(entry, exercise), simple.formatSimpleWeight(entry.recommendedWeight, exercise), simple.describeRecommendation(entry, exercise)]) {
      assert.doesNotMatch(text, jargon);
    }
  }
  const broken = structuredClone(draft);
  broken.exercises[day.exercises[0].id].sets = [
    { reps: "10", weight: "20", rpe: "" },
    { reps: "10", weight: "", rpe: "8" },
    { reps: "", weight: "20", rpe: "" },
    { reps: "", weight: "", rpe: "8" },
    { reps: "10", weight: "20", rpe: "11" },
  ];
  const errors = validateDraft(day, { ...broken, sessionRpe: "" });
  assert.ok(errors.length >= 6);
  for (const error of errors) {
    assert.doesNotMatch(simple.toPlainError(error), jargon, error);
  }
}

// Installing again keeps what was earned.
{
  const progressions = [{ id: "p", programId: starterId, programExerciseId: "x", recommendedWeight: 42 }];
  storage.setItem(STORAGE_KEYS.programProgressions, JSON.stringify(progressions));
  const programs = storage.getItem(STORAGE_KEYS.programs);
  programStorage.setActiveProgramChecked(DEFAULT_PROGRAM_ID);
  assert.equal(programStorage.installStarterProgramChecked(starterId).ok, true);
  assert.equal(programStorage.getActiveProgramId(), starterId);
  assert.equal(storage.getItem(STORAGE_KEYS.programs), programs, "no record is written twice");
  assert.ok(readJson(STORAGE_KEYS.programProgressions).some(({ recommendedWeight }) => recommendedWeight === 42));
}

// ------------------------------------------------------------------
// Week count and progress
// ------------------------------------------------------------------
{
  const now = new Date(2026, 11, 25, 12);
  const at = (day) => ({ date: new Date(2026, 11, day, 10).toISOString() });
  assert.equal(simple.countWorkoutsThisWeek([at(25), at(21), at(20), { date: "junk" }], now), 2, "the week starts on Monday");
  assert.equal(simple.getWeeklyGoal({ id: starterId }, []), 3);

  const set = (date, weight) => ({ completed: true, exerciseName: "Row", weight, reps: 10, date });
  assert.deepEqual(simple.buildWeightGains([set("2026-12-20", 25), set("2026-12-01", 20)]), [{ key: "Row|kg", name: "Row", best: 25, gain: 5 }]);
}

console.log("Simple view verification passed (view choice, effort words, starter plans, plain texts).");
