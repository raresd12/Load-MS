// What a typed set may hold: quarter kilos, a decimal comma, hard limits, the
// "big jump" question, a missing weight, and the place of every problem.
import assert from "node:assert/strict";
import {
  adjustInputValue,
  createWorkoutSetLogs,
  getSetLimitMessage,
  getWeightJumpNotice,
  MISSING_WEIGHT_MESSAGE,
  normalizeExerciseLogs,
  normalizeManualWeight,
  SET_VALUE_LIMITS,
  validateDraft,
  validateDraftDetailed,
  validateSetEntry,
} from "../src/lib/sessionNormalize.js";
import { formatSetWeightText, toDraftSetPatch, validateSetEntryValues } from "../src/lib/setEntryView.js";
import { formatKg, formatLoggedKg } from "../src/lib/sessionAnalytics.js";
import { formatHistoryWeight } from "../src/lib/historyView.js";

const bench = { id: "pe-bench", name: "Bench", sets: 2, measurement: "reps", loadType: "external", weightMode: "kg" };
const plank = { id: "pe-plank", name: "Plank", sets: 1, measurement: "time", loadType: "bodyweight" };
const pullUp = { id: "pe-pull", name: "Pull-up", sets: 1, measurement: "reps", loadType: "optionalExternal" };
const carry = { id: "pe-carry", name: "Carry", sets: 1, measurement: "distance", loadType: "external" };

// Quarter kilos survive the steppers and every text.
assert.equal(adjustInputValue("60", 1.25), "61.25");
assert.equal(adjustInputValue("61.25", 1.25), "62.5");
assert.equal(adjustInputValue("61,25", -1.25), "60");
assert.equal(adjustInputValue("", -2.5), "0");
assert.equal(adjustInputValue("BW", 2.5), "BW");
assert.equal(formatSetWeightText(61.25), "61.25kg");
assert.equal(formatLoggedKg(61.25), "61.25 kg");
assert.equal(formatLoggedKg(17.63), "17.63 kg");
assert.equal(formatKg(61.25), "61.25 kg");
assert.equal(formatKg(93.33333), "93.3 kg", "a calculated value keeps one decimal");
assert.equal(formatHistoryWeight(61.25), "61.25kg");

// A decimal comma is accepted where a weight or an effort is typed, and a
// plain number is stored.
{
  const patch = toDraftSetPatch({ value: "8", weight: "62,5", rpe: "8,5" }, bench);
  assert.deepEqual([patch.reps, patch.weight, patch.rpe], ["8", "62.5", "8.5"]);
  assert.deepEqual(validateSetEntryValues({ value: "8", weight: "62,5", rpe: "8,5" }, bench), []);
  assert.deepEqual(validateSetEntry({ reps: "8", weight: "62,5", rpe: "8,5" }, bench), []);
  assert.equal(normalizeManualWeight("62,5"), 62.5);

  const exercises = { "pe-bench": { notes: "", sets: [{ reps: "8", weight: "62,5", rpe: "8,5" }] } };
  const day = { id: "d", type: "training", exercises: [bench] };
  assert.deepEqual(validateDraft(day, { sessionRpe: "7,5", exercises }), []);
  const [set] = normalizeExerciseLogs(day, exercises)["pe-bench"].sets;
  assert.deepEqual([set.weight, set.rpe], [62.5, 8.5]);
  const [row] = createWorkoutSetLogs({ sessionId: "s", programId: "p", day, plan: null, draft: { exercises } });
  assert.deepEqual([row.actualWeight, row.actualRPE, row.completed], [62.5, 8.5, true]);
  assert.notDeepEqual(validateSetEntryValues({ value: "8", weight: "6 2", rpe: "8" }, bench), [], "unreadable text is still an error");
}

// Limits: one table, both sides of each edge.
assert.deepEqual(
  Object.fromEntries(Object.entries(SET_VALUE_LIMITS).map(([field, { min, max }]) => [field, [min, max]])),
  { weight: [0, 1000], reps: [0, 200], seconds: [0, 7200], meters: [0, 100000] },
);
Object.entries(SET_VALUE_LIMITS).forEach(([field, { max, unit }]) => {
  assert.equal(getSetLimitMessage(field, max), null);
  assert.equal(getSetLimitMessage(field, max + 1), `That is more than ${max} ${unit}. Please check the number.`);
});
{
  const errors = (values, exercise) => validateSetEntryValues(values, exercise);
  assert.deepEqual(errors({ value: "200", weight: "1000", rpe: "8" }, bench), []);
  assert.deepEqual(errors({ value: "201", weight: "1000,5", rpe: "8" }, bench), [
    "Reps: That is more than 200 reps. Please check the number.",
    "Weight: That is more than 1000 kg. Please check the number.",
  ]);
  assert.equal(errors({ value: "7201", weight: "", rpe: "" }, plank).length, 1);
  assert.equal(errors({ value: "100001", weight: "20", rpe: "" }, carry).length, 1);
  assert.equal(errors({ value: "8", weight: "1001", rpe: "" }, pullUp).length, 1);
  assert.equal(errors({ value: "-1", weight: "60", rpe: "" }, bench).length, 1);
  assert.equal(validateSetEntry({ reps: "201", weight: "1001", rpe: "" }, bench).length, 2);
}

