// Unfinished workouts (src/lib/workoutDraft.js, src/lib/workoutSave.js): the
// list of drafts nobody saved, and a workout finished late is saved with the
// day it was done, in its place by date.
import assert from "node:assert/strict";

const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
};

const {
  buildWorkoutDraftEntry,
  draftHasLoggedData,
  getWorkoutDraftKey,
  listUnfinishedWorkouts,
  resolveWorkoutDate,
  resolveWorkoutDraftKey,
} = await import("../src/lib/workoutDraft.js");
const { buildWorkoutSaveBundle, getRetainedDraftExercises } = await import("../src/lib/workoutSave.js");
const { buildPostWorkoutCoachRecap } = await import("../src/lib/workoutRecap.js");
const { createDraft, createDraftFromStorage, validateDraft } = await import("../src/lib/sessionNormalize.js");
const { buildResolvedPlan } = await import("../src/lib/sessionEdit.js");
const { getPlanForDay } = await import("../src/lib/progression.js");
const { applyProgramDeload } = await import("../src/lib/deload.js");
const { getExerciseOverride, setExerciseOverrideChecked } = await import("../src/lib/overrides.js");
const {
  describeRemovedProgramExercise,
  duplicateProgram,
  getProgramDayViewModels,
  getProgramProgression,
  getPrograms,
  persistWorkoutSave,
  seedDefaultProgramIfNeeded,
} = await import("../src/lib/programStorage.js");
const { getLocalDateKey } = await import("../src/lib/date.js");

// Local times, so the checks hold in every time zone.
const at = (month, day, hour, minute = 0) => new Date(2026, month - 1, day, hour, minute);
const keyOf = (dayId, dateKey, programId = "p1") => getWorkoutDraftKey(programId, dayId, dateKey);
const draftWith = (set, exerciseId = "pe-bench") => ({ exercises: { [exerciseId]: { notes: "", painFlag: false, sets: [set] } } });
const benchSet = { reps: "8", weight: "60", rpe: "8" };

assert.equal(draftHasLoggedData(draftWith({ reps: "", weight: "", rpe: "", seconds: "45" })), true, "a timed set is logged data");

// ---- list ----------------------------------------------------------------
{
  const entry = (dayId, date, updatedAt, draft, extra = {}) => ({
    key: keyOf(dayId, date),
    status: "in_progress",
    programId: "p1",
    dayId,
    date,
    updatedAt: updatedAt.toISOString(),
    draft,
    ...extra,
  });
  const workoutDrafts = Object.fromEntries(
    [
      entry("day-1", "2026-03-02", at(3, 2, 18), draftWith(benchSet)),
      entry("day-2", "2026-03-09", at(3, 9, 20), draftWith(benchSet)),
      entry("day-1", "2026-03-10", at(3, 10, 9), draftWith(benchSet)),
      entry("day-gone", "2026-02-01", at(2, 1, 18), draftWith({ ...benchSet, reps: "", seconds: "30" })),
      entry("day-2", "2026-03-01", at(3, 1, 18), draftWith({ reps: "", weight: "", rpe: "" })),
      entry("day-2", "2026-02-20", at(2, 20, 18), draftWith(benchSet), { status: "completed" }),
    ].map((value) => [value.key, value]),
  );
  // An entry that lost its fields is still described by its key.
  workoutDrafts[keyOf("day-1", "2026-01-05", "p-gone")] = { draft: draftWith(benchSet) };

  const list = listUnfinishedWorkouts({
    workoutDrafts,
    activeDraftKey: keyOf("day-1", "2026-03-10"),
    programs: [{ id: "p1", name: "Plan" }],
    programDaysByProgram: { p1: [{ id: "day-1", name: "Push" }, { id: "day-2", name: "Pull" }] },
    now: at(3, 10, 10),
  });
  assert.deepEqual(
    list.map((item) => [item.dateKey, item.programName, item.dayName, item.canOpen, item.loggedSetCount, item.resumesAutomatically]),
    [
      ["2026-03-09", "Plan", "Pull", true, 1, true],
      ["2026-03-02", "Plan", "Push", true, 1, false],
      ["2026-02-01", "Plan", null, false, 1, false],
      ["2026-01-05", null, null, false, 1, false],
    ],
    "newest first; not the open one, not completed, not empty",
  );
  assert.equal(list[0].key, keyOf("day-2", "2026-03-09"));
  assert.equal(list[0].lastChangedAt, at(3, 9, 20).toISOString());
  assert.deepEqual(listUnfinishedWorkouts({ workoutDrafts: null }), []);

  // Opening an old one needs an explicit request; it never opens by itself.
  const where = { workoutDrafts, programId: "p1", dayId: "day-1", todayDateKey: "2026-03-11", now: at(3, 12, 12) };
  assert.equal(resolveWorkoutDraftKey(where).key, keyOf("day-1", "2026-03-11"));
  const requestedDraftKey = keyOf("day-1", "2026-03-02");
  assert.deepEqual(resolveWorkoutDraftKey({ ...where, requestedDraftKey }), {
    key: requestedDraftKey,
    dateKey: "2026-03-02",
    resumedFromDateKey: "2026-03-02",
  });
  assert.equal(resolveWorkoutDraftKey({ ...where, dayId: "day-2", requestedDraftKey }).key, keyOf("day-2", "2026-03-11"), "never for another day");
}

