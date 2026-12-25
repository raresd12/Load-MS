import assert from "node:assert/strict";

// Coming back to an exercise after a break: the resolved weight is limited by
// the last logged working weight, only while resolving. Clock passed in.

class MemoryLocalStorage {
  constructor() {
    this.store = new Map();
  }
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
}
const storage = new MemoryLocalStorage();
globalThis.window = { localStorage: storage };

const { resolveComeback, resolvePrescription } = await import("../src/lib/prescription.js");
const { getWorkoutExerciseRecommendation, resolveDayPrescriptions } = await import("../src/lib/prescriptionView.js");
const { formatWeight, generateNextPlan, getLastExercisePerformance } = await import("../src/lib/progression.js");
const { STORAGE_KEYS, writeStorage } = await import("../src/lib/storage.js");

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-06-30T12:00:00.000Z");
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY).toISOString();

const bench = {
  id: "bench",
  programExerciseId: "bench",
  programId: "p1",
  dayId: "d1",
  exerciseId: "lib-bench",
  name: "Bench Press",
  equipment: "barbell",
  loadType: "external",
  sets: 3,
  repsMin: 6,
  repsMax: 8,
  repsLabel: "6-8",
  targetRPE: 8,
  recommendedWeight: 100,
};
const at = (days, workingWeight = 100, extra = {}) => ({ performedAt: daysAgo(days), workingWeight, isBodyweight: false, ...extra });
const resolve = (options) => resolvePrescription({ programExercise: bench, planStatus: "base", now: NOW, ...options });
const comeback = (exercise, weight, days, lastWeight = weight, extra) =>
  resolveComeback({ weight, exercise: { ...bench, ...exercise }, lastPerformance: at(days, lastWeight, extra), now: NOW });

// ---------------------------------------------------------------------------
// The four ranges and their edges
// ---------------------------------------------------------------------------
for (const [days, lastWeight, weight, factor, weeksAway] of [
  [0, 90, 100, null],
  [21, 90, 100, null],
  [22, 90, 90, 1, 3],
  [42, 90, 90, 1, 6],
  [43, 100, 90, 0.9, 6],
  [49, 100, 90, 0.9, 7],
  [84, 100, 90, 0.9, 12],
  [85, 100, 80, 0.8, 12],
  [400, 100, 80, 0.8, 57],
]) {
  const resolved = resolve({ lastPerformance: at(days, lastWeight) });
  assert.equal(resolved.weight, weight, `${days} days`);

  if (factor === null) {
    assert.equal(resolved.comeback, null, `${days} days: nothing changes`);
    continue;
  }
  assert.equal(resolved.comeback.factor, factor, `${days} days`);
  assert.equal(resolved.comeback.weeksAway, weeksAway);
  assert.equal(resolved.comeback.baseWeight, lastWeight, "counted from the last logged weight");
  assert.equal(resolved.comeback.normalWeight, 100);
  assert.deepEqual(
    [resolved.sets, resolved.repsMin, resolved.repsMax, resolved.repsLabel, resolved.targetRPE],
    [3, 6, 8, "6-8", 8],
    "sets, reps and RPE keep the normal target",
  );
}

// One day less than the last whole day does not count as a day.
assert.equal(resolve({ lastPerformance: { ...at(0), performedAt: new Date(NOW.getTime() - 22 * DAY + 1).toISOString() } }).comeback, null);
// A date in the future or no date: no break can be told.
assert.equal(resolve({ lastPerformance: at(-60) }).comeback, null);
assert.equal(resolve({ lastPerformance: at(60, 100, { performedAt: null }) }).comeback, null);
assert.equal(resolve({ lastPerformance: null }).comeback, null);
assert.equal(resolve({ lastPerformance: at(60, null) }).weight, 100, "no logged load: the normal target");
assert.equal(resolvePrescription({ programExercise: bench }).comeback, null, "older callers get the same as before");
assert.equal(resolvePrescription({ programExercise: bench }).weight, 100);

