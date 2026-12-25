// Starter programs: the ready-made plans offered to someone new. They are
// written as one JSON file per program plus files with technique for new
// exercises (docs/starter-programs/prompt-programe.txt holds the format) and
// are checked and converted here into an ordinary program share, so they enter
// the app through the same validated path as any other program. Pure: no
// storage, no network. The content of these files is data, never instructions.

export const STARTER_PROGRAM_FORMAT = "loadms-starter-program";
export const STARTER_EXERCISES_FORMAT = "loadms-exercises";

export const STARTER_GOALS = Object.freeze(["start", "muscle", "strength", "glutes_legs", "back_to_it"]);
export const STARTER_LEVELS = Object.freeze(["new", "some_experience", "regular"]);
export const STARTER_PLACES = Object.freeze(["gym", "home", "anywhere"]);
export const STARTER_EQUIPMENT = Object.freeze([
  "machines",
  "cables",
  "dumbbells",
  "barbell",
  "bench",
  "bands",
  "pull-up bar",
  "none",
]);
export const STARTER_MUSCLES = Object.freeze([
  "chest",
  "front shoulders",
  "side shoulders",
  "rear shoulders",
  "upper back",
  "lats",
  "lower back",
  "biceps",
  "triceps",
  "forearms",
  "abs",
  "obliques",
  "glutes",
  "quads",
  "hamstrings",
  "calves",
  "inner thighs",
]);

const PROGRESSION_TYPES = ["strength", "hypertrophy", "pump", "core"];
const LOAD_TYPES = ["external", "bodyweight", "optionalExternal"];
const WEIGHT_MODES = ["kg", "per dumbbell", "additional load"];
const EXERCISE_CATEGORIES = ["compound", "isolation", "core"];
const EXERCISE_EQUIPMENT = ["barbell", "dumbbell", "cable", "machine", "smith", "bodyweight", "band"];
const EXERCISE_DIFFICULTIES = ["beginner", "intermediate", "advanced"];

// Words a beginner does not know, and claims an ad-funded app must not make.
const JARGON =
  /\b(RPE|RIR|1RM|hypertroph\w*|compound|isolation|volume|tempo|eccentric|concentric|deload|mesocycle|AMRAP|failure|supersets?|split|ROM|posterior chain|activation|PRs?)\b/i;
const PROMISE =
  /\b(guarantee\w*|lose \d+|burn \d+|in just \d+|before and after|cure[sd]?|heal[s]?|melt\w*|shred\w*|transform\w*)\b/i;

const SECONDS_PER_SET = 45;
const SECONDS_TO_SET_UP = 60;
const MAX_MINUTES_UNDER = 10;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TIME_LABEL_PATTERN = /^(\d{1,3})(?:-(\d{1,3}))? s$/;
const MAX_NOTE_CHARS = 120;
const MAX_LINE_CHARS = 110;