// ---- entry ----------------------------------------------------------------
{
  const base = { key: "k", programId: "p1", dayId: "day-1", dateKey: "2026-03-02" };
  const first = buildWorkoutDraftEntry({ ...base, draft: draftWith(benchSet), now: at(3, 2, 18) });
  assert.equal(first.lastSetAt, at(3, 2, 18).toISOString());
  assert.deepEqual([first.status, first.date, first.programId, first.dayId], ["in_progress", "2026-03-02", "p1", "day-1"]);
  const rpeLater = buildWorkoutDraftEntry({
    ...base,
    draft: { ...draftWith({ ...benchSet, seconds: "" }), sessionRpe: "8" },
    previousEntry: first,
    now: at(3, 9, 9),
  });
  assert.equal(rpeLater.updatedAt, at(3, 9, 9).toISOString());
  assert.equal(rpeLater.lastSetAt, first.lastSetAt, "the session RPE typed a week later is not training");
  const { lastSetAt, ...oldEntry } = first;
  assert.equal(
    buildWorkoutDraftEntry({ ...base, draft: { ...draftWith(benchSet), sessionRpe: "8" }, previousEntry: oldEntry, now: at(3, 9, 9) }).lastSetAt,
    first.updatedAt,
    "an entry of an older version uses its last change",
  );
}

// ---- day of the workout -----------------------------------------------------
{
  const resolve = (draftEntry, now) => resolveWorkoutDate({ draftEntry, draftKey: null, now });
  const started = (updatedAt, extra) => ({ date: "2026-03-02", updatedAt: updatedAt.toISOString(), ...extra });
  const now = at(3, 9, 9);
  assert.deepEqual(resolve(started(at(3, 2, 18)), at(3, 2, 19)), { date: at(3, 2, 19), dateKey: "2026-03-02", isLate: false }, "same day: now");
  assert.deepEqual(resolve(started(at(3, 2, 18)), now), { date: at(3, 2, 18), dateKey: "2026-03-02", isLate: true });
  assert.deepEqual(resolve(started(at(3, 3, 0, 20)), at(3, 3, 0, 30)).date, at(3, 3, 0, 20), "past midnight: the last change");
  assert.deepEqual(resolve(started(at(3, 9, 8)), now).date, at(3, 2, 12), "reopened a week later: noon of the day it was started");
  assert.deepEqual(resolve(started(at(3, 9, 8), { lastSetAt: at(3, 2, 18).toISOString() }), now).date, at(3, 2, 18));
  assert.equal(resolve(null, now).isLate, false);
}

