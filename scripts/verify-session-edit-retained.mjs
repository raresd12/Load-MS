// Editing an old session never deletes or rewrites what the edit did not
// touch (src/lib/sessionEdit.js): exercises that left the program, set rows,
// the planned snapshot, extra fields and old session shapes stay byte for byte.
import assert from "node:assert/strict";
import {
  buildDraftFromSession,
  getRetainedSessionExercises,
  rebuildSessionFromEdits,
} from "../src/lib/sessionEdit.js";
import { buildHistorySessionSummary } from "../src/lib/historyView.js";
import { buildProgressExerciseLookup } from "../src/lib/sessionAnalytics.js";

const exercise = (id, libraryExerciseId, extra = {}) => ({
  id,
  programExerciseId: id,
  libraryExerciseId,
  legacyExerciseId: null,
  name: libraryExerciseId,
  sets: 2,
  repsMin: 6,
  repsMax: 8,
  targetRPE: 8,
  recommendedWeight: 60,
  measurement: "reps",
  perSide: false,
  weightMode: "total",
  loadType: "external",
  ...extra,
});
const bench = exercise("pe-bench", "bench-press");
const row = exercise("pe-row", "cable-row");
const plank = exercise("pe-plank", "plank", { measurement: "time", weightMode: null, loadType: "bodyweight" });
const fullDay = { id: "day-1", name: "Day 1", type: "training", exercises: [bench, row, plank] };
const dayOf = (...exercises) => ({ ...fullDay, exercises });

const setRow = (exerciseId, libraryId, setNumber, reps, weight, rpe, extra = {}) => ({
  id: `s1:${exerciseId}:${setNumber}`,
  sessionId: "s1",
  programExerciseId: exerciseId,
  exerciseId: libraryId,
  setNumber,
  plannedWeight: 60,
  actualReps: reps,
  actualWeight: weight,
  actualRPE: rpe,
  completed: true,
  measurement: "reps",
  perSide: false,
  weightMode: "total",
  loadType: "external",
  customField: "kept",
  ...extra,
});
const session = Object.freeze({
  id: "s1",
  date: "2026-09-01T17:00:00.000Z",
  programId: "p1",
  dayId: "day-1",
  sessionRpe: 8,
  sessionNotes: "old note",
  readinessMissing: true,
  plannedExercises: { "pe-bench": { sets: 2, recommendedWeight: 60 }, "pe-row": { sets: 1 }, "pe-plank": { sets: 1 } },
  exercises: {
    "pe-bench": {
      programExerciseId: "pe-bench",
      exerciseId: "bench-press",
      notes: "",
      painFlag: false,
      exerciseRPE: 8,
      importedFrom: "v1",
      sets: [
        { reps: 8, weight: 60, rpe: 8, tag: "a" },
        { reps: 7, weight: 60, rpe: 8, tag: "b" },
      ],
    },
    "pe-row": {
      programExerciseId: "pe-row",
      exerciseId: "cable-row",
      notes: "grip slipped",
      painFlag: true,
      exerciseRPE: 7,
      sets: [{ reps: 10, weight: 61.25, rpe: 7 }],
    },
    "pe-plank": {
      programExerciseId: "pe-plank",
      exerciseId: "plank",
      notes: "",
      painFlag: false,
      exerciseRPE: 7,
      sets: [{ reps: null, seconds: 45, weight: "BW", rpe: 7 }],
    },
  },
  workoutSets: [
    setRow("pe-row", "cable-row", 1, 10, 61.25, 7),
    setRow("pe-bench", "bench-press", 1, 8, 60, 8),
    setRow("pe-bench", "bench-press", 2, 7, 60, 8),
    setRow("pe-plank", "plank", 1, null, "BW", 7, { actualSeconds: 45, measurement: "time", loadType: "bodyweight" }),
  ],
  analytics: { loggedSetCount: 4, marker: "stored" },
});
const text = (value) => JSON.stringify(value);
const original = text(session);
const withoutStamp = ({ updatedAt, ...rest }) => rest;
const change = (base, id, sets) => ({
  ...base,
  exercises: { ...base.exercises, [id]: { ...base.exercises[id], sets } },
});

// A note edit writes the note and nothing else, whatever the day looks like.
for (const day of [fullDay, dayOf(bench), dayOf(), dayOf(exercise("pe-new", "squat"))]) {
  const draft = { ...buildDraftFromSession(session, day), sessionNotes: " new note " };
  const result = rebuildSessionFromEdits(session, day, draft);
  assert.equal(result.ok, true, "a note edit is never blocked");
  assert.equal(text(withoutStamp(result.session)), text({ ...session, sessionNotes: "new note" }));
  assert.ok(result.session.updatedAt);
}

