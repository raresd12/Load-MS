// Session edit / delete (src/lib/historyChange.js): a note regenerates nothing,
// and a target changed after the source session is not undone (19.4-2).
import assert from "node:assert/strict";

const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
};

const programStorage = await import("../src/lib/programStorage.js");
const { STORAGE_KEYS, readStorage } = await import("../src/lib/storage.js");
const { buildHistoryChange, isNotesOnlyChange, keepNewerTargets } = await import("../src/lib/historyChange.js");
const { buildResolvedPlan, buildDraftFromSession, rebuildSessionFromEdits } = await import("../src/lib/sessionEdit.js");
const { createDraft, getPlanExercise } = await import("../src/lib/sessionNormalize.js");
const { getPlanForDay } = await import("../src/lib/progression.js");
const { buildWorkoutSaveBundle } = await import("../src/lib/workoutSave.js");
const { draftFromProgram, updateProgramMeta } = await import("../src/lib/programDraft.js");
const {
  applyProgramDraft,
  duplicateProgram,
  exportProgramShare,

  getProgramDayViewModels,
  getProgramExercises,
  getPrograms,
  importProgramShare,
  persistWorkoutSave,
  seedDefaultProgramIfNeeded,
  setActiveProgram,
  updateProgramExerciseTargetChecked,
} = programStorage;

seedDefaultProgramIfNeeded();
const { programId } = duplicateProgram(getPrograms()[0].id);
setActiveProgram(programId);
const program = getPrograms({ includeArchived: true }).find((entry) => entry.id === programId);
const getDays = () => getProgramDayViewModels(programId);
const dayId = getDays().find((day) => day.type === "training").id;
const getDay = () => getDays().find((day) => day.id === dayId);
const getProgramProgressions = () => readStorage(STORAGE_KEYS.programProgressions, []).filter((entry) => entry.programId === programId);
const [target, other, again] = getDay().exercises.filter((exercise) => exercise.loadType === "external" && exercise.measurement === "reps");
assert.ok(target && other && again);

const state = { sessions: [], nextPlans: {} };
const resolve = (day = getDay()) =>
  buildResolvedPlan(programId, day, getPlanForDay(day, state.nextPlans[dayId]));
const weightOf = (exerciseId) => getPlanExercise(resolve(), exerciseId).recommendedWeight;
const commit = (args) => {
  assert.equal(persistWorkoutSave(args).ok, true);
  state.sessions = args.sessions ?? state.sessions;
  state.nextPlans = args.nextPlans ?? state.nextPlans;
};

function logSession(id, date, weight) {
  const day = getDay();
  const plan = resolve(day);
  const draft = createDraft(day, plan, state.sessions);
  const exercises = Object.fromEntries(
    day.exercises.map((exercise) => [
      exercise.id,
      {
        ...draft.exercises[exercise.id],
        sets: draft.exercises[exercise.id].sets.map((set) =>
          exercise.measurement === "time"
            ? { ...set, seconds: "30", weight: "BW", rpe: "7" }
            : { ...set, reps: String(exercise.repsMax ?? 8), weight: exercise.loadType === "external" ? String(weight) : "BW", rpe: "7" },
        ),
      },
    ]),
  );
  const bundle = buildWorkoutSaveBundle({
    day,
    draft: { ...draft, exercises, sessionRpe: "7" },
    plan,
    ...state,
    draftKey: "d",
    program,
    programDays: getDays(),
    todayDateKey: date.slice(0, 10),
    now: new Date(date),
    id,
  });
  commit(bundle.persistArgs);
}

const historyChange = (options) =>
  buildHistoryChange({ ...state, activeProgramId: programId, programDays: getDays(), ...options });

// Recent sessions: after a long break the plan is lighter by itself.
const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const secondDate = daysAgo(3);
logSession("s1", daysAgo(6), 40);
logSession("s2", secondDate, 50);
const stored = () => getProgramExercises(dayId).find((exercise) => exercise.id === target.id);
assert.equal("targetChangedAt" in stored(), false, "logging never touches the program");

// Notes only: sessions are written and nothing else.
{
  const session = state.sessions.find((entry) => entry.id === "s2");
  const edit = rebuildSessionFromEdits(session, getDay(), { ...buildDraftFromSession(session, getDay()), sessionNotes: "felt fine" });
  const change = historyChange({ sessionId: "s2", updatedSession: edit.session });
  assert.equal(change.regenerated, false);
  assert.deepEqual(Object.keys(change.persistArgs), ["sessions"]);
  assert.equal(change.nextPlans, state.nextPlans);

  const skipped = { ...session, exercises: { ...session.exercises, x: { notes: "skipped, busy rack", sets: [{ reps: null, weight: null, rpe: null }] } } };
  assert.equal(isNotesOnlyChange(session, skipped), true, "a note on a skipped exercise is only a note");
  assert.equal(isNotesOnlyChange(session, { ...session, sessionRpe: 9 }), false);
  const [exerciseId, log] = Object.entries(session.exercises)[0];
  assert.equal(
    isNotesOnlyChange(session, { ...session, exercises: { ...session.exercises, [exerciseId]: { ...log, painFlag: true } } }),
    false,
    "pain changes the coaching",
  );
}