function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function isWholeNumber(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function checkList(errors, label, value, allowed) {
  const list = asArray(value);

  if (!list.length) {
    errors.push(`${label} is empty.`);
  }

  list.filter((entry) => !allowed.includes(entry)).forEach((entry) => errors.push(`${label} has the unknown value "${entry}".`));
}

function checkWording(errors, label, value) {
  const text = String(value ?? "");
  const jargon = JARGON.exec(text);
  const promise = PROMISE.exec(text);

  if (jargon) {
    errors.push(`${label} uses the technical word "${jargon[0]}".`);
  }

  if (promise) {
    errors.push(`${label} reads like a promise ("${promise[0]}").`);
  }

  if (/[\u2014\u{1F300}-\u{1FAFF}]/u.test(text)) {
    errors.push(`${label} has a long dash or an emoji.`);
  }
}

/** Minutes one training day takes: warm-up, then per exercise a minute to set up and sets x (45 s, or 90 s for one side at a time, + rest). */
export function estimateDayMinutes(day) {
  const warmup = asArray(day?.warmup).reduce((total, item) => {
    const match = /(\d+(?:\.\d+)?)\s*min/i.exec(String(item?.prescription ?? ""));
    return total + (match ? Number(match[1]) : 1);
  }, 0);
  const work = asArray(day?.exercises).reduce((total, exercise) => {
    const perSet = exercise?.perSide === true ? SECONDS_PER_SET * 2 : SECONDS_PER_SET;
    return total + SECONDS_TO_SET_UP + (Number(exercise?.sets) || 0) * (perSet + (Number(exercise?.restSeconds) || 0));
  }, 0);

  return Math.round(warmup + work / 60);
}

function collectExerciseErrors(exercise, label, { exerciseIds, dayIds, needsSwap }) {
  const errors = [];
  const isTimed = isText(exercise?.repsLabel);

  if (!ID_PATTERN.test(String(exercise?.exerciseId ?? ""))) {
    errors.push(`${label} has an invalid id "${exercise?.exerciseId}".`);
  } else if (!exerciseIds.has(exercise.exerciseId)) {
    errors.push(`${label} is not in the Library and has no technique file.`);
  }

  if (!isText(exercise?.name)) {
    errors.push(`${label} has no name.`);
  }

  if (!isWholeNumber(exercise?.sets, 1, 5)) {
    errors.push(`${label}: sets must be 1-5.`);
  }

  if (isTimed) {
    if (!TIME_LABEL_PATTERN.test(exercise.repsLabel.trim())) {
      errors.push(`${label}: a timed exercise needs a label such as "20-40 s", not "${exercise.repsLabel}".`);
    }

    if (exercise.repsMin !== null || exercise.repsMax !== null) {
      errors.push(`${label}: a timed exercise keeps repsMin and repsMax null.`);
    }
  } else if (
    !isWholeNumber(exercise?.repsMin, 3, 30) ||
    !isWholeNumber(exercise?.repsMax, 3, 30) ||
    exercise.repsMin > exercise.repsMax
  ) {
    errors.push(`${label}: repsMin / repsMax are not a valid range.`);
  }

  if (typeof exercise?.targetRPE !== "number" || exercise.targetRPE < 5 || exercise.targetRPE > 8 || !Number.isInteger(exercise.targetRPE * 2)) {
    errors.push(`${label}: effort must be 5-8 in half steps.`);
  }

  if (!isWholeNumber(exercise?.restSeconds, 30, 180)) {
    errors.push(`${label}: rest must be 30-180 seconds.`);
  }

  if (!PROGRESSION_TYPES.includes(exercise?.progressionType)) {
    errors.push(`${label}: unknown progressionType "${exercise?.progressionType}".`);
  }

  if (!LOAD_TYPES.includes(exercise?.loadType)) {
    errors.push(`${label}: unknown loadType "${exercise?.loadType}".`);
  }

  if (!WEIGHT_MODES.includes(exercise?.weightMode)) {
    errors.push(`${label}: unknown weightMode "${exercise?.weightMode}".`);
  }

  if (exercise?.loadType === "external" && !isText(exercise?.firstWeightHint)) {
    errors.push(`${label}: needs a hint for the first weight.`);
  }

  if (String(exercise?.notes ?? "").length > MAX_NOTE_CHARS) {
    errors.push(`${label}: the note is longer than ${MAX_NOTE_CHARS} characters.`);
  }

  asArray(exercise?.swaps)
    .filter((id) => !exerciseIds.has(id))
    .forEach((id) => errors.push(`${label}: the swap "${id}" is not in the Library and has no technique file.`));

  asArray(exercise?.swaps)
    .filter((id) => dayIds.has(id))
    .forEach((id) => errors.push(`${label}: the swap "${id}" is already part of the same day.`));

  if (needsSwap && exercise?.loadType === "external" && !asArray(exercise?.swaps).length) {
    errors.push(`${label}: has no swap for a busy machine.`);
  }

  checkWording(errors, `${label} note`, exercise?.notes);
  checkWording(errors, `${label} first weight hint`, exercise?.firstWeightHint);

  return errors;
}

/** Every problem of one starter program file, as readable sentences. `exerciseIds`: Set of known exercise ids. */
export function collectStarterProgramErrors(program, { exerciseIds = new Set() } = {}) {
  if (!program || typeof program !== "object" || program.format !== STARTER_PROGRAM_FORMAT || program.version !== 1) {
    return [`This is not a "${STARTER_PROGRAM_FORMAT}" file, version 1.`];
  }

  const errors = [];

  if (!ID_PATTERN.test(String(program.id ?? ""))) {
    errors.push(`The program id "${program.id}" is not valid.`);
  }

  ["name", "tagline", "whoItsFor"].forEach((field) => {
    if (!isText(program[field])) {
      errors.push(`${field} is missing.`);
    }

    checkWording(errors, field, program[field]);
  });

  checkList(errors, "goals", program.goals, STARTER_GOALS);
  checkList(errors, "equipment", program.equipment, STARTER_EQUIPMENT);

  if (!STARTER_LEVELS.includes(program.level)) {
    errors.push(`Unknown level "${program.level}".`);
  }

  if (!STARTER_PLACES.includes(program.place)) {
    errors.push(`Unknown place "${program.place}".`);
  }

  if (!isWholeNumber(program.daysPerWeek, 1, 6)) {
    errors.push("daysPerWeek must be 1-6.");
  }

  if (!isWholeNumber(program.minutesPerWorkout, 15, 90)) {
    errors.push("minutesPerWorkout must be 15-90.");
  }

  if (!isWholeNumber(program.weeks, 4, 16)) {
    errors.push("weeks must be 4-16.");
  }

  if (!asArray(program.whyItWorks).length) {
    errors.push("whyItWorks is empty.");
  }

  asArray(program.whyItWorks).forEach((line, index) => checkWording(errors, `whyItWorks ${index + 1}`, line));

  if (!asArray(program.sources).some((source) => /^https?:\/\//.test(String(source?.url ?? "")))) {
    errors.push("sources has no link.");
  }

  const days = asArray(program.days);

  if (days.length !== program.daysPerWeek) {
    errors.push(`The program has ${days.length} days but says ${program.daysPerWeek} days per week.`);
  }

  days.forEach((day, dayIndex) => {
    const dayLabel = isText(day?.name) ? day.name : `Day ${dayIndex + 1}`;
    const seen = new Set();
    const minutes = estimateDayMinutes(day);
    const dayIds = new Set(asArray(day?.exercises).map((exercise) => exercise?.exerciseId));

    if (!asArray(day?.exercises).length) {
      errors.push(`${dayLabel} has no exercises.`);
    }

    if (!asArray(day?.warmup).length) {
      errors.push(`${dayLabel} has no warm-up.`);
    }

    asArray(day?.warmup).forEach((item) => {
      if (!isText(item?.name) || !isText(item?.prescription)) {
        errors.push(`${dayLabel}: a warm-up item has no name or length.`);
      }

      checkWording(errors, `${dayLabel} warm-up`, `${item?.name ?? ""} ${item?.notes ?? ""}`);
    });

    if (minutes > program.minutesPerWorkout) {
      errors.push(`${dayLabel} takes about ${minutes} minutes, more than ${program.minutesPerWorkout}.`);
    } else if (minutes < program.minutesPerWorkout - MAX_MINUTES_UNDER) {
      errors.push(`${dayLabel} takes about ${minutes} minutes, far less than ${program.minutesPerWorkout}.`);
    }

    asArray(day?.exercises).forEach((exercise, index) => {
      const label = `${dayLabel}, ${isText(exercise?.name) ? exercise.name : `exercise ${index + 1}`}`;

      if (seen.has(exercise?.exerciseId)) {
        errors.push(`${label} appears twice in the same day.`);
      }

      seen.add(exercise?.exerciseId);
      errors.push(...collectExerciseErrors(exercise, label, { exerciseIds, dayIds, needsSwap: program.place === "gym" }));
    });
  });

  return errors;
}

/** Every problem of a technique file for new exercises, as readable sentences. */
export function collectStarterExerciseErrors(file) {
  if (!file || typeof file !== "object" || file.format !== STARTER_EXERCISES_FORMAT || file.version !== 1) {
    return [`This is not a "${STARTER_EXERCISES_FORMAT}" file, version 1.`];
  }

  const errors = [];

  if (!asArray(file.exercises).length) {
    errors.push("The file has no exercises.");
  }

  asArray(file.exercises).forEach((exercise, index) => {
    const label = isText(exercise?.name) ? exercise.name : `Exercise ${index + 1}`;

    if (!ID_PATTERN.test(String(exercise?.id ?? ""))) {
      errors.push(`${label} has an invalid id "${exercise?.id}".`);
    }

    if (!isText(exercise?.name)) {
      errors.push(`${label} has no name.`);
    }

    if (!EXERCISE_CATEGORIES.includes(exercise?.category)) {
      errors.push(`${label}: unknown category "${exercise?.category}".`);
    }

    if (!EXERCISE_EQUIPMENT.includes(exercise?.equipment)) {
      errors.push(`${label}: unknown equipment "${exercise?.equipment}".`);
    }

    if (!EXERCISE_DIFFICULTIES.includes(exercise?.difficulty)) {
      errors.push(`${label}: unknown difficulty "${exercise?.difficulty}".`);
    }

    checkList(errors, `${label}: mainMuscles`, exercise?.mainMuscles, STARTER_MUSCLES);
    asArray(exercise?.secondaryMuscles)
      .filter((muscle) => !STARTER_MUSCLES.includes(muscle))
      .forEach((muscle) => errors.push(`${label}: unknown muscle "${muscle}".`));

    ["setup", "howToDoIt", "tips", "commonMistakes", "whatYouShouldFeel", "safety"].forEach((field) => {
      const lines = asArray(exercise?.[field]);

      if (!lines.length || !lines.every(isText)) {
        errors.push(`${label}: ${field} is empty.`);
      }

      lines.forEach((line) => {
        checkWording(errors, `${label}: ${field}`, line);

        if (String(line).length > MAX_LINE_CHARS) {
          errors.push(`${label}: a line in ${field} is longer than ${MAX_LINE_CHARS} characters.`);
        }
      });
    });

    ["mainCue", "easier", "harder"].forEach((field) => {
      if (!isText(exercise?.[field])) {
        errors.push(`${label}: ${field} is missing.`);
      } else if (exercise[field].length > MAX_LINE_CHARS) {
        errors.push(`${label}: ${field} is longer than ${MAX_LINE_CHARS} characters.`);
      }

      checkWording(errors, `${label}: ${field}`, exercise?.[field]);
    });
  });

  return errors;
}

/** Library entry (the app's own field names) of one technique entry. */
export function starterExerciseToLibraryEntry(exercise) {
  return {
    id: exercise.id,
    name: exercise.name,
    category: exercise.category,
    equipment: exercise.equipment,
    mainMuscles: [...exercise.mainMuscles],
    secondaryMuscles: [...asArray(exercise.secondaryMuscles)],
    difficulty: exercise.difficulty,
    mainCue: exercise.mainCue,
    setup: [...exercise.setup],
    howToDoIt: [...exercise.howToDoIt],
    executionTips: [...exercise.tips],
    commonMistakes: [...exercise.commonMistakes],
    whatYouShouldFeel: [...exercise.whatYouShouldFeel],
    progressionRegression: [`Easier: ${exercise.easier}`, `Harder: ${exercise.harder}`],
    safetyNotes: [...exercise.safety],
  };
}

/**
 * The program share envelope of a checked starter program. `exercisesById`:
 * Map id -> technique entry, used for the exercises the Library may not have.
 */
export function starterProgramToShare(program, { exercisesById = new Map(), exportedAt = new Date().toISOString() } = {}) {
  const programId = `starter-${program.id}`;
  const usedIds = new Set();
  const days = [];
  const sections = [];
  const programExercises = [];

  program.days.forEach((day, dayIndex) => {
    const dayId = `${programId}-day-${dayIndex + 1}`;
    const sectionId = `${dayId}-main`;

    days.push({
      id: dayId,
      programId,
      name: day.name,
      focus: day.focus ?? "",
      orderIndex: dayIndex,
      warmup: {
        title: "Warm-up",
        items: asArray(day.warmup).map((item, itemIndex) => ({
          id: `${dayId}-warmup-${itemIndex + 1}`,
          name: item.name,
          prescription: item.prescription,
          notes: item.notes ?? "",
        })),
      },
    });
    sections.push({ id: sectionId, programId, dayId, name: "Main Work", orderIndex: 0 });

    day.exercises.forEach((exercise, exerciseIndex) => {
      const time = isText(exercise.repsLabel) ? TIME_LABEL_PATTERN.exec(exercise.repsLabel.trim()) : null;
      const min = time ? Number(time[1]) : exercise.repsMin;
      const max = time ? Number(time[2] ?? time[1]) : exercise.repsMax;
      const range = min === max ? String(min) : `${min}-${max}`;

      usedIds.add(exercise.exerciseId);
      programExercises.push({
        id: `${dayId}-${exercise.exerciseId}`,
        programId,
        dayId,
        sectionId,
        exerciseId: exercise.exerciseId,
        orderIndex: exerciseIndex,
        type: exercise.progressionType,
        targetSets: exercise.sets,
        targetReps: { min, max, label: time ? `${range} s` : range },
        targetRPE: exercise.targetRPE,
        restTime: exercise.restSeconds,
        targetWeight: null,
        loadType: exercise.loadType,
        weightMode: exercise.weightMode,
        measurement: time ? "time" : "reps",
        perSide: exercise.perSide === true,
        notes: exercise.notes ?? "",
      });
    });
  });

  return {
    app: "rpe-workout-tracker",
    type: "rpe-tracker-program-share",
    schemaVersion: 1,
    exportedAt,
    program: {
      name: program.name,
      nickname: "",
      description: program.tagline,
      goal: program.whoItsFor,
      cycleWeeks: program.weeks,
    },
    days,
    sections,
    programExercises,
    libraryExercises: [...usedIds]
      .filter((id) => exercisesById.has(id))
      .map((id) => starterExerciseToLibraryEntry(exercisesById.get(id))),
  };
}