// Correcting one set changes that set (log + row) and the analytics only.
{
  const day = dayOf(bench);
  const draft = buildDraftFromSession(session, day);
  const [first, second] = draft.exercises["pe-bench"].sets;
  const result = rebuildSessionFromEdits(session, day, change(draft, "pe-bench", [first, { ...second, weight: "62,5" }]));
  assert.equal(result.ok, true);
  const edited = result.session;

  assert.equal(text(edited.exercises["pe-row"]), text(session.exercises["pe-row"]));
  assert.equal(text(edited.exercises["pe-plank"]), text(session.exercises["pe-plank"]));
  assert.equal(text(edited.plannedExercises), text(session.plannedExercises));
  assert.deepEqual(edited.exercises["pe-bench"], {
    ...session.exercises["pe-bench"],
    sets: [session.exercises["pe-bench"].sets[0], { reps: 7, weight: 62.5, rpe: 8, tag: "b" }],
  });
  assert.deepEqual(
    edited.workoutSets,
    session.workoutSets.map((entry) => (entry.id === "s1:pe-bench:2" ? { ...entry, actualWeight: 62.5 } : entry)),
    "same rows, same order, one corrected value",
  );
  // 8 + 7 reps on bench, 10 on the removed row, 45 seconds of the removed plank.
  assert.equal(edited.analytics.loggedSetCount, 4);
  assert.equal(edited.analytics.totalReps, 25);
  assert.equal(edited.analytics.totalSeconds, 45);
  assert.equal(edited.analytics.exerciseCount, 3);
}
assert.equal(text(session), original, "the stored session is never mutated");

// Read-only list of what the editor cannot show.
{
  const library = [{ id: "cable-row", name: "Cable Row" }];
  const retained = getRetainedSessionExercises(session, dayOf(bench), { exerciseLibrary: library });
  assert.deepEqual(retained.map(({ name, notes, painFlag }) => ({ name, notes, painFlag })), [
    { name: "Cable Row", notes: "grip slipped", painFlag: true },
    { name: "Removed exercise", notes: "", painFlag: false },
  ]);
  assert.equal(retained[0].programExerciseId, "pe-row");
  assert.equal(retained[0].sets[0].weight, 61.25);
  assert.equal(retained[0].sets[0].reps, 10);
  assert.equal(retained[1].sets[0].seconds, 45);
  assert.equal(retained[1].sets[0].measurement, "time");
  assert.deepEqual(getRetainedSessionExercises(session, fullDay), []);
  assert.equal(getRetainedSessionExercises(session, null).length, 3, "without a day everything is shown");
}

// A remapped slot (new program exercise, same Library id) is another exercise.
{
  const day = dayOf(exercise("pe-other", "bench-press"));
  const draft = buildDraftFromSession(session, day);
  assert.ok(draft.exercises["pe-other"].sets.every((set) => set.reps === ""), "conflicting ids never match by Library id");
  const result = rebuildSessionFromEdits(session, day, change(draft, "pe-other", [{ reps: "5", weight: "80", rpe: "8" }]));
  assert.equal(result.ok, true);
  assert.equal(text(result.session.exercises["pe-bench"]), text(session.exercises["pe-bench"]));
  assert.equal(result.session.workoutSets.length, session.workoutSets.length + 1);
}

// Old shape: a map keyed by Library id, no workoutSets, set aliases.
{
  const legacy = {
    id: "old",
    date: "2025-01-01T10:00:00.000Z",
    dayId: "day-1",
    exercises: {
      "bench-press": { notes: "", sets: [{ actualReps: 5, kg: 80, rpe: 8 }, { reps: 5, weight: 80, rpe: 8.5 }] },
      dips: { notes: "", sets: [{ reps: 12, weight: "BW", rpe: 7 }] },
    },
  };
  const draft = buildDraftFromSession(legacy, dayOf(bench));
  assert.deepEqual(draft.exercises["pe-bench"].sets[0], { reps: "5", weight: "80", rpe: "8" });

  const note = rebuildSessionFromEdits(legacy, dayOf(bench), { ...draft, sessionNotes: "ok" });
  assert.equal(text(note.session.exercises), text(legacy.exercises), "a note never needs the old blank session RPE");

  const edited = rebuildSessionFromEdits(legacy, dayOf(bench), change(draft, "pe-bench", [draft.exercises["pe-bench"].sets[0], { reps: "6", weight: "80", rpe: "8.5" }]));
  assert.equal(edited.ok, true);
  assert.deepEqual(Object.keys(edited.session.exercises), ["bench-press", "dips"], "the stored keys stay");
  assert.equal(text(edited.session.exercises["bench-press"].sets[0]), text(legacy.exercises["bench-press"].sets[0]));
  assert.equal(edited.session.exercises["bench-press"].sets[1].reps, 6);
  assert.equal(text(edited.session.exercises.dips), text(legacy.exercises.dips));
  assert.equal("workoutSets" in edited.session, false, "rows for one exercise would hide the others");
}