// Without a target change a delete rebuilds the plan from the previous session.
{
  const change = historyChange({ sessionId: "s2" });
  assert.equal(change.ok, true);
  assert.equal(change.plan.sourceSessionId, "s1");
  assert.deepEqual(change.keptTargetExerciseIds, []);
  assert.equal(change.persistArgs.deleteProgressionsForDayId, null);
}

// A notes edit is not a target change: no stamp.
{
  assert.equal(updateProgramExerciseTargetChecked(programId, target.id, { notes: "slow" }).ok, true);
  assert.equal("targetChangedAt" in stored(), false);
}

// A target set after the sessions survives an edit, a delete and the storage.
{
  assert.equal(updateProgramExerciseTargetChecked(programId, target.id, { targetWeight: 77.5 }).ok, true);
  assert.ok(Date.parse(stored().targetChangedAt) > Date.parse(secondDate));
  assert.equal(getDay().exercises.find((exercise) => exercise.id === target.id).targetChangedAt, stored().targetChangedAt);
  state.nextPlans = programStorage.removeExerciseFromNextPlans(state.nextPlans, target.id);
  assert.equal(weightOf(target.id), 77.5);

  const session = state.sessions.find((entry) => entry.id === "s2");
  const draft = buildDraftFromSession(session, getDay());
  const [first, ...rest] = draft.exercises[other.id].sets;
  const edit = rebuildSessionFromEdits(session, getDay(), {
    ...draft,
    exercises: { ...draft.exercises, [other.id]: { ...draft.exercises[other.id], sets: [{ ...first, weight: "55" }, ...rest] } },
  });
  assert.equal(edit.ok, true);
  const change = historyChange({ sessionId: "s2", updatedSession: edit.session });
  assert.deepEqual(change.keptTargetExerciseIds, [target.id]);
  assert.equal(getPlanExercise(change.plan, target.id), undefined);
  commit(change.persistArgs);
  assert.equal(weightOf(target.id), 77.5, "an edit of last week's session keeps the new target");
  assert.equal(getPlanExercise(resolve(), other.id).prescriptionSource, "progression");
  assert.equal(getProgramProgressions().some((entry) => entry.programExerciseId === target.id), false);

  commit(historyChange({ sessionId: "s2" }).persistArgs);
  assert.deepEqual(state.sessions.map((entry) => entry.id), ["s1"]);
  assert.equal(weightOf(target.id), 77.5, "a delete keeps the new target");

  commit(historyChange({ sessionId: "s1" }).persistArgs);
  assert.equal(state.nextPlans[dayId], undefined, "last session deleted: the day's plan goes (new-E)");
  assert.equal(getProgramProgressions().filter((entry) => getDay().exercises.some((exercise) => exercise.id === entry.programExerciseId)).length, 0);
}

// Sessions after the target change drive the plan again.
{
  const later = new Date(Date.parse(stored().targetChangedAt) + 1000);
  const { keptTargetExerciseIds } = keepNewerTargets({ exercises: [{ exerciseId: target.id }] }, getDay(), later.toISOString());
  assert.deepEqual(keptTargetExerciseIds, []);
}

// The program editor stamps only what it changed; copies start clean.
{
  const before = stored().targetChangedAt;
  const renamed = updateProgramMeta(draftFromProgram(programId).draft, { name: "Renamed" });
  assert.equal(applyProgramDraft(renamed).ok, true);
  assert.equal(stored().targetChangedAt, before, "an unchanged exercise keeps its change time");
  assert.equal("targetChangedAt" in getProgramExercises(dayId).find((exercise) => exercise.id === other.id), false);

  const share = exportProgramShare(programId);
  assert.equal(JSON.stringify(share).includes("targetChangedAt"), false);
  const hasStamp = (id) => getProgramDayViewModels(id).some((day) => day.exercises.some((exercise) => exercise.targetChangedAt));
  assert.equal(hasStamp(programId), true);
  assert.equal(hasStamp(duplicateProgram(programId).programId), false);
  const imported = importProgramShare(share);
  assert.equal(imported.ok, true, JSON.stringify(imported.errors));
  assert.equal(hasStamp(imported.programId), false);
}

// The target form saved without a change also starts the exercise again from its
// target, so an older session does not bring the earned weight back either.
{
  const before = structuredClone(state);
  logSession("s3", daysAgo(4), 60);
  logSession("s4", daysAgo(2), 65);
  const { targetSets, targetReps, targetWeight, targetRPE, restTime, notes } = getProgramExercises(dayId).find((exercise) => exercise.id === again.id);
  assert.ok(weightOf(again.id) >= 65, "earned");
  const saved = updateProgramExerciseTargetChecked(programId, again.id, { targetSets, targetReps, targetWeight, targetRPE, restTime, notes });
  assert.equal(saved.deletedProgression, true);
  assert.ok(saved.exercise.targetChangedAt);
  state.nextPlans = programStorage.removeExerciseFromNextPlans(state.nextPlans, again.id);
  assert.equal(weightOf(again.id), targetWeight);
  commit(historyChange({ sessionId: "s3" }).persistArgs);
  assert.equal(weightOf(again.id), targetWeight, "a delete of an older session keeps the exercise on its target");
  commit(historyChange({ sessionId: "s4" }).persistArgs);
  assert.deepEqual(state.sessions, before.sessions);
}

assert.deepEqual(buildHistoryChange({ sessions: [], sessionId: "nope" }), { ok: false, error: "Session not found." });

console.log("verify-history-change: ok");