// ---- save -------------------------------------------------------------------
const exercise = {
  id: "pe-bench",
  programExerciseId: "pe-bench",
  libraryExerciseId: "bench-press",
  name: "Bench Press",
  sets: 1,
  repsMin: 6,
  repsMax: 8,
  repsLabel: "6-8",
  targetRPE: 8,
  recommendedWeight: 60,
  restSeconds: 120,
  measurement: "reps",
  loadType: "external",
  weightMode: "kg",
  equipment: ["barbell"],
};
const day = { id: "day-1", name: "Push", type: "training", exercises: [exercise] };
const plan = { status: "base", exercises: [{ exerciseId: "pe-bench", sets: 1, repsMin: 6, repsMax: 8, targetRPE: 8, recommendedWeight: 60 }] };
const program = { id: "p1", name: "Plan" };
const checkIn = (date, score) => ({
  date,
  wellness: { soreness: score, fatigue: score, sleepQuality: score, mood: score, stress: score },
  readiness: { status: score >= 4 ? "green" : "red", averageScore: score, isPoor: score < 3, isGood: score >= 4, lowMetrics: [] },
});
const readinessByDate = { "2026-03-02": checkIn("2026-03-02", 4.5), "2026-03-09": checkIn("2026-03-09", 2) };

function save({ id, startedKey, changedAt, now, weight = "60", sessions = [], nextPlans = {}, dayView = day, ...rest }) {
  const draftKey = keyOf("day-1", startedKey);
  const draft = {
    ...createDraft(dayView, plan, sessions),
    exercises: { "pe-bench": { notes: "", painFlag: false, sets: [{ reps: "8", weight, rpe: "7,5" }] } },
    sessionRpe: "7,5",
  };
  return buildWorkoutSaveBundle({
    day: dayView,
    draft,
    plan,
    sessions,
    nextPlans,
    workoutDrafts: { [draftKey]: { date: startedKey, updatedAt: changedAt.toISOString(), draft } },
    draftKey,
    program,
    programDays: [dayView],
    readinessEntry: readinessByDate[getLocalDateKey(now)] ?? null,
    readinessByDate,
    todayDateKey: getLocalDateKey(now),
    now,
    id,
    ...rest,
  });
}

const newer = save({ id: "newer", startedKey: "2026-03-09", changedAt: at(3, 9, 8), now: at(3, 9, 8, 30), weight: "62,5" });
assert.equal(newer.session.date, at(3, 9, 8, 30).toISOString(), "a workout of today is saved with the time of the save");
assert.equal(newer.session.readiness.status, "red");
assert.equal(newer.session.exercises["pe-bench"].sets[0].weight, 62.5, "a decimal comma is a number in the session");
assert.equal(newer.session.exercises["pe-bench"].sets[0].rpe, 7.5);
assert.equal(newer.session.sessionRpe, 7.5);
assert.equal("setupCuesSnapshot" in newer.session, false, "setup cues are not copied into sessions any more");

// Finished a week late, nothing newer: the real day, that day's check-in.
{
  const late = save({ id: "late", startedKey: "2026-03-02", changedAt: at(3, 2, 18), now: at(3, 9, 9) });
  assert.equal(late.session.date, at(3, 2, 18).toISOString());
  assert.equal(late.session.readinessDate, "2026-03-02");
  assert.equal(late.session.readiness.status, "green", "the check-in of that day, not today's");
  assert.equal(late.generatedPlan.sourceSessionId, "late");
  assert.equal(late.programStatePatch.lastWorkoutDate, late.session.date);
  assert.deepEqual(late.workoutDrafts, {});

  const without = save({ id: "late", startedKey: "2026-03-01", changedAt: at(3, 1, 18), now: at(3, 9, 9), readinessByDate: null });
  assert.equal(without.session.readinessMissing, true, "no check-in that day: today's never stands in");
  assert.equal(without.session.readinessDate, "2026-03-01");
}

// Trained past midnight: the check-in made before the workout still counts.
{
  const night = save({ id: "night", startedKey: "2026-03-02", changedAt: at(3, 3, 0, 20), now: at(3, 3, 0, 30) });
  assert.equal(night.session.date, at(3, 3, 0, 20).toISOString());
  assert.equal(night.session.readinessDate, "2026-03-02");
  assert.equal(night.session.readiness.status, "green");
}

