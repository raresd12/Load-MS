// Built-in plans for beginners and casual lifters (decision LS-4). They are
// NOT seeded at launch: programStorage.installStarterProgramChecked adds the
// chosen one when the person picks it, so existing storage is not touched.
// Every exercise id already exists in the built-in Library (technique notes
// and a video included). Day ids are unique across all programs because next
// plans are keyed by day id (decision new-I). Loads stay null: the person
// picks the first weight, the engine takes over from there.

function move(id, name, sets, reps, options = {}) {
  const [repsMin, repsMax] = reps;
  return {
    id,
    name,
    category: options.category ?? "compound",
    equipment: options.equipment ?? "machine",
    muscleGroup: options.muscleGroup ?? "",
    priority: options.priority ?? "medium",
    progressionType: options.progressionType ?? "hypertrophy",
    sets,
    repsMin,
    repsMax,
    repsLabel: options.repsLabel ?? `${repsMin}-${repsMax}`,
    targetRPE: 8,
    restSeconds: options.rest ?? 90,
    recommendedWeight: null,
  };
}

const TEN_TWELVE = [10, 12];
const TWELVE_FIFTEEN = [12, 15];
const core = { category: "core", progressionType: "core", rest: 60 };

const hackSquat = (sets) => move("hack-squat", "Hack Squat", sets, TEN_TWELVE, { muscleGroup: "Quads", rest: 120 });
const legCurl = (sets) => move("hamstring-curl", "Hamstring Curl", sets, TEN_TWELVE, { category: "isolation", muscleGroup: "Hamstrings" });
const calfRaise = (sets) => move("standing-calf-raise", "Standing Calf Raise", sets, TWELVE_FIFTEEN, { category: "isolation", muscleGroup: "Calves", rest: 60 });
const plank = () => move("plank", "Plank", 2, [20, 40], { ...core, equipment: "bodyweight", muscleGroup: "Core", repsLabel: "20-40 sec" });
const cableCrunch = () => move("cable-crunch", "Cable Crunch", 2, TWELVE_FIFTEEN, { ...core, equipment: "cable", muscleGroup: "Core" });
const chestPress = (sets) => move("machine-chest-press", "Machine Chest Press", sets, TEN_TWELVE, { muscleGroup: "Chest" });
const dumbbellPress = (sets) => move("flat-dumbbell-press", "Flat Dumbbell Press", sets, TEN_TWELVE, { equipment: "dumbbell", muscleGroup: "Chest" });
const inclinePress = (sets) => move("incline-dumbbell-press", "Incline Dumbbell Press", sets, TEN_TWELVE, { equipment: "dumbbell", muscleGroup: "Upper Chest" });
const pulldown = (sets) => move("lat-pulldown", "Lat Pulldown", sets, TEN_TWELVE, { equipment: "cable", muscleGroup: "Back" });
const neutralPulldown = (sets) => move("neutral-grip-lat-pulldown", "Neutral Grip Lat Pulldown", sets, TEN_TWELVE, { equipment: "cable", muscleGroup: "Back" });
const row = (sets) => move("chest-supported-row", "Chest Supported Row", sets, TEN_TWELVE, { muscleGroup: "Upper Back" });
const shoulderPress = (sets) => move("seated-dumbbell-shoulder-press", "Seated Dumbbell Shoulder Press", sets, TEN_TWELVE, { equipment: "dumbbell", muscleGroup: "Shoulders" });
const lateralRaise = (sets) => move("lateral-raises", "Lateral Raises", sets, TWELVE_FIFTEEN, { category: "isolation", equipment: "dumbbell", muscleGroup: "Shoulders", rest: 60 });
const hammerCurl = (sets) => move("hammer-curl", "Hammer Curl", sets, TEN_TWELVE, { category: "isolation", equipment: "dumbbell", muscleGroup: "Biceps", rest: 60 });
const triceps = (sets) => move("rope-overhead-extension", "Rope Overhead Extension", sets, TEN_TWELVE, { category: "isolation", equipment: "cable", muscleGroup: "Triceps", rest: 60 });
const romanianDeadlift = (sets) => move("romanian-deadlift", "Romanian Deadlift", sets, TEN_TWELVE, { equipment: "barbell", muscleGroup: "Hamstrings / Glutes", rest: 120 });

function day(id, name, focus, exercises) {
  return {
    id,
    name,
    focus,
    type: "training",
    warmup: {
      title: "Warm-up",
      items: [
        { id: `${id}-warmup-1`, name: "Easy bike, rower or fast walk", prescription: "5 min", notes: "You should feel warm, not tired.", videoUrl: "" },
        { id: `${id}-warmup-2`, name: "One light practice set", prescription: "10 reps", notes: "Do it before each new exercise, with about half the weight.", videoUrl: "" },
      ],
    },
    exercises,
  };
}

function program(config) {
  return { version: "1.0.0", ...config, cycleOrder: config.days.map((entry) => entry.id) };
}

export const starterPrograms = [
  program({
    id: "default-starter-full-body-2",
    name: "Full Body, 2 days",
    nickname: "Full Body, 2 days",
    daysPerWeek: 2,
    description: "Two whole-body workouts a week. An easy way to start or to come back.",
    goal: "Build strength and the habit",
    days: [
      day("starter2-day-1", "Workout A", "Whole body", [hackSquat(3), chestPress(3), pulldown(3), legCurl(2), shoulderPress(2), plank()]),
      day("starter2-day-2", "Workout B", "Whole body", [hackSquat(3), row(3), dumbbellPress(3), calfRaise(2), lateralRaise(2), cableCrunch()]),
    ],
  }),
  program({
    id: "default-starter-full-body-3",
    name: "Full Body, 3 days",
    nickname: "Full Body, 3 days",
    daysPerWeek: 3,
    description: "Three whole-body workouts a week with a rest day between them.",
    goal: "Build muscle and strength",
    days: [
      day("starter3-day-1", "Workout A", "Whole body", [hackSquat(3), chestPress(3), pulldown(3), legCurl(2), plank()]),
      day("starter3-day-2", "Workout B", "Whole body", [row(3), shoulderPress(3), hackSquat(2), hammerCurl(2), triceps(2), cableCrunch()]),
      day("starter3-day-3", "Workout C", "Whole body", [legCurl(3), inclinePress(3), neutralPulldown(3), calfRaise(2), lateralRaise(2), plank()]),
    ],
  }),
  program({
    id: "default-starter-upper-lower-4",
    name: "Upper and Lower Body, 4 days",
    nickname: "Upper and Lower, 4 days",
    daysPerWeek: 4,
    description: "Two upper-body and two lower-body workouts a week, for people who have trained before.",
    goal: "Build muscle with more work per week",
    days: [
      day("starter4-day-1", "Upper Body A", "Chest, back, arms", [dumbbellPress(3), row(3), shoulderPress(3), pulldown(3), hammerCurl(2), triceps(2)]),
      day("starter4-day-2", "Lower Body A", "Legs and core", [hackSquat(3), romanianDeadlift(3), legCurl(2), calfRaise(3), cableCrunch()]),
      day("starter4-day-3", "Upper Body B", "Chest, back, shoulders", [inclinePress(3), neutralPulldown(3), chestPress(2), row(2), lateralRaise(3), hammerCurl(2)]),
      day("starter4-day-4", "Lower Body B", "Legs and core", [hackSquat(3), legCurl(3), romanianDeadlift(2), calfRaise(3), plank()]),
    ],
  }),
];

export function getStarterProgram(programId) {
  return starterPrograms.find((entry) => entry.id === programId) ?? null;
}
