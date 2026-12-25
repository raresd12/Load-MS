// Starter program files: the checks that keep a wrong, too long or jargon-filled
// plan out of the app, and the conversion into an ordinary program share.
import assert from "node:assert/strict";
import { validateProgramShareStrict } from "../src/lib/programStorage.js";
import {
  collectStarterExerciseErrors,
  collectStarterProgramErrors,
  estimateDayMinutes,
  STARTER_EXERCISES_FORMAT,
  STARTER_PROGRAM_FORMAT,
  starterExerciseToLibraryEntry,
  starterProgramToShare,
} from "../src/lib/starterPrograms.js";

const exerciseIds = new Set(["goblet-squat", "leg-press", "lat-pulldown", "single-arm-row", "plank", "machine-chest-press"]);

function buildExercise(overrides = {}) {
  return {
    exerciseId: "goblet-squat",
    name: "Goblet Squat",
    isNew: true,
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    repsLabel: "",
    perSide: false,
    targetRPE: 7,
    restSeconds: 90,
    progressionType: "hypertrophy",
    loadType: "external",
    weightMode: "kg",
    firstWeightHint: "Pick a dumbbell you could squat with about 15 times.",
    notes: "Sit down between your knees and keep your chest up.",
    swaps: ["leg-press"],
    ...overrides,
  };
}

const pulldown = { exerciseId: "lat-pulldown", name: "Lat Pulldown", swaps: ["machine-chest-press"] };
const row = { exerciseId: "single-arm-row", name: "Single Arm Row", perSide: true, weightMode: "per dumbbell", swaps: ["machine-chest-press"] };
const plank = {
  exerciseId: "plank",
  name: "Plank",
  repsMin: null,
  repsMax: null,
  repsLabel: "20-40 s",
  progressionType: "core",
  loadType: "bodyweight",
  weightMode: "additional load",
  firstWeightHint: "",
  restSeconds: 60,
  swaps: [],
};

function buildDay(overrides = {}) {
  return {
    name: "Day A",
    focus: "Full body",
    warmup: [{ name: "Easy bike or walk", prescription: "5 min", notes: "You should still be able to talk." }],
    exercises: [buildExercise(), buildExercise(pulldown), buildExercise(row), buildExercise(plank)],
    ...overrides,
  };
}

function buildProgram(overrides = {}) {
  return {
    format: STARTER_PROGRAM_FORMAT,
    version: 1,
    id: "first-steps",
    name: "First Steps",
    tagline: "Two simple gym days.",
    whoItsFor: "You are new to the gym.",
    goals: ["start"],
    level: "new",
    place: "gym",
    equipment: ["machines", "dumbbells"],
    daysPerWeek: 1,
    minutesPerWorkout: 40,
    weeks: 8,
    whyItWorks: ["The exercises are easy to learn."],
    sources: [{ title: "A guide", author: "An author", url: "https://example.org/guide", whatITookFromIt: "Start light." }],
    days: [buildDay()],
    ...overrides,
  };
}

const check = (program) => collectStarterProgramErrors(program, { exerciseIds });
const withExercise = (overrides) => buildProgram({ days: [buildDay({ exercises: [buildExercise(overrides), ...buildDay().exercises.slice(1)] })] });

function expectProblem(program, pattern, label) {
  const errors = check(program);
  assert.ok(errors.some((error) => pattern.test(error)), `${label}: expected ${pattern}, got ${JSON.stringify(errors)}`);
}

// Time: 5 min warm-up, then 1 min + sets x (45 s or 90 s one side at a time + rest).
assert.equal(estimateDayMinutes(buildDay()), 37); // 5 + 7.75 + 7.75 + 10 + 6.25
assert.equal(estimateDayMinutes(buildDay({ exercises: [buildExercise()] })), 13);
assert.equal(estimateDayMinutes(buildDay({ exercises: [buildExercise({ perSide: true })] })), 15);
assert.equal(estimateDayMinutes({ warmup: [{ name: "Arm circles", prescription: "10 each way" }], exercises: [] }), 1);
assert.equal(estimateDayMinutes(null), 0);

// A good file has no problems.
assert.deepEqual(check(buildProgram()), []);

// Wrong files are named, never half read.
[null, "text", [], {}, { ...buildProgram(), format: "something-else" }, { ...buildProgram(), version: 2 }].forEach((file) => {
  assert.deepEqual(check(file), ['This is not a "loadms-starter-program" file, version 1.']);
});