// A draft begun with a note on one day and trained the next evening belongs to
// the check-in of the evening; a night workout keeps the one made before it.
{
  const by = (savedAt) => ({ "2026-03-02": checkIn("2026-03-02", 4.5), "2026-03-03": { ...checkIn("2026-03-03", 2), savedAt: savedAt.toISOString() } });
  const evening = save({ id: "x", startedKey: "2026-03-02", changedAt: at(3, 3, 18), now: at(3, 3, 19), readinessByDate: by(at(3, 3, 8)) });
  assert.deepEqual([evening.session.readinessDate, evening.session.readiness.status], ["2026-03-03", "red"]);
  const night = save({ id: "x", startedKey: "2026-03-02", changedAt: at(3, 3, 0, 20), now: at(3, 3, 19), readinessByDate: by(at(3, 3, 8)) });
  assert.deepEqual([night.session.readinessDate, night.session.readiness.status], ["2026-03-02", "green"]);
}

// Late, with a newer session of the same day already saved.
{
  const otherDay = { ...newer.session, id: "other", dayId: "day-2", date: at(3, 5, 18).toISOString() };
  const older = { ...newer.session, id: "older", date: at(2, 23, 18).toISOString() };
  const sessions = [newer.session, otherDay, older];
  const late = save({
    id: "late",
    startedKey: "2026-03-02",
    changedAt: at(3, 2, 18),
    now: at(3, 9, 9),
    weight: "40",
    sessions,
    nextPlans: newer.nextPlans,
  });
  assert.deepEqual(late.sessions.map((session) => session.id), ["newer", "other", "late", "older"], "in its place by date");
  assert.equal(late.sessions[0], newer.session);
  assert.equal(late.generatedPlan.sourceSessionId, "newer", "the newest session decides what comes next");
  assert.ok(late.generatedPlan.exercises[0].recommendedWeight >= 60, "not the 40 kg of the late one");
  assert.equal(late.programStatePatch.lastWorkoutDate, newer.session.date);

  const recap = buildPostWorkoutCoachRecap(late.session, [newer.session], day, late.generatedPlan, {});
  const alone = buildPostWorkoutCoachRecap(late.session, [], day, late.generatedPlan, {});
  assert.equal(recap.improvedText, alone.improvedText, "the recap never compares with a later workout");

  // A target set after the source session stays (19.4-2).
  const dayView = { ...day, exercises: [{ ...exercise, recommendedWeight: 80, targetChangedAt: at(3, 9, 8, 45).toISOString() }] };
  const kept = save({ id: "late", startedKey: "2026-03-02", changedAt: at(3, 2, 18), now: at(3, 9, 9), sessions, nextPlans: newer.nextPlans, dayView });
  assert.equal(kept.generatedPlan, null);
  assert.equal("day-1" in kept.nextPlans, false);
  assert.deepEqual(kept.persistArgs.deleteProgressionsForExerciseIds, ["pe-bench"]);
  assert.ok(buildPostWorkoutCoachRecap(kept.session, [newer.session], day, kept.generatedPlan, {}), "a recap without a new plan");
  assert.ok(createDraft(day, kept.generatedPlan, kept.sessions), "a fresh draft without a new plan");
}