// Old shape: exercises as an array.
{
  const legacy = {
    id: "older",
    date: "2025-01-01T10:00:00.000Z",
    dayId: "day-1",
    exercises: [
      { name: "Dips", sets: [{ reps: 12, weight: "BW", rpe: 7 }] },
      { exerciseId: "bench-press", sets: [{ reps: 5, weight: 80, rpe: 8 }] },
    ],
  };
  const draft = buildDraftFromSession(legacy, dayOf(bench));
  const edited = rebuildSessionFromEdits(legacy, dayOf(bench), change(draft, "pe-bench", [{ reps: "6", weight: "80", rpe: "8" }]));
  assert.ok(Array.isArray(edited.session.exercises));
  assert.equal(text(edited.session.exercises[0]), text(legacy.exercises[0]));
  assert.equal(edited.session.exercises[1].sets[0].reps, 6);
  assert.equal(getRetainedSessionExercises(legacy, dayOf(bench))[0].name, "Dips");
}

// The same Library exercise twice in the day: an old log is never guessed.
{
  const legacy = { id: "x", exercises: { "bench-press": { sets: [{ reps: 5, weight: 80, rpe: 8 }] } } };
  const day = dayOf(bench, exercise("pe-bench-2", "bench-press"));
  assert.equal(getRetainedSessionExercises(legacy, day).length, 1);
}

// Real mistakes in a changed set are still refused, with the place to fix.
{
  const draft = buildDraftFromSession(session, dayOf(bench));
  const [first, second] = draft.exercises["pe-bench"].sets;
  const result = rebuildSessionFromEdits(session, dayOf(bench), change(draft, "pe-bench", [first, { ...second, weight: "" }]));
  assert.equal(result.ok, false);
  assert.deepEqual(
    result.problems.map(({ code, exerciseId, setIndex, field }) => ({ code, exerciseId, setIndex, field })),
    [{ code: "weight_missing", exerciseId: "pe-bench", setIndex: 1, field: "weight" }],
  );
}

// An exercise whose measurement changed later keeps the stored meaning.
{
  const day = dayOf(exercise("pe-plank", "plank", { measurement: "reps", loadType: "bodyweight" }));
  const draft = buildDraftFromSession(session, day);
  const result = rebuildSessionFromEdits(session, day, change(draft, "pe-plank", [{ ...draft.exercises["pe-plank"].sets[0], seconds: "50" }]));
  assert.equal(result.ok, true);
  const edited = result.session.workoutSets.find((entry) => entry.programExerciseId === "pe-plank");
  assert.equal(edited.actualSeconds, 50);
  assert.equal(edited.measurement, "time");
}

// Blanking every set of an exercise also clears what was calculated from them.
{
  const { workoutSets, ...withoutRows } = session;
  const blank = { reps: "", weight: "", rpe: "" };
  for (const base of [session, withoutRows]) {
    const totals = { ...base, exercises: { ...base.exercises, "pe-bench": { ...base.exercises["pe-bench"], totalReps: 15, exerciseRpe: 8 } } };
    const result = rebuildSessionFromEdits(totals, fullDay, change(buildDraftFromSession(totals, fullDay), "pe-bench", [blank, blank]));
    assert.equal(result.ok, true);
    const log = result.session.exercises["pe-bench"];
    assert.equal(log.exerciseRPE, null);
    assert.equal("exerciseRpe" in log || "totalReps" in log, false);
    assert.equal(log.importedFrom, "v1", "other fields stay");
    const groups = buildHistorySessionSummary(result.session, buildProgressExerciseLookup({ activeProgramDays: [fullDay] })).exerciseGroups;
    assert.equal(groups.some((group) => group.sets.some((set) => set.rpe === 8)), false, "History shows no set of it");
  }

  // Sets that never had their own RPE keep the RPE of the exercise.
  const old = {
    id: "o",
    exercises: {
      "bench-press": { exerciseRPE: 8, sets: [{ reps: 5, weight: 80 }, { reps: 5, weight: 80 }] },
      "cable-row": { sets: [{ reps: 10, weight: 40, rpe: 7 }] },
    },
  };
  const draft = buildDraftFromSession(old, dayOf(bench, row));
  const result = rebuildSessionFromEdits(old, dayOf(bench, row), change(draft, "pe-bench", [draft.exercises["pe-bench"].sets[0], blank]));
  assert.equal(result.ok, true);
  assert.equal(result.session.exercises["bench-press"].exerciseRPE, 8);
}

// A set row under the old value names is corrected, not shown next to the new values.
{
  const old = {
    id: "o",
    workoutSets: [
      { programExerciseId: "pe-bench", exerciseId: "bench-press", setNumber: 1, reps: 8, weight: 60, rpe: 10 },
      { programExerciseId: "pe-bench", exerciseId: "bench-press", setNumber: 2, reps: 8, weight: 60, rpe: 10 },
    ],
  };
  const draft = buildDraftFromSession(old, dayOf(bench));
  const result = rebuildSessionFromEdits(old, dayOf(bench), change(draft, "pe-bench", [{ reps: "5", weight: "70", rpe: "9" }, draft.exercises["pe-bench"].sets[1]]));
  const [first, second] = result.session.workoutSets;
  assert.deepEqual([first.actualReps, first.actualWeight, first.actualRPE], [5, 70, 9]);
  assert.equal(["reps", "weight", "rpe"].some((field) => field in first), false);
  assert.equal(text(second), text(old.workoutSets[1]));
}

console.log("verify-session-edit-retained: ok");