expectProblem(buildProgram({ id: "First Steps" }), /program id/, "id");
expectProblem(buildProgram({ name: " " }), /^name is missing/, "name");
expectProblem(buildProgram({ goals: ["lose_weight"] }), /unknown value "lose_weight"/, "goal");
expectProblem(buildProgram({ goals: [] }), /goals is empty/, "no goal");
expectProblem(buildProgram({ level: "pro" }), /Unknown level/, "level");
expectProblem(buildProgram({ place: "beach" }), /Unknown place/, "place");
expectProblem(buildProgram({ daysPerWeek: 3 }), /has 1 days but says 3/, "day count");
expectProblem(buildProgram({ weeks: 52 }), /weeks must be/, "weeks");
expectProblem(buildProgram({ sources: [{ url: "" }] }), /sources has no link/, "sources");
expectProblem(buildProgram({ whyItWorks: [] }), /whyItWorks is empty/, "why");
expectProblem(buildProgram({ minutesPerWorkout: 30 }), /takes about 37 minutes, more than 30/, "too long");
expectProblem(buildProgram({ minutesPerWorkout: 60 }), /takes about 37 minutes, far less than 60/, "too short");
expectProblem(buildProgram({ days: [buildDay({ warmup: [] })] }), /has no warm-up/, "warm-up");
expectProblem(buildProgram({ days: [buildDay({ exercises: [] })] }), /has no exercises/, "empty day");
expectProblem(
  buildProgram({ days: [buildDay({ exercises: [...buildDay().exercises, buildExercise()] })] }),
  /appears twice in the same day/,
  "repeated exercise",
);

[
  [{ exerciseId: "Goblet Squat" }, /invalid id/],
  [{ exerciseId: "made-up-move" }, /no technique file/],
  [{ name: "" }, /has no name/],
  [{ sets: 9 }, /sets must be 1-5/],
  [{ repsMin: 12, repsMax: 8 }, /not a valid range/],
  [{ repsMin: 8.5 }, /not a valid range/],
  [{ repsLabel: "20-40 s" }, /keeps repsMin and repsMax null/],
  [{ repsMin: null, repsMax: null, repsLabel: "a while" }, /timed exercise needs a label/],
  [{ targetRPE: 9 }, /effort must be 5-8/],
  [{ targetRPE: 7.3 }, /effort must be 5-8/],
  [{ targetRPE: "7" }, /effort must be 5-8/],
  [{ restSeconds: 600 }, /rest must be 30-180/],
  [{ progressionType: "power" }, /unknown progressionType/],
  [{ loadType: "heavy" }, /unknown loadType/],
  [{ weightMode: "lb" }, /unknown weightMode/],
  [{ firstWeightHint: "" }, /needs a hint for the first weight/],
  [{ notes: "x".repeat(121) }, /longer than 120/],
  [{ swaps: ["made-up-move"] }, /swap "made-up-move" is not in the Library/],
  [{ swaps: ["lat-pulldown"] }, /already part of the same day/],
  [{ swaps: [] }, /no swap for a busy machine/],
].forEach(([overrides, pattern]) => expectProblem(withExercise(overrides), pattern, JSON.stringify(overrides)));

// At home there is no busy machine, so a plan without swaps is fine.
assert.deepEqual(check({ ...withExercise({ swaps: [] }), place: "home", equipment: ["dumbbells"], days: [buildDay({ exercises: buildDay().exercises.map((exercise) => ({ ...exercise, swaps: [] })) })] }), []);

// Words a beginner does not know, promises, long dashes and emoji stay out of the texts.
expectProblem(buildProgram({ tagline: "Built for hypertrophy." }), /technical word "hypertrophy"/, "jargon");
expectProblem(withExercise({ notes: "Stop at RPE 8." }), /technical word "RPE"/, "RPE in a note");
expectProblem(withExercise({ firstWeightHint: "About half of your 1RM." }), /technical word "1RM"/, "1RM in a hint");
expectProblem(buildProgram({ whyItWorks: ["Lose 5 kg fast."] }), /reads like a promise/, "promise");
expectProblem(buildProgram({ whoItsFor: "You are new \u2014 welcome." }), /long dash or an emoji/, "long dash");
expectProblem(buildProgram({ name: "First Steps \u{1F4AA}" }), /long dash or an emoji/, "emoji");
assert.deepEqual(check(buildProgram({ whoItsFor: "You want a program that fits your week." })), [], "ordinary words are fine");