// An exercise that left the program after it was logged is saved too.
{
  const draftKey = keyOf("day-1", "2026-03-02");
  const draftNow = {
    ...draftWith(benchSet),
    sessionRpe: "8",
  };
  const removedId = "p1:exercise-2-cable-row";
  draftNow.exercises[removedId] = { notes: "felt good", painFlag: false, sets: [{ reps: "10", weight: "40", rpe: "7" }, { reps: "9", weight: "40", rpe: "8" }] };
  draftNow.exercises["p1:exercise-3-plank"] = { notes: "", painFlag: false, sets: [{ reps: "", weight: "", rpe: "" }] };
  const workoutDrafts = { [draftKey]: buildWorkoutDraftEntry({ key: draftKey, programId: "p1", dayId: "day-1", dateKey: "2026-03-02", draft: draftNow, now: at(3, 2, 18) }) };
  const [item] = listUnfinishedWorkouts({ workoutDrafts, programs: [program], programDaysByProgram: { p1: [day] }, now: at(3, 9, 9) });
  assert.deepEqual([item.canOpen, item.loggedSetCount, item.removedExerciseCount], [true, 3, 1]);

  const opened = createDraftFromStorage(day, plan, [], workoutDrafts, draftKey);
  assert.deepEqual(Object.keys(opened.exercises), ["pe-bench", removedId], "still in the open draft, so the next edit does not drop it");
  const earlier = { id: "e", workoutSets: [{ programExerciseId: removedId, exerciseId: "cable-row", measurement: "reps", perSide: true, loadType: "external", weightMode: "per dumbbell" }] };
  const bundleOf = (dayView, draft) =>
    buildWorkoutSaveBundle({ day: dayView, draft, plan, sessions: [earlier], workoutDrafts, draftKey, program, programDays: [dayView], todayDateKey: "2026-03-09", now: at(3, 9, 9), id: "late" });
  // Also when the open draft was built without it.
  for (const draft of [opened, { ...opened, exercises: { "pe-bench": opened.exercises["pe-bench"] } }]) {
    const { session, generatedPlan, workoutDrafts: left } = bundleOf(day, draft);
    assert.equal(session.exercises[removedId].notes, "felt good");
    assert.deepEqual(session.exercises[removedId].sets, [{ reps: 10, weight: 40, rpe: 7 }, { reps: 9, weight: 40, rpe: 8 }]);
    assert.equal(session.exercises[removedId].exerciseId, "cable-row");
    const rows = session.workoutSets.filter((row) => row.programExerciseId === removedId);
    assert.deepEqual(rows.map((row) => [row.actualReps, row.exerciseId, row.perSide, row.weightMode, row.completed]), [[10, "cable-row", true, "per dumbbell", true], [9, "cable-row", true, "per dumbbell", true]]);
    assert.deepEqual(Object.keys(session.exercises), ["pe-bench", removedId]);
    assert.equal(session.analytics.loggedSetCount, 3);
    assert.deepEqual(generatedPlan.exercises.map((entry) => entry.exerciseId), ["pe-bench"], "no plan for it");
    assert.deepEqual(left, {});
  }
  // Every logged exercise left: the workout can still be saved.
  const otherDay = { ...day, exercises: [{ ...exercise, id: "pe-new", programExerciseId: "pe-new" }] };
  const onlyRemoved = createDraftFromStorage(otherDay, null, [], workoutDrafts, draftKey);
  assert.deepEqual(validateDraft(otherDay, onlyRemoved), []);
  assert.equal(bundleOf(otherDay, onlyRemoved).session.workoutSets.filter((row) => row.completed).length, 3);
  assert.equal(bundleOf({ ...otherDay, type: "recovery", exercises: [] }, onlyRemoved).session.workoutSets.length, 3);

  const [shown, ...others] = getRetainedDraftExercises({ day, draft: opened, exerciseLibrary: [{ id: "cable-row", name: "Cable Row" }], sessions: [earlier] });
  assert.equal(others.length, 0);
  assert.deepEqual([shown.name, shown.sets.length, shown.sets[1].reps, shown.notes], ["Cable Row", 2, 9, "felt good"]);
}

