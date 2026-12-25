import assert from "node:assert/strict";

// What decides an exercise's type, and so whether it gets heavier: the
// movement. Equipment, grip and style words do not. The tables pin the
// built-in programs.

const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
};

const { buildExerciseProfile, classifyExerciseType, generateNextPlan } = await import("../src/lib/progression.js");
const { athleticAestheticBasketballProgram, workoutProgram } = await import("../src/config/workoutProgram.js");
const { getProgramDayViewModels, getPrograms, seedDefaultProgramIfNeeded } = await import("../src/lib/programStorage.js");

const typeOf = (exercise) => classifyExerciseType(exercise).type;

// ---------------------------------------------------------------------------
// Built-in exercises, as written in the configuration
// ---------------------------------------------------------------------------
const CONFIG_TYPES = {
  compound: [
    "bench-press", "weighted-pull-ups", "incline-dumbbell-press", "chest-supported-row", "machine-chest-press",
    "lat-pulldown", "dips", "bulgarian-split-squat", "romanian-deadlift", "hack-squat", "incline-smith-press",
    "flat-dumbbell-press", "neutral-grip-lat-pulldown", "single-arm-row", "weighted-dips", "chin-ups",
    "seated-dumbbell-shoulder-press", "weighted-pull-ups-45deg-chin-ups", "neutral-mag-lat-pulldown", "straight-bar-dips",
    "single-arm-lat-pulldown", "chest-supported-dumbbell-row", "machine-row-chest-supported-row", "chin-ups-45deg-grip",
    "hip-thrust-glute-bridge-machine", "reverse-lunges-walking-lunges",
  ],
  core: [
    "hanging-leg-raise", "cable-crunch", "copenhagen-plank", "decline-sit-ups-cable-abs", "plank", "hollow-body-hold",
  ],
  athletic: [
    "pogo-jumps", "box-jumps", "hang-cleans", "explosive-push-ups", "hang-clean", "explosive-pull-ups-high-pull-ups",
    "low-bar-band-muscle-up-transition-drill", "low-pogo-jumps",
  ],
  isolation: [
    "hamstring-curl", "standing-calf-raise", "tibialis-raises", "pec-deck-machine-fly", "lateral-raises", "rear-delt-fly",
    "ez-bar-curl", "hammer-curl", "overhead-tricep-extension", "heavy-lateral-raises", "preacher-curl",
    "incline-dumbbell-curl", "skull-crushers", "rope-overhead-extension", "seated-lying-hamstring-curl", "dumbbell-curl",
    "rear-delt-fly-reverse-pec-deck", "overhead-rope-triceps-extension",
  ],
};

const expectedTypes = new Map(Object.entries(CONFIG_TYPES).flatMap(([type, ids]) => ids.map((id) => [id, type])));
const configExercises = [workoutProgram, athleticAestheticBasketballProgram].flatMap((program) =>
  program.days.flatMap((day) => day.exercises),
);
assert.deepEqual(new Set(configExercises.map((exercise) => exercise.id)), new Set(expectedTypes.keys()), "every built-in exercise is in the table");
configExercises.forEach((exercise) => assert.equal(typeOf(exercise), expectedTypes.get(exercise.id), exercise.name));

// ---------------------------------------------------------------------------
// The same exercises inside the programs of the app: the program id ("default-
// athletic-...") says nothing about an exercise, so they keep the types above
// and the loaded ones get heavier (decision V1-E1).
// ---------------------------------------------------------------------------
seedDefaultProgramIfNeeded();
const seeded = getPrograms().flatMap((program) => getProgramDayViewModels(program.id).flatMap((day) => day.exercises));
assert.equal(seeded.length, 93);
seeded.forEach((exercise) => {
  const slug = exercise.id.split(":").pop();
  assert.ok(expectedTypes.has(slug), `${slug} is in the table`);
  assert.equal(typeOf(exercise), expectedTypes.get(slug), exercise.id);
  assert.equal(typeOf({ ...exercise, id: `copy-1:exercise-${slug}` }), expectedTypes.get(slug), `copy of ${slug}`);
});

// ---------------------------------------------------------------------------
// Names people write
// ---------------------------------------------------------------------------
const named = (name, extra = {}) => ({ id: "program-1:x", name, loadType: "external", category: "", progressionType: "hypertrophy", ...extra });
const bodyweight = { loadType: "bodyweight" };