// ---------------------------------------------------------------------------
// One friendly sentence that matches what happened
// ---------------------------------------------------------------------------
const seven = resolve({ lastPerformance: at(49) });
assert.equal(seven.comeback.message, "It has been 7 weeks, so start a little lighter today.");
assert.ok(seven.sourceDetail.endsWith(seven.comeback.message), "the source line says it too");
assert.equal(comeback({}, 100, 30, 90).message, "It has been 4 weeks, so start with your usual weight today.");
assert.equal(comeback({}, 100, 30, 100).message, "It has been 4 weeks, so start with your usual weight today.");
assert.equal(comeback({}, 90, 30, 100).message, "It has been 4 weeks. Today's weight is already a little lighter.");
assert.equal(comeback({}, 100, 500).message, "It has been more than a year, so start a little lighter today.");

// ---------------------------------------------------------------------------
// The exercise's own step, the smallest load, never above what the coach said
// ---------------------------------------------------------------------------
assert.equal(comeback({}, 62.5, 60).weight, 55, "62.5 x 0.9 = 56.25 rounds down to a 2.5 step");
assert.equal(comeback({}, 200, 60).weight, 180, "an exact step is not lost to a rounding error");
assert.equal(comeback({}, 22.5, 200).weight, 20, "a barbell lift stops at the empty bar");
assert.equal(comeback({}, 20, 200).weight, 20);
assert.equal(comeback({}, 20, 200).message, "It has been 28 weeks. This is already the lightest weight, so take it easy today.");
assert.equal(comeback({ roundToKg: 1.25, incrementKg: 1.25 }, 61.25, 60).weight, 55, "its own 1.25 step");
assert.equal(comeback({ name: "Lateral Raise", equipment: "dumbbell" }, 1, 200).weight, 1, "never below the lightest load");
assert.ok(comeback({ name: "Lateral Raise", equipment: "dumbbell" }, 8, 200).weight > 0);
assert.equal(comeback({}, 70, 60, 100).weight, 70, "a target that is already lower stays");
assert.equal(comeback({}, 100, 60, 80).weight, 70, "80 x 0.9 = 72 rounds down");

for (let weight = 1; weight <= 200; weight += 0.25) {
  for (const days of [22, 43, 85]) {
    for (const exercise of [{}, { equipment: "dumbbell", name: "Dumbbell Curl" }, { equipment: "cable", name: "Cable Row" }]) {
      const result = comeback(exercise, weight, days);
      assert.ok(result.weight > 0 && result.weight <= weight, `${weight} after ${days} days`);
    }
  }
}

// Bodyweight work keeps its target; a weighted one last done without load goes back to that.
assert.equal(comeback({ loadType: "bodyweight" }, 0, 60), null);
assert.equal(resolve({ programExercise: { ...bench, loadType: "bodyweight", recommendedWeight: "BW" }, lastPerformance: at(60, 0) }).weight, "BW");
const chin = { name: "Chin-Up", loadType: "optionalExternal", equipment: "bodyweight" };
assert.equal(comeback(chin, 5, 60, 0, { isBodyweight: true }).weight, "BW");
assert.equal(comeback(chin, 5, 60, 0, { isBodyweight: true }).message, "It has been 8 weeks, so start without extra weight today.");

// ---------------------------------------------------------------------------
// What the athlete chose and a deload win
// ---------------------------------------------------------------------------
const away = { lastPerformance: at(60) };
const override = (fields) => ({ programId: "p1", programExerciseId: "bench", createdAt: daysAgo(1), ...fields });
const hold = resolve({ ...away, override: override({ mode: "hold", untilDate: "2999-01-01" }) });
assert.equal(hold.override?.mode, "hold");
assert.deepEqual([hold.weight, hold.comeback], [100, null], "a hold keeps the weight");
const typed = resolve({ ...away, override: override({ mode: "manual", remainingSessions: 2, prescription: { targetWeight: 95 } }) });
assert.deepEqual([typed.weight, typed.comeback], [95, null], "a typed weight is used as typed");
const typedSets = resolve({ ...away, override: override({ mode: "manual", remainingSessions: 2, prescription: { targetSets: 5 } }) });
assert.deepEqual([typedSets.sets, typedSets.weight], [5, 90], "typed sets only: the coach's weight still starts lighter");
const deload = resolve({ ...away, deload: { active: true, level: "deload", remainingSessions: 2 } });
assert.ok(deload.deload && deload.comeback === null, "a deload is already lighter: never both");
assert.equal(deload.weight, resolve({ deload: { active: true, level: "deload", remainingSessions: 2 } }).weight);
const manualPlan = resolve({ ...away, planStatus: "manual", planExercise: { exerciseId: "bench", recommendedWeight: 97.5, manuallyAdjusted: true } });
assert.deepEqual([manualPlan.weight, manualPlan.comeback], [97.5, null], "a hand-changed plan weight is the athlete's too");