// A hold or deload set after the workout was done is not part of it.
{
  store.clear();
  seedDefaultProgramIfNeeded();
  const { programId } = duplicateProgram(getPrograms()[0].id);
  const getDays = () => getProgramDayViewModels(programId);
  const dayId = getDays().find((entry) => entry.type === "training").id;
  const now = new Date();
  const ago = (days, hours = 0) => new Date(now.getTime() - days * 864e5 - hours * 36e5);
  const state = { sessions: [], nextPlans: {} };
  const saveAt = (id, date) => {
    const dayView = getDays().find((entry) => entry.id === dayId);
    const resolved = buildResolvedPlan(programId, dayView, getPlanForDay(dayView, state.nextPlans[dayId]));
    const draft = { ...createDraft(dayView, resolved), sessionRpe: "7" };
    dayView.exercises.forEach((entry) => {
      draft.exercises[entry.id].sets = Array.from({ length: entry.sets }, () =>
        entry.measurement === "time" ? { reps: "", seconds: "30", weight: "BW", rpe: "7" } : { reps: String(entry.repsMax ?? 8), weight: entry.loadType === "external" ? "60" : "BW", rpe: "7" },
      );
    });
    const startedKey = getLocalDateKey(date);
    const draftKey = keyOf(dayId, startedKey, programId);
    const bundle = buildWorkoutSaveBundle({
      day: dayView,
      draft,
      plan: resolved,
      ...state,
      workoutDrafts: { [draftKey]: { programId, dayId, date: startedKey, updatedAt: date.toISOString(), draft } },
      draftKey,
      program: getPrograms().find((entry) => entry.id === programId),
      programDays: getDays(),
      todayDateKey: getLocalDateKey(now),
      now,
      id,
    });
    const result = persistWorkoutSave(bundle.persistArgs);
    assert.equal(result.ok, true);
    Object.assign(state, { sessions: bundle.sessions, nextPlans: bundle.nextPlans });
    return { ...bundle, result };
  };

  const first = saveAt("first", ago(10));
  const [held, manual, free] = getDays().find((entry) => entry.id === dayId).exercises.filter((entry) => entry.loadType === "external" && entry.measurement === "reps");
  const weightIn = (generated, id) => generated.exercises.find((entry) => entry.exerciseId === id).recommendedWeight;
  const setLater = { now: ago(0, 1).toISOString() };
  assert.equal(setExerciseOverrideChecked({ programId, programExerciseId: held.id, mode: "hold", remainingSessions: 1 }, setLater).ok, true);
  assert.equal(setExerciseOverrideChecked({ programId, programExerciseId: manual.id, mode: "manual", remainingSessions: 1, prescription: { targetWeight: 11 } }, setLater).ok, true);
  assert.equal(applyProgramDeload({ programId, level: "deload", sessions: 2, now: ago(0, 1) }).ok, true);

  const late = saveAt("late", ago(5));
  for (const id of [held.id, manual.id, free.id]) {
    const planned = late.session.plannedExercises[id];
    assert.equal(planned.held || planned.overrideMode || planned.deloadSession, undefined, "not logged under it");
    assert.equal(planned.recommendedWeight, weightIn(first.generatedPlan, id), "what the plan was that day");
  }
  assert.equal(late.generatedPlan.status, "generated");
  assert.equal(describeRemovedProgramExercise(free.id).name, free.name, "a removed exercise is still named from its id");
  assert.equal(describeRemovedProgramExercise(`${free.id}-2`).exerciseId, free.libraryExerciseId);
  assert.equal(describeRemovedProgramExercise("p1:exercise-1-unknown"), null);
  assert.equal(late.generatedPlan.exercises.find((entry) => entry.exerciseId === free.id).decision, "increase_load", "the workout counts");
  assert.equal(late.generatedPlan.exercises.find((entry) => entry.exerciseId === held.id).held, true, "the hold still freezes what comes next");
  assert.equal(getProgramProgression(programId, held.id).lastRecommendedWeight, weightIn(first.generatedPlan, held.id));
  assert.equal(late.result.programState.deload.remainingSessions, 2);
  assert.equal(getExerciseOverride(held.id, programId).remainingSessions, 1);
  assert.equal(getExerciseOverride(manual.id, programId).remainingSessions, 1);

  // An exercise removed before the save: named in the session and in the recap.
  {
    const dayView = getDays().find((entry) => entry.id === dayId);
    const without = { ...dayView, exercises: [dayView.exercises.find((entry) => entry.id === held.id)] };
    const draft = { ...createDraft(without, null), sessionRpe: "8" };
    draft.exercises[free.id] = { notes: "", painFlag: false, sets: [{ reps: "8", weight: "60", rpe: "8" }] };
    const { session, generatedPlan } = buildWorkoutSaveBundle({ day: without, draft, plan: null, todayDateKey: "2026-03-09", now: at(3, 9, 9), id: "r", program: { id: programId }, programDays: [without] });
    assert.equal(session.exercises[free.id].name, free.name);
    assert.equal(buildPostWorkoutCoachRecap(session, [], without, generatedPlan, {}).bestSetText.includes(free.name), true);
  }

  // A workout done after them uses them up, late or not.
  const after = saveAt("after", now);
  assert.equal(after.session.plannedExercises[held.id].held, true);
  assert.equal(after.generatedPlan.status, "deload");
  assert.equal(after.result.programState.deload.remainingSessions, 1);
  assert.equal(getExerciseOverride(held.id, programId), null);
}

console.log("verify-workout-late-save: ok");