for (const [name, type, extra] of [
  ["Stretch-Focused Cable Curl", "isolation"],
  ["Cable Overhead Extension - Stretch Position", "isolation"],
  ["Dumbbell Fly with Stretch", "isolation"],
  ["Stretched Preacher Curl", "isolation"],
  ["Incline Dumbbell Curl", "isolation", { category: "Arms / Biceps / Stretch Curl" }],
  ["Clean-Grip Deadlift", "compound"],
  ["Clean\u2013Grip Deadlift", "compound"],
  ["Clean Grip Front Squat", "compound"],
  ["Front Squat (clean rack)", "compound"],
  ["Box Squat", "compound", { equipment: "plyo box, barbell" }],
  ["Athletic Stance Deadlift", "compound"],
  ["Explosive Bench Press", "compound"],
  ["Bench Press", "compound", { equipment: "ab bench" }],
  // Still what they were.
  ["Hang Clean", "athletic"],
  ["Power Clean", "athletic"],
  ["Clean and Jerk", "athletic"],
  ["Clean & Press", "athletic"],
  ["Box Jump", "athletic", bodyweight],
  ["Jump Squat", "athletic", bodyweight],
  ["Plyo Push-Up", "athletic", bodyweight],
  ["Explosive Push-Ups", "athletic", bodyweight],
  ["Hip Flexor Stretch", "mobility", bodyweight],
  ["Lunge Stretch", "mobility", bodyweight],
  ["Calf Stretch on Step", "mobility", bodyweight],
  ["World's Greatest Stretch", "mobility", bodyweight],
  ["Shoulder Mobility Drill", "mobility"],
  // A stretch stays one with "external", the load type of an exercise that states none.
  ["Kneeling Lunge Stretch", "mobility"],
  ["Deep Squat Stretch", "mobility"],
  ["Lat Stretch on Pull-Up Bar", "mobility"],
  ["Overhead Triceps Extension Stretch", "mobility"],
  ["Standing Calf Raise Stretch", "mobility"],
  ["Lunge Stretch - Left", "mobility"],
  // The same for explosive bodyweight work.
  ["Explosive Push-Ups", "athletic"],
  ["Explosive Pull Up", "athletic"],
  ["Explosive Step-Up", "athletic"],
  // A stretch as part of how a strength movement is done.
  ["Loaded Stretch Fly", "isolation"],
  ["Stretch-Pause Curl", "isolation"],
  ["Calf Raise (deep stretch)", "isolation"],
  ["Full Stretch Lateral Raise", "isolation"],
  ["Cable Curl with Stretch", "isolation"],
  ["Lat Pull Down with Stretch", "compound"],
]) {
  assert.equal(typeOf(named(name, extra)), type, name);
}

// Equipment never changes the type.
for (const equipment of ["", "barbell", "plyo box", "stretch band", "basketball", "ab bench", "mobility stick"]) {
  assert.equal(typeOf(named("Romanian Deadlift", { equipment })), typeOf(named("Romanian Deadlift")), equipment);
}

// ---------------------------------------------------------------------------
// So they get heavier
// ---------------------------------------------------------------------------
for (const [name, extra] of [["Stretch-Focused Cable Curl", { equipment: "cable" }], ["Clean-Grip Deadlift", { equipment: "barbell" }]]) {
  const exercise = {
    ...named(name, extra), id: "x", programExerciseId: "x", programId: "p", dayId: "d",
    sets: 3, repsMin: 8, repsMax: 10, repsLabel: "8-10", targetRPE: 8, recommendedWeight: 40,
  };
  const session = (id, date) => ({
    id, date, programId: "p", dayId: "d",
    plannedExercises: { x: { sets: 3, repsMin: 8, repsMax: 10, repsLabel: "8-10", targetRPE: 8, recommendedWeight: 40 } },
    exercises: { x: { programExerciseId: "x", sets: [1, 2, 3].map(() => ({ reps: 10, weight: 40, rpe: 7 })) } },
  });
  const sessions = [session("s2", "2026-05-08T10:00:00.000Z"), session("s1", "2026-05-01T10:00:00.000Z")];
  const next = generateNextPlan({ id: "d", exercises: [exercise] }, sessions[0], sessions.slice(1)).exercises[0];
  assert.ok(next.recommendedWeight > 40, `${name}: ${next.recommendedWeight} after two full sessions at 40`);
  assert.ok(buildExerciseProfile(exercise).loadIncrementKg > 0);
}

console.log(`Exercise type verification passed (${expectedTypes.size} built-in exercises, ${seeded.length} in the programs).`);