// ---------------------------------------------------------------------------
// From saved sessions, through the view the cards use
// ---------------------------------------------------------------------------
const makeSession = (id, days, weight, extra = {}) => ({
  id,
  date: daysAgo(days),
  programId: "p1",
  dayId: "d1",
  plannedExercises: { bench: { recommendedWeight: weight, sets: 3, repsMin: 6, repsMax: 8, repsLabel: "6-8", targetRPE: 8 } },
  exercises: { bench: { programExerciseId: "bench", exerciseId: "lib-bench", sets: [1, 2, 3].map(() => ({ reps: 8, weight, rpe: 8 })) } },
  ...extra,
});
const last = (sessions, exercise = bench) => getLastExercisePerformance({ exercise, sessions });

assert.deepEqual(last([makeSession("a", 90, 80), makeSession("b", 50, 100)]), {
  performedAt: Date.parse(daysAgo(50)),
  workingWeight: 100,
  isBodyweight: false,
});
assert.equal(last([makeSession("a", 50, 100, { programId: "other" })]), null, "another program is not this exercise");
const skipped = makeSession("skipped", 5, 100);
skipped.exercises.bench.sets = [{ reps: null, weight: null, rpe: null }];
assert.equal(last([skipped, makeSession("b", 50, 100)]).performedAt, Date.parse(daysAgo(50)), "a skipped exercise was not performed");
const light = makeSession("light", 30, 60);
light.plannedExercises.bench.deloadSession = true;
assert.deepEqual(
  [last([light, makeSession("b", 50, 100)]).performedAt, last([light, makeSession("b", 50, 100)]).workingWeight],
  [Date.parse(daysAgo(30)), 100],
  "a deload session is training, its load is not the working weight",
);
assert.equal(last(null), null);

const sessions = [makeSession("b", 50, 100)];
writeStorage(STORAGE_KEYS.sessions, sessions);
const stored = [...storage.store.entries()];
const day = { id: "d1", exercises: [bench] };
const viaStorage = resolveDayPrescriptions("p1", day, null, { now: NOW }).bench;
assert.equal(viaStorage.recommendedWeight, 90);
assert.equal(viaStorage.comeback.weeksAway, 7);
assert.deepEqual(resolveDayPrescriptions("p1", day, null, { now: NOW }).bench, viaStorage, "asking again never compounds");
assert.deepEqual(resolveDayPrescriptions("p1", day, null, { now: NOW, sessions }).bench, viaStorage, "same with sessions passed in");
assert.deepEqual([...storage.store.entries()], stored, "nothing is written");
assert.equal(getWorkoutExerciseRecommendation("p1", bench, null, "base", { now: NOW, sessions: [] }).comeback, null);

// A new session is seen at once and ends the break.
writeStorage(STORAGE_KEYS.sessions, [makeSession("today", 0, 90), ...sessions]);
const afterwards = resolveDayPrescriptions("p1", day, null, { now: NOW }).bench;
assert.deepEqual([afterwards.comeback, afterwards.recommendedWeight], [null, 100]);

// Shown lighter, then skipped: the next plan keeps the normal weight. The
// snapshot carries `comeback` (buildPlannedExercisesSnapshot).
{
  const snapshot = { ...makeSession("now", 0, 90).plannedExercises.bench, comeback: seven.comeback };
  const withoutLog = { ...makeSession("now", 0, 90), plannedExercises: { bench: snapshot } };
  withoutLog.exercises.bench.sets = [{ reps: null, weight: null, rpe: null }];
  const nextOf = (session) => generateNextPlan(day, session, sessions).exercises[0];
  assert.equal(nextOf(withoutLog).recommendedWeight, 100, "a skipped lighter weight is never earned");
  const logged = { ...makeSession("now", 0, 90), plannedExercises: { bench: snapshot } };
  assert.ok(nextOf(logged).recommendedWeight >= 90 && nextOf(logged).recommendedWeight <= 95, "a logged one counts as what was lifted");
}

// Quarter kilos are shown as they are.
assert.equal(formatWeight(61.25, bench), "61.25 kg");
assert.equal(formatWeight(62.5, bench), "62.5 kg");
assert.equal(formatWeight(60, bench), "60 kg");

console.log("Comeback verification passed.");