// A set that needs a weight says so where it is typed.
assert.deepEqual(validateSetEntryValues({ value: "8", weight: "", rpe: "" }, bench), [MISSING_WEIGHT_MESSAGE]);
assert.deepEqual(validateSetEntryValues({ value: "", weight: " ", rpe: "8" }, bench), [MISSING_WEIGHT_MESSAGE]);
assert.deepEqual(validateSetEntry({ reps: "8", weight: "", rpe: "" }, bench), [MISSING_WEIGHT_MESSAGE]);
assert.deepEqual(validateSetEntryValues({ value: "8", weight: "0", rpe: "" }, bench), [], "zero is an answer");
assert.deepEqual(validateSetEntryValues({ value: "", weight: "", rpe: "" }, bench), [], "an empty set can be cleared");
assert.deepEqual(validateSetEntryValues({ value: "8", weight: "", rpe: "" }, pullUp), []);
assert.deepEqual(validateSetEntryValues({ value: "45", weight: "", rpe: "" }, plank), []);

// The question about a big jump.
{
  const jump = (lastWeight, weight) => getWeightJumpNotice({ weight, lastWeight });
  [[60, 62.5], [100, 105], [100, 120], [5, 10], [2, 5], [2, 6], [10, 20], [40, 59], [60, 30], [60, 60]].forEach(([last, next]) =>
    assert.equal(jump(last, next), null, `${last} -> ${next} is quiet`),
  );
  [null, undefined, "", 0, "BW"].forEach((last) => assert.equal(jump(last, 100), null, "nothing to compare with"));
  ["", "BW", "abc"].forEach((next) => assert.equal(jump(60, next), null));
  assert.equal(jump(60, 160), "160 kg is a big jump from 60 kg last time. Is that right?");
  assert.equal(jump(61.25, "612,5"), "612.5 kg is a big jump from 61.25 kg last time. Is that right?");
  assert.ok(jump(2, 20), "a slipped digit on a light dumbbell");
  assert.ok(jump(100, 1000));
}

// Every problem names its place; validateDraft shows the same messages.
{
  const day = { id: "d", type: "training", exercises: [bench, plank] };
  const draft = {
    sessionRpe: "",
    exercises: {
      "pe-bench": {
        sets: [
          { reps: "8", weight: "", rpe: "" },
          { reps: "", weight: "1001", rpe: "11" },
          { reps: "500", weight: "abc", rpe: "8" },
        ],
      },
      "pe-plank": { sets: [{ reps: "", seconds: "", weight: "", rpe: "7" }] },
    },
  };
  const problems = validateDraftDetailed(day, draft);
  assert.deepEqual(
    problems.map(({ code, exerciseId, setIndex, field }) => [code, exerciseId, setIndex, field]),
    [
      ["session_rpe", null, null, "sessionRpe"],
      ["weight_missing", "pe-bench", 0, "weight"],
      ["rpe_missing", "pe-bench", 0, "rpe"],
      ["count_missing", "pe-bench", 1, "reps"],
      ["weight_too_high", "pe-bench", 1, "weight"],
      ["rpe_invalid", "pe-bench", 1, "rpe"],
      ["count_too_high", "pe-bench", 2, "reps"],
      ["weight_invalid", "pe-bench", 2, "weight"],
      ["weight_invalid", "pe-bench", 2, "weight"],
      ["count_missing", "pe-plank", 0, "seconds"],
    ],
  );
  assert.deepEqual(validateDraft(day, draft), problems.map((problem) => problem.message));

  const empty = validateDraftDetailed(day, { sessionRpe: "7", exercises: { "pe-bench": { sets: [] }, "pe-plank": { sets: [] } } });
  assert.deepEqual(empty.map(({ code, exerciseId, setIndex }) => [code, exerciseId, setIndex]), [["no_complete_set", "pe-bench", 0]]);
}

console.log("verify-set-value-limits: ok");