// Technique of new exercises.
function buildTechnique(overrides = {}) {
  return {
    id: "goblet-squat",
    name: "Goblet Squat",
    category: "compound",
    equipment: "dumbbell",
    mainMuscles: ["quads", "glutes"],
    secondaryMuscles: ["abs"],
    difficulty: "beginner",
    mainCue: "Sit down, chest up, stand tall.",
    setup: ["Hold one dumbbell upright against your chest."],
    howToDoIt: ["Sit down slowly between your knees.", "Push the floor away and stand up."],
    tips: ["Keep the dumbbell close to your body."],
    commonMistakes: ["Heels lifting off the floor."],
    whatYouShouldFeel: ["The front of your thighs working."],
    easier: "Sit down to a chair and stand up again.",
    harder: "Use a heavier dumbbell.",
    safety: ["Stop if you feel sharp pain in your knees."],
    ...overrides,
  };
}

const techniqueFile = (overrides) => ({ format: STARTER_EXERCISES_FORMAT, version: 1, exercises: [buildTechnique(overrides)] });

assert.deepEqual(collectStarterExerciseErrors(techniqueFile()), []);
assert.deepEqual(collectStarterExerciseErrors(techniqueFile({ secondaryMuscles: [] })), []);
assert.deepEqual(collectStarterExerciseErrors({}), ['This is not a "loadms-exercises" file, version 1.']);
assert.deepEqual(collectStarterExerciseErrors({ format: STARTER_EXERCISES_FORMAT, version: 1, exercises: [] }), ["The file has no exercises."]);

[
  [{ id: "Goblet" }, /invalid id/],
  [{ category: "legs" }, /unknown category/],
  [{ equipment: "kettle" }, /unknown equipment/],
  [{ difficulty: "easy" }, /unknown difficulty/],
  [{ mainMuscles: [] }, /mainMuscles is empty/],
  [{ secondaryMuscles: ["legs"] }, /unknown muscle "legs"/],
  [{ setup: [] }, /setup is empty/],
  [{ howToDoIt: ["", "Stand up."] }, /howToDoIt is empty/],
  [{ tips: ["x".repeat(111)] }, /longer than 110/],
  [{ harder: "" }, /harder is missing/],
  [{ easier: "x".repeat(111) }, /easier is longer than 110/],
  [{ safety: ["Avoid failure."] }, /technical word "failure"/],
].forEach(([overrides, pattern]) => {
  const errors = collectStarterExerciseErrors(techniqueFile(overrides));
  assert.ok(errors.some((error) => pattern.test(error)), `${JSON.stringify(overrides)}: ${JSON.stringify(errors)}`);
});

const entry = starterExerciseToLibraryEntry(buildTechnique());
assert.deepEqual(entry.executionTips, ["Keep the dumbbell close to your body."]);
assert.deepEqual(entry.progressionRegression, ["Easier: Sit down to a chair and stand up again.", "Harder: Use a heavier dumbbell."]);
assert.deepEqual(entry.safetyNotes, ["Stop if you feel sharp pain in your knees."]);

// The share envelope passes the app's own strict validator and keeps every value.
const program = buildProgram();
const share = starterProgramToShare(program, {
  exercisesById: new Map([["goblet-squat", buildTechnique()], ["never-used", buildTechnique({ id: "never-used" })]]),
  exportedAt: "2026-12-25T10:00:00.000Z",
});
const checked = validateProgramShareStrict(share);

assert.equal(checked.valid, true, JSON.stringify(checked.errors));
assert.equal(share.program.name, "First Steps");
assert.equal(share.program.cycleWeeks, 8);
assert.equal(share.days[0].warmup.items[0].prescription, "5 min");
assert.deepEqual(share.libraryExercises.map((exercise) => exercise.id), ["goblet-squat"], "only technique the plan uses travels with it");
assert.equal(new Set(share.programExercises.map((exercise) => exercise.id)).size, 4, "every exercise has its own id");
assert.ok(share.programExercises.every((exercise) => exercise.targetWeight === null), "no invented starting weight");

const [squat, , sideRow, hold] = share.programExercises;
assert.deepEqual(squat.targetReps, { min: 8, max: 12, label: "8-12" });
assert.equal(squat.measurement, "reps");
assert.equal(squat.perSide, false);
assert.equal(sideRow.perSide, true);
assert.equal(sideRow.weightMode, "per dumbbell");
assert.deepEqual(hold.targetReps, { min: 20, max: 40, label: "20-40 s" });
assert.equal(hold.measurement, "time");
assert.ok(!JSON.stringify(share).includes("example.org"), "sources stay with the owner");

console.log("Starter program files verified.");
