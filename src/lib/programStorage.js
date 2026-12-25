import {
  athleticAestheticBasketballProgram,
  workoutProgram,
} from "../config/workoutProgram.js";
import { getStarterProgram, starterPrograms } from "../config/starterPrograms.js";
import { exerciseLibraryContentBatches } from "../data/exerciseLibraryContent.js";
import { isEmptyLibraryValue, isLegacyLibraryText, normalizeLibraryValue } from "./libraryDefaults.js";
import {
  readStorage,
  readStorageResult,
  STORAGE_KEYS,
  writeStorage,
  writeStorageBatch,
} from "./storage.js";
// programDraft.js imports helpers from this module and this module imports the
// draft validator/normalizer: every cross-module use sits inside a function
// body, so the circular import is safe (no top-level access to live bindings).
import {
  comparableTargetReps,
  normalizeDraftLibraryEntry,
  normalizeProgramDraft,
  validateProgramDraft,
} from "./programDraft.js";
// Phase H5: measurement profile (H5-1), profile overrides (H5-3), hold /
// manual overrides (H5-6) and the deload state (H5-7).
import { getMeasurementProfile, inferMeasurementFromLabel, isValidMeasurement, MEASUREMENTS } from "./measurement.js";
import {
  consumeOverrideSessions,
  findOverrideRecord,
  isOverrideActive,
  removeOverrideRecords,
} from "./overrides.js";
import {
  isDeloadActive,
  PROFILE_PRIORITIES,
  PROGRAM_AGGRESSIONS,
  PROGRESSION_MODES,
  getProgressionModeMeasurement,
} from "./progression.js";

export const PROGRAM_STORAGE_VERSION = 1;

// Upper bound for a program target's set count. Shared by the target editor,
// updateProgramExerciseTargetChecked and the strict share validator so that a
// program that is valid inside the app always round-trips through share/import.
export const MAX_TARGET_SETS = 30;
export const DEFAULT_PROGRAM_ID = "default-athletic-bodybuilding-rpe";
export const ATHLETIC_AESTHETIC_BASKETBALL_PROGRAM_ID =
  "default-athletic-aesthetic-basketball";

// Note used by seeded / freshly duplicated progression records. App.jsx treats a
// progression with this note (and no sourcePlanGeneratedAt) as "not earned".
export const BASE_RECOMMENDATION_NOTE = "Base program prescription.";

// Measurement profile of a program exercise (decision H2-2). Persisted on the
// ProgramExercise by the H2 draft writers; legacy records fall back to the
// built-in config / Library equipment derivation.
export const LOAD_TYPES = Object.freeze(["external", "bodyweight", "optionalExternal"]);
export const WEIGHT_MODES = Object.freeze(["kg", "per dumbbell", "additional load"]);
export const DEFAULT_LOAD_TYPE = "external";
export const DEFAULT_WEIGHT_MODE = "kg";

// Profile overrides (decision H5-3): optional per program exercise; every
// field optional. Ranges checked by collectProgramExerciseProfileErrors.
export const PROFILE_OVERRIDE_FIELDS = Object.freeze([
  "progressionMode",
  "incrementKg",
  "roundToKg",
  "rpeMaxForLoadIncrease",
  "priority",
  "canIncreaseLoad",
]);
export const PROFILE_OVERRIDE_RANGES = Object.freeze({
  incrementKg: Object.freeze({ min: 0.25, max: 20 }),
  roundToKg: Object.freeze({ min: 0.25, max: 10 }),
  rpeMaxForLoadIncrease: Object.freeze({ min: 5, max: 10 }),
});
export const MAX_CYCLE_WEEKS = 52;

// Saved program drafts (decision H2-3). storage.js may register the same key
// under STORAGE_KEYS.programDrafts later; until then the literal is used.
export const PROGRAM_DRAFTS_STORAGE_KEY =
  STORAGE_KEYS.programDrafts ?? "rpe-tracker.program-drafts.v1";
export const MAX_STORED_PROGRAM_DRAFTS = 5;
// A draft is structured text (names, targets, notes). Anything larger is not
// a draft but an uploaded source, which must never be stored (H2-3).
export const MAX_STORED_PROGRAM_DRAFT_BYTES = 256 * 1024;

function nowIso() {
  return new Date().toISOString();
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asCleanArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function byOrderIndex(left, right) {
  return (left.orderIndex ?? 0) - (right.orderIndex ?? 0);
}

function mergeById(existingItems, seedItems) {
  const merged = [...asArray(existingItems)];
  const existingIds = new Set(merged.map((item) => item.id));

  seedItems.forEach((item) => {
    if (!existingIds.has(item.id)) {
      merged.push(item);
      existingIds.add(item.id);
    }
  });

  return merged;
}

function uniqueById(items) {
  const seen = new Set();

  return asArray(items).filter((item) => {
    const id = item?.id;

    if (id === undefined || id === null || seen.has(id)) {
      return false;
    }

    seen.add(id);
    return true;
  });
}

function makeSectionId(programId, dayId) {
  return `${programId}:${dayId}:main`;
}

function makeProgramExerciseId(programId, dayId, exerciseId) {
  return `${programId}:${dayId}:${exerciseId}`;
}

function makeBaselineId(programExerciseId) {
  return `baseline:${programExerciseId}`;
}

function makeProgressionId(programExerciseId) {
  return `progression:${programExerciseId}`;
}

function makeCopyId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function splitMuscles(muscleGroup) {
  return String(muscleGroup ?? "")
    .split("/")
    .map((muscle) => muscle.trim())
    .filter(Boolean);
}

function shouldFillLibraryField(currentValue, seededValue) {
  return (
    isEmptyLibraryValue(currentValue) ||
    normalizeLibraryValue(currentValue) === normalizeLibraryValue(seededValue)
  );
}

function normalizeExerciseLibraryContent(content) {
  return {
    name: content.exercise_name,
    category: content.category,
    mainMuscles: asCleanArray(content.main_muscles),
    secondaryMuscles: asCleanArray(content.secondary_muscles),
    equipment: content.equipment,
    difficulty: content.difficulty,
    goalTags: asCleanArray(content.goal_tags),
    setup: content.setup,
    mainCue: content.main_cue,
    howToDoIt: content.how_to_do_it,
    executionTips: content.execution_tips,
    commonMistakes: content.common_mistakes,
    whatYouShouldFeel: content.what_you_should_feel,
    whyItsThere: content.why_its_there,
    progressionRegression: content.progression_regression,
    safetyNotes: content.safety_notes,
    video_url: content.video_url,
  };
}

function getExerciseLibraryContentById() {
  return exerciseLibraryContentBatches.reduce((contentById, batch) => {
    Object.entries(batch).forEach(([exerciseId, content]) => {
      contentById.set(exerciseId, normalizeExerciseLibraryContent(content));
    });

    return contentById;
  }, new Map());
}

function createTargetReps(exercise) {
  return {
    min: exercise.repsMin,
    max: exercise.repsMax,
    label: exercise.repsLabel,
  };
}

function createLibraryExercise(exercise) {
  const mainMuscles = splitMuscles(exercise.muscleGroup);

  return {
    id: exercise.id,
    name: exercise.name,
    category: exercise.category,
    mainMuscles,
    secondaryMuscles: [],
    equipment: exercise.equipment,
    difficulty: "intermediate",
    goalTags: [exercise.progressionType, exercise.category, exercise.priority].filter(Boolean),
    setup: "",
    mainCue: "",
    howToDoIt: "",
    executionTips: [],
    commonMistakes: [],
    whatYouShouldFeel: mainMuscles.join(", "),
    whyItsThere: "",
    progressionRegression: "",
    safetyNotes: "",
    videoUrl: "",
    video_url: "",
  };
}

function getLegacyExerciseConfig(exerciseId) {
  for (const program of [workoutProgram, athleticAestheticBasketballProgram]) {
    for (const day of program.days) {
      const exercise = day.exercises.find((entry) => entry.id === exerciseId);
      if (exercise) {
        return exercise;
      }
    }
  }

  return null;
}

function getLegacyDayConfig(dayId) {
  for (const program of [workoutProgram, athleticAestheticBasketballProgram]) {
    const day = program.days.find((entry) => entry.id === dayId);
    if (day) {
      return day;
    }
  }

  return null;
}

/**
 * Built-in (config) prescription of a default-program exercise id, or null.
 * Read-only: used to derive the measurement profile of legacy records.
 */
export function getBuiltInExerciseConfig(exerciseId) {
  return getLegacyExerciseConfig(exerciseId);
}

export function isValidLoadType(value) {
  return LOAD_TYPES.includes(value);
}

export function isValidWeightMode(value) {
  return WEIGHT_MODES.includes(value);
}

/**
 * Decision H2-2. The measurement profile of a program exercise:
 * { loadType, weightMode, persisted }. A persisted, valid
 * programExercise.loadType / weightMode wins; otherwise the profile is derived
 * exactly as before H2 (built-in config, then Library equipment, then the
 * defaults), so legacy programs keep their view models unchanged.
 * `libraryExercise` may be passed to avoid a storage read.
 */
export function resolveProgramExerciseLoadProfile(programExercise, libraryExercise) {
  const exerciseId = programExercise?.exerciseId;
  const legacyExercise = exerciseId ? getLegacyExerciseConfig(exerciseId) : null;
  const library =
    libraryExercise === undefined && exerciseId ? getExerciseById(exerciseId) : libraryExercise;
  const persistedLoadType = isValidLoadType(programExercise?.loadType) ? programExercise.loadType : null;
  const persistedWeightMode = isValidWeightMode(programExercise?.weightMode)
    ? programExercise.weightMode
    : null;

  return {
    loadType:
      persistedLoadType ??
      legacyExercise?.loadType ??
      (library?.equipment === "bodyweight" ? "bodyweight" : DEFAULT_LOAD_TYPE),
    weightMode: persistedWeightMode ?? legacyExercise?.weightMode ?? DEFAULT_WEIGHT_MODE,
    persisted: Boolean(persistedLoadType || persistedWeightMode),
  };
}

function getRepsLabel(targetReps = {}) {
  if (targetReps.label) {
    return targetReps.label;
  }

  if (targetReps.min !== null && targetReps.min !== undefined && targetReps.max !== null && targetReps.max !== undefined) {
    return targetReps.min === targetReps.max
      ? String(targetReps.min)
      : `${targetReps.min}-${targetReps.max}`;
  }

  return "custom";
}

function normalizeWarmupItem(item, index) {
  if (!item || typeof item !== "object") {
    return null;
  }

  const name = String(item.name ?? "").trim();
  const prescription = String(item.prescription ?? "").trim();
  const notes = String(item.notes ?? "").trim();
  const videoUrl = String(item.videoUrl ?? item.video_url ?? "").trim();

  if (!name && !prescription) {
    return null;
  }

  return {
    id: String(item.id ?? `warmup-${index + 1}`).trim() || `warmup-${index + 1}`,
    name,
    prescription,
    notes,
    videoUrl,
  };
}

export function normalizeWarmup(warmup) {
  if (!warmup || typeof warmup !== "object") {
    return null;
  }

  const items = asArray(warmup.items)
    .map((item, index) => normalizeWarmupItem(item, index))
    .filter(Boolean);

  if (!items.length) {
    return null;
  }

  return {
    title: String(warmup.title ?? "").trim() || "Warm-up & Activation",
    items,
  };
}

function buildProgramSeedFromConfig(programConfig, options, createdAt = nowIso()) {
  const program = {
    id: options.programId,
    name: programConfig.name,
    nickname: options.nickname ?? programConfig.nickname ?? "",
    description: options.description ?? programConfig.description ?? "",
    goal: options.goal ?? programConfig.goal ?? "",
    isDefault: Boolean(options.isDefault),
    isArchived: false,
    createdAt,
    updatedAt: createdAt,
  };
  const days = [];
  const sections = [];
  const libraryExercises = [];
  const programExercises = [];
  const baselines = [];
  const progressions = [];
  const seenExerciseIds = new Set();

  programConfig.days.forEach((day, dayIndex) => {
    const programDay = {
      id: day.id,
      programId: program.id,
      name: day.name,
      focus: day.focus,
      orderIndex: dayIndex,
    };
    const warmup = normalizeWarmup(day.warmup);

    if (warmup) {
      programDay.warmup = warmup;
    }

    if (day.isOptional) {
      programDay.isOptional = true;
    }

    if (day.notes) {
      programDay.notes = day.notes;
    }

    const section = {
      id: makeSectionId(program.id, day.id),
      programId: program.id,
      dayId: day.id,
      name: day.type === "recovery" ? "Recovery" : "Main Work",
      orderIndex: 0,
    };

    days.push(programDay);
    sections.push(section);

    day.exercises.forEach((exercise, exerciseIndex) => {
      const programExerciseId = makeProgramExerciseId(program.id, day.id, exercise.id);
      const targetReps = createTargetReps(exercise);

      if (!seenExerciseIds.has(exercise.id)) {
        libraryExercises.push(createLibraryExercise(exercise));
        seenExerciseIds.add(exercise.id);
      }

      programExercises.push({
        id: programExerciseId,
        programId: program.id,
        dayId: day.id,
        sectionId: section.id,
        exerciseId: exercise.id,
        orderIndex: exerciseIndex,
        targetSets: exercise.sets,
        targetReps,
        targetWeight: exercise.recommendedWeight,
        targetRPE: exercise.targetRPE,
        restTime: exercise.restSeconds,
        notes: exercise.notes ?? "",
        type: exercise.progressionType,
        isOptional: Boolean(exercise.isOptional),
      });

      baselines.push({
        id: makeBaselineId(programExerciseId),
        programId: program.id,
        programExerciseId,
        startingWeight: exercise.recommendedWeight,
        startingReps: targetReps,
        startingSets: exercise.sets,
        startingRPE: exercise.targetRPE,
        restTime: exercise.restSeconds,
        createdAt,
      });

      progressions.push({
        id: makeProgressionId(programExerciseId),
        programId: program.id,
        programExerciseId,
        lastRecommendedWeight: exercise.recommendedWeight,
        lastRecommendedReps: targetReps,
        lastRecommendedSets: exercise.sets,
        lastTargetRPE: exercise.targetRPE,
        recommendationNote: BASE_RECOMMENDATION_NOTE,
        updatedAt: createdAt,
      });
    });
  });

  const programState = {
    programId: program.id,
    lastCompletedDayId: null,
    nextRecommendedDayId: getFirstScheduledDayId(
      programConfig.days,
      programConfig.cycleOrder[0] ?? programConfig.days[0]?.id ?? null,
    ),
    currentWeek: 1,
    currentCycle: 1,
    lastWorkoutDate: null,
    updatedAt: createdAt,
  };

  return {
    program,
    days,
    sections,
    libraryExercises,
    programExercises,
    baselines,
    programState,
    progressions,
  };
}

function buildDefaultProgramSeed(createdAt = nowIso()) {
  return buildProgramSeedFromConfig(
    workoutProgram,
    {
      programId: DEFAULT_PROGRAM_ID,
      nickname: "Athletic Program",
      description: "Default preloaded athletic bodybuilding program.",
      goal: "Athletic bodybuilding with RPE-based progression",
      isDefault: true,
    },
    createdAt,
  );
}

function buildAthleticAestheticBasketballProgramSeed(createdAt = nowIso()) {
  return buildProgramSeedFromConfig(
    athleticAestheticBasketballProgram,
    {
      programId: ATHLETIC_AESTHETIC_BASKETBALL_PROGRAM_ID,
      nickname: athleticAestheticBasketballProgram.nickname ?? "Athletic Aesthetic",
      description: athleticAestheticBasketballProgram.description,
      goal: athleticAestheticBasketballProgram.goal,
      isDefault: true,
    },
    createdAt,
  );
}

// Every key the seed merges into. When any of them holds unreadable JSON the
// seed must not run: readStorage returns the empty fallback for a corrupt key,
// which would look like a fresh install and the seed would write over the
// user's data (decision new-G: the fallback is never written back).
const SEED_STORAGE_KEYS = [
  STORAGE_KEYS.programs,
  STORAGE_KEYS.activeProgramId,
  STORAGE_KEYS.programStorageMeta,
  STORAGE_KEYS.programDays,
  STORAGE_KEYS.programSections,
  STORAGE_KEYS.exerciseLibrary,
  STORAGE_KEYS.programExercises,
  STORAGE_KEYS.baselines,
  STORAGE_KEYS.programProgressions,
  STORAGE_KEYS.programStates,
];

function getCorruptSeedStorageKeys() {
  return SEED_STORAGE_KEYS.filter((key) => readStorageResult(key, null).corrupt);
}

function getProgramStates() {
  return asArray(readStorage(STORAGE_KEYS.programStates, []));
}

function writeProgramStates(states) {
  return writeStorage(STORAGE_KEYS.programStates, asArray(states));
}

function getBaselines() {
  return asArray(readStorage(STORAGE_KEYS.baselines, []));
}

function getProgramProgressions() {
  return asArray(readStorage(STORAGE_KEYS.programProgressions, []));
}

function getProgramOverrides() {
  return asArray(readStorage(STORAGE_KEYS.programOverrides, [])).filter(
    (record) => record && typeof record === "object",
  );
}

function getProgramDisplayNickname(program) {
  if (program?.nickname) {
    return program.nickname;
  }

  if (
    program?.id === ATHLETIC_AESTHETIC_BASKETBALL_PROGRAM_ID ||
    program?.name === athleticAestheticBasketballProgram.name ||
    String(program?.name ?? "").includes("Athletic Aesthetic Basketball")
  ) {
    return "Athletic Aesthetic";
  }

  if (
    program?.id === DEFAULT_PROGRAM_ID ||
    program?.name === workoutProgram.name ||
    String(program?.name ?? "").includes("Athletic Bodybuilding")
  ) {
    return "Athletic Program";
  }

  if (program?.isDefault) {
    return program?.name ?? "Default Program";
  }

  return program?.name ?? "Program";
}

// Library technique content (src/data/exerciseLibraryContent.js) is filled
// into Library entries in memory; the caller decides when to write. Pure.
// Returns { exerciseLibrary, changed }.
function applyExerciseLibraryContent(exerciseLibrary, seedLibraryExercises) {
  const contentById = getExerciseLibraryContentById();
  const currentLibrary = asArray(exerciseLibrary);

  if (!contentById.size) {
    return { exerciseLibrary: currentLibrary, changed: false };
  }

  const seedById = new Map(asArray(seedLibraryExercises).map((exercise) => [exercise.id, exercise]));
  let changed = false;

  const nextExerciseLibrary = currentLibrary.map((exercise) => {
    const content = contentById.get(exercise.id);

    if (!content) {
      return exercise;
    }

    const seededExercise =
      seedById.get(exercise.id) ??
      (getLegacyExerciseConfig(exercise.id)
        ? createLibraryExercise(getLegacyExerciseConfig(exercise.id))
        : {});
    const nextExercise = { ...exercise };

    [
      "name",
      "category",
      "mainMuscles",
      "secondaryMuscles",
      "equipment",
      "difficulty",
      "goalTags",
      "setup",
      "mainCue",
      "howToDoIt",
      "executionTips",
      "commonMistakes",
      "whatYouShouldFeel",
      "whyItsThere",
      "progressionRegression",
      "safetyNotes",
    ].forEach((field) => {
      const contentValue = content[field];

      if (
        !isEmptyLibraryValue(contentValue) &&
        (shouldFillLibraryField(nextExercise[field], seededExercise[field]) ||
          isLegacyLibraryText(exercise.id, field, nextExercise[field]))
      ) {
        nextExercise[field] = contentValue;
      }
    });

    if (
      !isEmptyLibraryValue(content.video_url) &&
      isEmptyLibraryValue(nextExercise.video_url) &&
      isEmptyLibraryValue(nextExercise.videoUrl)
    ) {
      nextExercise.video_url = content.video_url;
    }

    if (
      normalizeLibraryValue(nextExercise) !== normalizeLibraryValue(exercise) ||
      JSON.stringify(nextExercise) !== JSON.stringify(exercise)
    ) {
      changed = true;
    }

    return nextExercise;
  });

  return { exerciseLibrary: nextExerciseLibrary, changed };
}

// Default-program days that predate the warm-up field get the config warm-up.
// Pure. Returns { programDays, changed }.
function applyDefaultProgramWarmups(programDays) {
  const sourceWarmupsByDayId = new Map(
    workoutProgram.days
      .map((day) => [day.id, normalizeWarmup(day.warmup)])
      .filter(([, warmup]) => warmup),
  );
  const currentDays = asArray(programDays);

  if (!sourceWarmupsByDayId.size) {
    return { programDays: currentDays, changed: false };
  }

  let changed = false;
  const nextProgramDays = currentDays.map((day) => {
    if (
      day.programId !== DEFAULT_PROGRAM_ID ||
      Object.prototype.hasOwnProperty.call(day, "warmup")
    ) {
      return day;
    }

    const sourceWarmup = sourceWarmupsByDayId.get(day.id);

    if (!sourceWarmup) {
      return day;
    }

    changed = true;
    return {
      ...day,
      warmup: sourceWarmup,
    };
  });

  return { programDays: nextProgramDays, changed };
}

// The seed works on an in-memory copy of every program storage collection and
// writes the changed keys in ONE batch (fix round 2: a failed write mid-seed
// used to leave programs without days/exercises for good).
const SEED_STATE_FIELDS = Object.freeze({
  programs: STORAGE_KEYS.programs,
  programDays: STORAGE_KEYS.programDays,
  programSections: STORAGE_KEYS.programSections,
  exerciseLibrary: STORAGE_KEYS.exerciseLibrary,
  programExercises: STORAGE_KEYS.programExercises,
  baselines: STORAGE_KEYS.baselines,
  programProgressions: STORAGE_KEYS.programProgressions,
  programStates: STORAGE_KEYS.programStates,
});

function readSeedState() {
  return Object.fromEntries(
    Object.entries(SEED_STATE_FIELDS).map(([field, key]) => [field, asArray(readStorage(key, []))]),
  );
}

function mergeSeedCollection(state, changedFields, field, seedItems) {
  const merged = mergeById(state[field], seedItems);

  if (merged.length !== state[field].length) {
    state[field] = merged;
    changedFields.add(field);
  }
}

/**
 * Adds whatever of a default program's seed is missing: the program itself,
 * and its days / sections / library entries / program exercises / baselines /
 * state. Add-only by id, so user data is never replaced. Progression records
 * are only seeded together with the program (an existing program's
 * progressions are earned from sessions, or deliberately deleted).
 * Returns true when the program record itself was added.
 */
function applyProgramSeed(state, changedFields, seed) {
  const programMissing = !state.programs.some((program) => program.id === seed.program.id);

  if (programMissing) {
    mergeSeedCollection(state, changedFields, "programs", [seed.program]);
  }

  mergeSeedCollection(state, changedFields, "programDays", seed.days);
  mergeSeedCollection(state, changedFields, "programSections", seed.sections);
  mergeSeedCollection(state, changedFields, "exerciseLibrary", seed.libraryExercises);
  mergeSeedCollection(state, changedFields, "programExercises", seed.programExercises);
  mergeSeedCollection(state, changedFields, "baselines", seed.baselines);

  if (programMissing) {
    mergeSeedCollection(state, changedFields, "programProgressions", seed.progressions);
  }

  mergeSeedCollection(state, changedFields, "programStates", [seed.programState]);

  return programMissing;
}

/**
 * One Library record as the next app start would leave it: built-in notes that
 * are missing or still an old built-in text become the current ones, anything
 * the user wrote stays. The sync compares records this way, so a default from
 * an older version still counts as a default (decision V1-L1). Pure.
 */
export function fillBuiltInLibraryTexts(exercise) {
  return applyExerciseLibraryContent([exercise], []).exerciseLibrary[0];
}

function applySeedLibraryContent(state, changedFields, seedLibraryExercises) {
  const merged = applyExerciseLibraryContent(state.exerciseLibrary, seedLibraryExercises);

  if (merged.changed) {
    state.exerciseLibrary = merged.exerciseLibrary;
    changedFields.add("exerciseLibrary");
  }
}

function buildSeedEntries(state, changedFields) {
  return [...changedFields].map((field) => ({
    key: SEED_STATE_FIELDS[field],
    value: state[field],
  }));
}

/**
 * The records a fresh install seeds, as { collectionName: list }, built with
 * one fixed time (decision H6-38). Pure: reads and writes no storage. The
 * sync uses it to tell an untouched default record from an edited one; the
 * seed's only device-specific fields are the top-level createdAt / updatedAt.
 */
export function buildDefaultSeedCollections(createdAt = "1970-01-01T00:00:00.000Z") {
  const state = Object.fromEntries(Object.keys(SEED_STATE_FIELDS).map((field) => [field, []]));
  const changedFields = new Set();
  const seed = buildDefaultProgramSeed(createdAt);
  const basketballSeed = buildAthleticAestheticBasketballProgramSeed(createdAt);

  applyProgramSeed(state, changedFields, seed);
  applyProgramSeed(state, changedFields, basketballSeed);
  applySeedLibraryContent(state, changedFields, [...seed.libraryExercises, ...basketballSeed.libraryExercises]);

  return state;
}

function buildStarterProgramSeed(starter, createdAt = nowIso()) {
  return buildProgramSeedFromConfig(starter, { programId: starter.id, isDefault: true }, createdAt);
}

/**
 * The records installStarterProgramChecked writes for every starter plan, as
 * { collectionName: list }, with one fixed time (decision LS-4). Pure, for the
 * sync's default comparison (H6-38), like buildDefaultSeedCollections.
 */
export function buildStarterSeedCollections(createdAt = "1970-01-01T00:00:00.000Z") {
  const state = Object.fromEntries(Object.keys(SEED_STATE_FIELDS).map((field) => [field, []]));
  starterPrograms.forEach((starter) => {
    applyProgramSeed(state, new Set(), { ...buildStarterProgramSeed(starter, createdAt), libraryExercises: [] });
  });
  return state;
}

/**
 * Decision LS-4: adds a starter plan (add-only by id, so a plan that is
 * already there keeps its earned progress) and makes it active, in one
 * checked batch. Returns { ok: true, programId } or { ok: false, error, code }.
 */
export function installStarterProgramChecked(programId) {
  const starter = getStarterProgram(programId);

  if (!starter) {
    return { ok: false, error: "Program not found.", programId: null };
  }

  if (getCorruptSeedStorageKeys().length) {
    return { ok: false, error: "Some saved data could not be read, so the plan was not added.", programId: null };
  }

  const state = readSeedState();
  const changedFields = new Set();
  const seed = buildStarterProgramSeed(starter);
  applyProgramSeed(state, changedFields, seed);
  applySeedLibraryContent(state, changedFields, seed.libraryExercises);

  const writeResult = writeStorageBatch([
    ...buildSeedEntries(state, changedFields),
    { key: STORAGE_KEYS.activeProgramId, value: starter.id },
  ]);

  return writeResult.ok
    ? { ok: true, programId: starter.id }
    : { ok: false, error: writeResult.error, code: writeResult.code, programId: null };
}

function resolveActiveProgramIdInMemory(programs) {
  const storedRead = readStorageResult(STORAGE_KEYS.activeProgramId, null);
  const activeProgram = programs.find(
    (program) => program.id === storedRead.value && !program.isArchived,
  );

  if (activeProgram) {
    return { activeProgramId: activeProgram.id, changed: false };
  }

  const fallbackProgram =
    programs.find((program) => program.isDefault && !program.isArchived) ??
    programs.find((program) => !program.isArchived) ??
    programs[0] ??
    null;

  return {
    activeProgramId: fallbackProgram?.id ?? null,
    changed: Boolean(fallbackProgram) && !storedRead.corrupt,
  };
}

/**
 * Seeds the default programs into fresh storage and backfills older storage,
 * all in one checked batch. Returns { seeded, activeProgramId }, or
 * { seeded: false, error, code, failedKey, activeProgramId } when the batch
 * failed (nothing was written), or, when a program storage key holds
 * unreadable JSON, { seeded: false, blocked: true, corruptKeys, activeProgramId }
 * without writing anything: the fallback of a corrupt key is never written
 * back (decision new-G), so the user's data can be recovered from the key
 * itself or its `.corrupt-<n>` copy.
 */
export function seedDefaultProgramIfNeeded() {
  const seedTime = nowIso();
  const corruptKeys = getCorruptSeedStorageKeys();

  if (corruptKeys.length) {
    return {
      seeded: false,
      blocked: true,
      corruptKeys,
      activeProgramId: getActiveProgramId(),
    };
  }

  const state = readSeedState();
  const changedFields = new Set();
  const seed = buildDefaultProgramSeed(seedTime);
  const basketballSeed = buildAthleticAestheticBasketballProgramSeed(seedTime);
  const isFreshInstall = !state.programs.length;

  if (!isFreshInstall) {
    // Older storage: the default nickname and the config warm-ups are filled in.
    let didBackfillDefaultNickname = false;
    const nextPrograms = state.programs.map((program) => {
      if (program.id === DEFAULT_PROGRAM_ID && !program.nickname) {
        didBackfillDefaultNickname = true;
        return { ...program, nickname: "Athletic Program", updatedAt: program.updatedAt ?? seedTime };
      }

      return program;
    });

    if (didBackfillDefaultNickname) {
      state.programs = nextPrograms;
      changedFields.add("programs");
    }

    const warmups = applyDefaultProgramWarmups(state.programDays);

    if (warmups.changed) {
      state.programDays = warmups.programDays;
      changedFields.add("programDays");
    }
  }

  applyProgramSeed(state, changedFields, seed);
  applyProgramSeed(state, changedFields, basketballSeed);
  applySeedLibraryContent(state, changedFields, [
    ...seed.libraryExercises,
    ...basketballSeed.libraryExercises,
  ]);

  const entries = buildSeedEntries(state, changedFields);
  const active = resolveActiveProgramIdInMemory(state.programs);

  if (active.changed) {
    entries.push({ key: STORAGE_KEYS.activeProgramId, value: active.activeProgramId });
  }

  const existingMeta = readStorage(STORAGE_KEYS.programStorageMeta, null);
  const meta = {
    schemaVersion: PROGRAM_STORAGE_VERSION,
    createdAt: existingMeta?.createdAt ?? seedTime,
    updatedAt: seedTime,
    defaultProgramId: existingMeta?.defaultProgramId ?? DEFAULT_PROGRAM_ID,
  };
  const metaChanged =
    !existingMeta ||
    existingMeta.schemaVersion !== meta.schemaVersion ||
    existingMeta.defaultProgramId !== meta.defaultProgramId;

  if (entries.length || metaChanged) {
    entries.push({ key: STORAGE_KEYS.programStorageMeta, value: meta });
  }

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      seeded: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      activeProgramId: isFreshInstall ? null : active.activeProgramId,
    };
  }

  return {
    seeded: isFreshInstall,
    activeProgramId: active.activeProgramId,
  };
}

// Every stored program, archived ones included. Internal writers must use this
// so that rewriting the programs key never drops archived programs.
function getAllPrograms() {
  return asArray(readStorage(STORAGE_KEYS.programs, []));
}

/**
 * Programs for lists. Archived programs are hidden unless
 * `{ includeArchived: true }` is passed (decision new-F).
 */
export function getPrograms(options = {}) {
  const includeArchived = Boolean(options?.includeArchived);
  const programs = getAllPrograms();

  return includeArchived ? programs : programs.filter((program) => !program.isArchived);
}

export function getArchivedPrograms() {
  return getAllPrograms().filter((program) => Boolean(program.isArchived));
}

/**
 * Decision new-F. Returns { ok: true, program } or { ok: false, error }.
 * Active and default programs cannot be archived. Unarchiving is always allowed.
 * Archived programs keep every related record.
 */
export function setProgramArchived(programId, archived) {
  const programs = getAllPrograms();
  const existingIndex = programs.findIndex((program) => program.id === programId);

  if (existingIndex < 0) {
    return { ok: false, error: "Program not found." };
  }

  const existingProgram = programs[existingIndex];
  const nextArchived = Boolean(archived);

  if (nextArchived) {
    if (existingProgram.isDefault || existingProgram.id === DEFAULT_PROGRAM_ID) {
      return { ok: false, error: "Default programs cannot be archived." };
    }

    if (readStorage(STORAGE_KEYS.activeProgramId, null) === programId) {
      return { ok: false, error: "The active program cannot be archived. Switch programs first." };
    }
  }

  if (Boolean(existingProgram.isArchived) === nextArchived) {
    return { ok: true, program: existingProgram, changed: false };
  }

  const updatedProgram = {
    ...existingProgram,
    isArchived: nextArchived,
    updatedAt: nowIso(),
  };
  const nextPrograms = [...programs];
  nextPrograms[existingIndex] = updatedProgram;
  const writeResult = writeStorage(STORAGE_KEYS.programs, nextPrograms);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code };
  }

  return { ok: true, program: updatedProgram, changed: true };
}

export function getActiveProgramId() {
  const storedRead = readStorageResult(STORAGE_KEYS.activeProgramId, null);
  const storedProgramId = storedRead.value;
  const programs = getAllPrograms();
  const activeProgram = programs.find(
    (program) => program.id === storedProgramId && !program.isArchived,
  );

  if (activeProgram) {
    return activeProgram.id;
  }

  const fallbackProgram =
    programs.find((program) => program.isDefault && !program.isArchived) ??
    programs.find((program) => !program.isArchived) ??
    programs[0] ??
    null;

  if (fallbackProgram) {
    // A corrupt stored id is used in memory only; it is never overwritten
    // by the fallback (decision new-G).
    if (!storedRead.corrupt) {
      writeStorage(STORAGE_KEYS.activeProgramId, fallbackProgram.id);
    }

    return fallbackProgram.id;
  }

  return null;
}

export function getActiveProgram() {
  const activeProgramId = getActiveProgramId();
  return getAllPrograms().find((program) => program.id === activeProgramId) ?? null;
}

/**
 * Returns { ok: true, programId } or { ok: false, error, code }. The active
 * id is only reported as switched after the write succeeded (fix round 2).
 */
export function setActiveProgramChecked(programId) {
  const program = getAllPrograms().find(
    (candidate) => candidate.id === programId && !candidate.isArchived,
  );

  if (!program) {
    return { ok: false, error: "Program not found or archived.", programId: null };
  }

  const writeResult = writeStorage(STORAGE_KEYS.activeProgramId, program.id);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code, programId: null };
  }

  return { ok: true, programId: program.id };
}

/**
 * Legacy-shaped wrapper: the new active program id, or null when the program
 * is missing/archived or the write failed.
 */
export function setActiveProgram(programId) {
  return setActiveProgramChecked(programId).programId;
}

/**
 * Returns { ok: true, program } or { ok: false, error, code, program: null }.
 * The updated program is only returned after the write succeeded.
 */
export function updateProgramMetadataChecked(programId, patch) {
  const programs = getAllPrograms();
  const existingIndex = programs.findIndex((program) => program.id === programId);

  if (existingIndex < 0) {
    return { ok: false, error: "Program not found.", program: null };
  }

  const existingProgram = programs[existingIndex];
  const allowedFields =
    existingProgram.isDefault || existingProgram.id === DEFAULT_PROGRAM_ID
      ? ["nickname", "description", "goal"]
      : ["name", "nickname", "description", "goal"];
  const updatedProgram = {
    ...existingProgram,
    ...Object.fromEntries(
      allowedFields
        .filter((field) => Object.prototype.hasOwnProperty.call(patch, field))
        .map((field) => [field, String(patch[field] ?? "").trim()]),
    ),
    updatedAt: nowIso(),
  };

  if (!updatedProgram.name) {
    updatedProgram.name = existingProgram.name;
  }

  programs[existingIndex] = updatedProgram;
  const writeResult = writeStorage(STORAGE_KEYS.programs, programs);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code, program: null };
  }

  return { ok: true, program: updatedProgram };
}

/**
 * Legacy-shaped wrapper: the updated program, or null when the program is
 * missing or the write failed.
 */
export function updateProgramMetadata(programId, patch) {
  return updateProgramMetadataChecked(programId, patch).program;
}

export function cleanNumber(value, fallback = null) {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function cleanWeight(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "string" && value.trim().toLowerCase() === "bw") {
    return "BW";
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function hasOwn(object, field) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, field);
}

function isPositiveFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Rest can be a scalar (seconds) or a [min, max] range (decision 19.4-3).
 * Returns the cleaned value or `fallback` when the input is not usable.
 * Stored ranges are never rewritten into scalars.
 */
export function cleanRestTime(value, fallback = null) {
  if (Array.isArray(value)) {
    const [min, max] = value.map((entry) => cleanNumber(entry, null));

    if (value.length === 2 && isPositiveFiniteNumber(min) && isPositiveFiniteNumber(max) && min <= max) {
      return [min, max];
    }

    return fallback;
  }

  const scalar = cleanNumber(value, null);
  return isPositiveFiniteNumber(scalar) ? scalar : fallback;
}

function applyProgramExerciseTargetPatch(existingExercise, patch = {}) {
  const updatedExercise = { ...existingExercise };

  if (hasOwn(patch, "targetSets")) {
    updatedExercise.targetSets = cleanNumber(patch.targetSets, existingExercise.targetSets);
  }

  if (hasOwn(patch, "targetReps")) {
    const nextReps = patch.targetReps && typeof patch.targetReps === "object" ? patch.targetReps : {};
    const existingReps =
      existingExercise.targetReps && typeof existingExercise.targetReps === "object"
        ? existingExercise.targetReps
        : {};

    updatedExercise.targetReps = {
      min: hasOwn(nextReps, "min") ? cleanNumber(nextReps.min, null) : existingReps.min ?? null,
      max: hasOwn(nextReps, "max") ? cleanNumber(nextReps.max, null) : existingReps.max ?? null,
      label: hasOwn(nextReps, "label")
        ? String(nextReps.label ?? "").trim() || null
        : existingReps.label ?? null,
    };
  }

  if (hasOwn(patch, "targetWeight")) {
    updatedExercise.targetWeight = cleanWeight(patch.targetWeight);
  }

  if (hasOwn(patch, "targetRPE")) {
    updatedExercise.targetRPE = cleanNumber(patch.targetRPE, existingExercise.targetRPE);
  }

  if (hasOwn(patch, "restTime")) {
    updatedExercise.restTime = cleanRestTime(patch.restTime, existingExercise.restTime);
  }

  if (hasOwn(patch, "notes")) {
    updatedExercise.notes = String(patch.notes ?? "").trim();
  }

  return updatedExercise;
}

/**
 * Validates a target patch before it is applied (fix round 2, decision new-R):
 * the cleaned patch input must be usable (a value the cleaners would silently
 * replace with the current one is rejected instead) and the merged result must
 * pass the same rules as the strict share validator for the touched fields.
 * Returns capitalised messages, empty when the patch is fine.
 */
function collectTargetPatchErrors(existingExercise, patch) {
  const errors = [];
  const touched = PROGRAM_EXERCISE_TARGET_FIELDS.filter((field) => hasOwn(patch, field));
  const isUnparsableNumber = (value) =>
    !isNullish(value) && value !== "" && cleanNumber(value, null) === null;

  if (hasOwn(patch, "targetSets") && !isValidTargetSets(cleanNumber(patch.targetSets, null))) {
    errors.push(`sets must be a whole number from 1 to ${MAX_TARGET_SETS}.`);
  }

  if (hasOwn(patch, "targetReps") && patch.targetReps && typeof patch.targetReps === "object") {
    if (hasOwn(patch.targetReps, "min") && isUnparsableNumber(patch.targetReps.min)) {
      errors.push("minimum reps must be a positive number.");
    }

    if (hasOwn(patch.targetReps, "max") && isUnparsableNumber(patch.targetReps.max)) {
      errors.push("maximum reps must be a positive number.");
    }
  }

  if (hasOwn(patch, "targetRPE") && !isHalfStepRpe(cleanNumber(patch.targetRPE, null))) {
    errors.push("target RPE must be 1-10 in .5 steps.");
  }

  // restTime: an unusable input keeps the current value (verify-program-h1-duplicate
  // contract); the merged value is still checked below.

  if (
    hasOwn(patch, "targetWeight") &&
    !isNullish(patch.targetWeight) &&
    patch.targetWeight !== "" &&
    cleanWeight(patch.targetWeight) === null
  ) {
    errors.push('target weight must be empty, a number of kg (0 or more) or "BW".');
  }

  const merged = applyProgramExerciseTargetPatch(existingExercise, patch);
  const alreadyReported = new Set(errors);

  collectProgramExerciseTargetErrors(merged, touched).forEach((message) => {
    if (!alreadyReported.has(message)) {
      errors.push(message);
    }
  });

  return errors.map(capitalizeMessage);
}

/**
 * `targetChangedAt` (ISO time) on a stored ProgramExercise: when its
 * prescription last changed. A plan rebuilt from an older session leaves that
 * exercise on its target (historyChange.js). Written when the prescription
 * changes and when saving the target again resets the earned progression, not
 * by a notes edit; a record without it has no known change.
 */
function stampTargetChange(record, changedAt) {
  return { ...record, targetChangedAt: changedAt };
}

/** The record without its change time, for a copy under a new id. */
function withoutTargetChange({ targetChangedAt, ...record }) {
  return record;
}

/**
 * Decision 19.4-2. Edits a custom program target and deletes the stored
 * progression for that programExerciseId in the same batch, so the next session
 * starts from the new target. Missing patch fields keep their current values.
 *
 * Returns { ok: true, exercise, deletedProgression } or
 *         { ok: false, error, code, failedKey, exercise: null }.
 *
 * The pending next-plan entry lives in App state (STORAGE_KEYS.nextPlans via
 * useLocalStorageState); use `removeExerciseFromNextPlans` there.
 */
// The exercise a target / profile writer may edit: a custom, non-archived
// program's own exercise. Returns { error } or { programExercises, index }.
function findEditableProgramExercise(programId, programExerciseId) {
  const program = getAllPrograms().find(
    (candidate) => candidate.id === programId && !candidate.isArchived,
  );

  if (!program) {
    return { error: "Program not found or archived." };
  }

  if (program.isDefault || program.id === DEFAULT_PROGRAM_ID) {
    return { error: "Default program targets are protected. Duplicate the program first." };
  }

  const programExercises = asArray(readStorage(STORAGE_KEYS.programExercises, []));
  const index = programExercises.findIndex(
    (programExercise) =>
      programExercise.id === programExerciseId && programExercise.programId === programId,
  );

  return index < 0 ? { error: "Program exercise not found." } : { programExercises, index };
}

export function updateProgramExerciseTargetChecked(programId, programExerciseId, patch) {
  const found = findEditableProgramExercise(programId, programExerciseId);

  if (found.error) {
    return { ok: false, error: found.error, exercise: null };
  }

  const { programExercises, index: existingIndex } = found;

  const targetErrors = collectTargetPatchErrors(programExercises[existingIndex], patch ?? {});

  if (targetErrors.length) {
    return {
      ok: false,
      error: targetErrors.join(" "),
      errors: targetErrors,
      exercise: null,
    };
  }

  let updatedExercise = applyProgramExerciseTargetPatch(programExercises[existingIndex], patch);
  // H5 fix round 1 (decision H5-17): the target's unit wins. A target typed
  // in another unit than the explicit measurement ("45 s" on a "reps"
  // exercise) drops the explicit field, so the label is never served as the
  // old unit.
  const clearedMeasurement = Boolean(findMeasurementTargetConflict(updatedExercise));

  if (clearedMeasurement) {
    delete updatedExercise.measurement;
  }

  const progressions = getProgramProgressions();
  const nextProgressions = progressions.filter(
    (progression) =>
      !(progression.programId === programId && progression.programExerciseId === programExerciseId),
  );
  const deletedProgression = nextProgressions.length !== progressions.length;

  const isTargetSaved = PROGRAM_EXERCISE_TARGET_FIELDS.some((field) => field !== "notes" && hasOwn(patch, field));

  if (
    (deletedProgression && isTargetSaved) ||
    prescriptionChanged(programExercises[existingIndex], updatedExercise, new Map())
  ) {
    updatedExercise = stampTargetChange(updatedExercise, nowIso());
  }

  const nextProgramExercises = [...programExercises];
  nextProgramExercises[existingIndex] = updatedExercise;

  const entries = [{ key: STORAGE_KEYS.programExercises, value: nextProgramExercises }];

  if (deletedProgression) {
    entries.push({ key: STORAGE_KEYS.programProgressions, value: nextProgressions });
  }

  // Decision H5-6: a target edit ends a hold / manual override of that
  // exercise, in the same batch.
  const overrideRemoval = removeOverrideRecords(getProgramOverrides(), [programExerciseId], programId);

  if (overrideRemoval.removed) {
    entries.push({ key: STORAGE_KEYS.programOverrides, value: overrideRemoval.records });
  }

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      ok: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      exercise: null,
    };
  }

  return { ok: true, exercise: updatedExercise, deletedProgression, clearedOverride: overrideRemoval.removed > 0, clearedMeasurement };
}

const PROGRAM_EXERCISE_PROFILE_FIELDS = Object.freeze(["measurement", "perSide", "profileOverrides"]);

/**
 * Decisions H5-1 / H5-3. Edits the measurement profile (measurement, perSide)
 * and the profile overrides of a custom program exercise. Unlike a target
 * edit this is NOT a prescription change (19.4-2): the stored progression and
 * any override are kept; only future decisions change. A field set to null
 * is removed (back to inference / classification).
 *
 * Returns { ok: true, exercise } or { ok: false, error, errors?, code?, failedKey?, exercise: null }.
 */
export function updateProgramExerciseProfileChecked(programId, programExerciseId, patch) {
  const found = findEditableProgramExercise(programId, programExerciseId);

  if (found.error) {
    return { ok: false, error: found.error, exercise: null };
  }

  const { programExercises, index: existingIndex } = found;
  const input = patch && typeof patch === "object" ? patch : {};
  const touched = PROGRAM_EXERCISE_PROFILE_FIELDS.filter((field) => hasOwn(input, field));

  if (!touched.length) {
    return { ok: false, error: "Nothing to update.", errors: ["Nothing to update."], exercise: null };
  }

  let updatedExercise = { ...programExercises[existingIndex] };

  touched.forEach((field) => {
    const value = field === "profileOverrides" ? cleanProfileOverrides(input[field]) : input[field];

    if (isNullish(value)) {
      delete updatedExercise[field];
    } else {
      updatedExercise[field] = value;
    }
  });

  const candidate = { ...updatedExercise };

  if (hasOwn(input, "profileOverrides") && !isNullish(input.profileOverrides)) {
    // Validate what was asked for, not the cleaned copy, so a wrong field name is reported.
    candidate.profileOverrides = input.profileOverrides;
  }

  const errors = collectProgramExerciseProfileErrors(candidate).map(capitalizeMessage);

  if (errors.length) {
    return { ok: false, error: errors.join(" "), errors, exercise: null };
  }

  // H5 fix round 1 (decision H5-17): the measurement is the UNIT of the
  // target and of the earned progression. A measurement that disagrees with
  // the target's unit was refused above (findMeasurementTargetConflict). When
  // the effective measurement still changes (an explicit field that disagreed
  // with the label is cleared, a label-less import, ...), a reps-based earned
  // progression ("5-7") would be served as "5-7 s" and a manual override's
  // reps as seconds, so both are removed in the same batch. History is never
  // touched.
  const previousMeasurement = getMeasurementProfile(programExercises[existingIndex]).measurement;
  const nextMeasurement = getMeasurementProfile(updatedExercise).measurement;
  const measurementChanged = previousMeasurement !== nextMeasurement;
  const entries = [];
  let deletedProgression = false;
  let overrideRemoval = { removed: 0, records: null };

  if (measurementChanged) {
    updatedExercise = stampTargetChange(updatedExercise, nowIso());
    const progressions = getProgramProgressions();
    const nextProgressions = progressions.filter(
      (progression) => !(progression.programId === programId && progression.programExerciseId === programExerciseId),
    );
    deletedProgression = nextProgressions.length !== progressions.length;

    if (deletedProgression) {
      entries.push({ key: STORAGE_KEYS.programProgressions, value: nextProgressions });
    }

    overrideRemoval = removeOverrideRecords(getProgramOverrides(), [programExerciseId], programId);

    if (overrideRemoval.removed) {
      entries.push({ key: STORAGE_KEYS.programOverrides, value: overrideRemoval.records });
    }
  }

  const nextProgramExercises = [...programExercises];
  nextProgramExercises[existingIndex] = updatedExercise;
  entries.unshift({ key: STORAGE_KEYS.programExercises, value: nextProgramExercises });
  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      ok: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey ?? STORAGE_KEYS.programExercises,
      exercise: null,
    };
  }

  return {
    ok: true,
    exercise: updatedExercise,
    measurementChanged,
    deletedProgression,
    clearedOverride: overrideRemoval.removed > 0,
  };
}

/**
 * Decisions H5-3 / H5-5. Sets the program-level profile
 * (`programProfile.aggression`) and / or `cycleWeeks` of a program. Allowed on
 * default programs too: neither is a prescription target (11.1 protects
 * targets). null removes the field.
 *
 * Returns { ok: true, program } or { ok: false, error, errors?, code?, program: null }.
 */
export function updateProgramProfileChecked(programId, patch) {
  const programs = getAllPrograms();
  const existingIndex = programs.findIndex((program) => program.id === programId);

  if (existingIndex < 0) {
    return { ok: false, error: "Program not found.", program: null };
  }

  const input = patch && typeof patch === "object" ? patch : {};
  const updatedProgram = { ...programs[existingIndex] };
  const touched = ["programProfile", "cycleWeeks"].filter((field) => hasOwn(input, field));

  touched.forEach((field) => {
    if (isNullish(input[field])) {
      delete updatedProgram[field];
    } else {
      updatedProgram[field] = input[field];
    }
  });

  if (!touched.length) {
    return { ok: false, error: "Nothing to update.", errors: ["Nothing to update."], program: null };
  }

  const errors = collectProgramProfileErrors(updatedProgram).map(capitalizeMessage);

  if (errors.length) {
    return { ok: false, error: errors.join(" "), errors, program: null };
  }

  if (updatedProgram.programProfile) {
    updatedProgram.programProfile = cleanProgramProfile(updatedProgram.programProfile);
  }

  const updatedAt = nowIso();
  updatedProgram.updatedAt = updatedAt;
  const nextPrograms = [...programs];
  nextPrograms[existingIndex] = updatedProgram;
  const entries = [{ key: STORAGE_KEYS.programs, value: nextPrograms }];
  let programState = null;

  // H5 fix round 1: a changed cycle length re-derives currentWeek /
  // currentCycle from the stored sessions in the same batch (decision H5-5
  // derives them at workout save; the card would otherwise show "Week 6 of
  // 4, cycle 1" until the next save).
  if (hasOwn(input, "cycleWeeks") && (programs[existingIndex].cycleWeeks ?? null) !== (updatedProgram.cycleWeeks ?? null)) {
    const sessionsResult = readStorageResult(STORAGE_KEYS.sessions, []);
    const statesResult = readStorageResult(STORAGE_KEYS.programStates, []);

    if (sessionsResult.corrupt || statesResult.corrupt) {
      return {
        ok: false,
        error: "Stored sessions or program states are unreadable, so nothing was written.",
        code: "corrupt",
        failedKey: sessionsResult.corrupt ? STORAGE_KEYS.sessions : STORAGE_KEYS.programStates,
        program: null,
      };
    }

    const derived = deriveProgramStatePatchFromSessions(programId, asArray(sessionsResult.value), getProgramDays(programId), {
      cycleWeeks: updatedProgram.cycleWeeks ?? null,
    });
    const built = buildProgramStateRecord(
      asArray(statesResult.value),
      programId,
      { currentWeek: derived.currentWeek, currentCycle: derived.currentCycle },
      updatedAt,
    );
    programState = built.state;
    entries.push({ key: STORAGE_KEYS.programStates, value: built.states });
  }

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code, failedKey: writeResult.failedKey, program: null };
  }

  return { ok: true, program: updatedProgram, ...(programState ? { programState } : {}) };
}

/**
 * Legacy-shaped wrapper kept for App.jsx: returns the updated program exercise,
 * or null when the edit was rejected or the write failed. Same behaviour as
 * `updateProgramExerciseTargetChecked` (progression deleted, batch write).
 */
export function updateProgramExerciseTarget(programId, programExerciseId, patch) {
  const result = updateProgramExerciseTargetChecked(programId, programExerciseId, patch);
  return result.ok ? result.exercise : null;
}

/**
 * Returns { ok: true, removedCount } or { ok: false, error, code }.
 */
export function deleteProgramProgression(programId, programExerciseId) {
  const progressions = getProgramProgressions();
  const nextProgressions = progressions.filter(
    (progression) =>
      !(progression.programId === programId && progression.programExerciseId === programExerciseId),
  );
  const removedCount = progressions.length - nextProgressions.length;

  if (!removedCount) {
    return { ok: true, removedCount: 0 };
  }

  const writeResult = writeStorage(STORAGE_KEYS.programProgressions, nextProgressions);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code, removedCount: 0 };
  }

  return { ok: true, removedCount };
}

/**
 * Deletes every stored progression of the program exercises that belong to
 * `dayId` in `programId`. Returns { ok: true, removedCount } or { ok: false, error, code }.
 */
export function deleteProgramProgressionsForDay(programId, dayId) {
  const dayExerciseIds = new Set(
    asArray(readStorage(STORAGE_KEYS.programExercises, []))
      .filter((programExercise) => programExercise.programId === programId && programExercise.dayId === dayId)
      .map((programExercise) => programExercise.id),
  );
  const progressions = getProgramProgressions();
  const nextProgressions = progressions.filter(
    (progression) =>
      !(progression.programId === programId && dayExerciseIds.has(progression.programExerciseId)),
  );
  const removedCount = progressions.length - nextProgressions.length;

  if (!removedCount) {
    return { ok: true, removedCount: 0 };
  }

  const writeResult = writeStorage(STORAGE_KEYS.programProgressions, nextProgressions);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code, removedCount: 0 };
  }

  return { ok: true, removedCount };
}

/**
 * Pure helper for the UI track (decision 19.4-2): returns a copy of `nextPlans`
 * (keyed by dayId) with the plan exercise whose `exerciseId` equals
 * `programExerciseId` removed. Plans that end up with no exercises are dropped.
 * Does not touch storage.
 */
export function removeExerciseFromNextPlans(nextPlans, programExerciseId) {
  if (!nextPlans || typeof nextPlans !== "object") {
    return {};
  }

  const result = {};

  Object.entries(nextPlans).forEach(([dayId, plan]) => {
    const exercises = asArray(plan?.exercises);
    const hasMatch = exercises.some((exercise) => exercise?.exerciseId === programExerciseId);

    if (!hasMatch) {
      result[dayId] = plan;
      return;
    }

    const remaining = exercises.filter((exercise) => exercise?.exerciseId !== programExerciseId);

    if (remaining.length) {
      result[dayId] = { ...plan, exercises: remaining };
    }
  });

  return result;
}

export function getProgramDays(programId) {
  return asArray(readStorage(STORAGE_KEYS.programDays, []))
    .filter((day) => day.programId === programId)
    .sort(byOrderIndex);
}

export function getProgramSections(dayId) {
  return asArray(readStorage(STORAGE_KEYS.programSections, []))
    .filter((section) => section.dayId === dayId)
    .sort(byOrderIndex);
}

export function getProgramExercises(dayId) {
  return asArray(readStorage(STORAGE_KEYS.programExercises, []))
    .filter((programExercise) => programExercise.dayId === dayId)
    .sort(byOrderIndex);
}

export function getExerciseById(exerciseId) {
  return (
    asArray(readStorage(STORAGE_KEYS.exerciseLibrary, [])).find(
      (exercise) => exercise.id === exerciseId,
    ) ?? null
  );
}

/**
 * What is still known of a program exercise that was removed: its Library entry
 * from the generated id ("<program>:<day>:<library id>" or
 * "<program>:exercise-<n>-<library id>[-<copy>]"), only when that entry exists.
 * Returns { exerciseId, name, loadType, weightMode } or null.
 */
export function describeRemovedProgramExercise(programExerciseId) {
  const lastPart = String(programExerciseId ?? "").split(":").slice(1).pop() ?? "";
  const slug = lastPart.replace(/^exercise-\d+-/, "");
  const libraryExercise = [slug, slug.replace(/-\d+$/, "")].map(getExerciseById).find(Boolean) ?? null;

  if (!libraryExercise) {
    return null;
  }

  const { loadType, weightMode } = resolveProgramExerciseLoadProfile({ exerciseId: libraryExercise.id }, libraryExercise);

  return { exerciseId: libraryExercise.id, name: libraryExercise.name, loadType, weightMode };
}

export function getExerciseLibrary() {
  return asArray(readStorage(STORAGE_KEYS.exerciseLibrary, [])).sort((left, right) =>
    String(left.name ?? "").localeCompare(String(right.name ?? "")),
  );
}

export function getProgramState(programId) {
  const state = getProgramStates().find((programState) => programState.programId === programId);

  if (state) {
    return state;
  }

  return {
    programId,
    lastCompletedDayId: null,
    nextRecommendedDayId: getFirstScheduledDayId(getProgramDays(programId)),
    currentWeek: 1,
    currentCycle: 1,
    lastWorkoutDate: null,
    updatedAt: nowIso(),
  };
}

export function updateProgramState(programId, patch) {
  const states = getProgramStates();
  const existingIndex = states.findIndex((programState) => programState.programId === programId);
  const updatedState = {
    ...(existingIndex >= 0 ? states[existingIndex] : getProgramState(programId)),
    ...patch,
    programId,
    updatedAt: nowIso(),
  };

  if (existingIndex >= 0) {
    states[existingIndex] = updatedState;
  } else {
    states.push(updatedState);
  }

  // Returns null when the write failed (fix round 2): the state in storage is unchanged.
  return writeProgramStates(states).ok ? updatedState : null;
}

/**
 * Checked ProgramState writer (Phase H5): { ok: true, state } or
 * { ok: false, error, code, failedKey }. A corrupt states key refuses the
 * write (new-U); nothing else in the state is touched.
 */
export function updateProgramStateChecked(programId, patch) {
  if (!programId) {
    return { ok: false, error: "Program id is required.", code: "invalid" };
  }

  const stored = readStorageResult(STORAGE_KEYS.programStates, []);

  if (stored.corrupt) {
    return {
      ok: false,
      error: "Stored program states are unreadable, so nothing was written.",
      code: "corrupt",
      failedKey: STORAGE_KEYS.programStates,
    };
  }

  const built = buildProgramStateRecord(asArray(stored.value), programId, patch ?? {});
  const writeResult = writeProgramStates(built.states);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code, failedKey: STORAGE_KEYS.programStates };
  }

  return { ok: true, state: built.state };
}

/**
 * Decision H5-5. The scheduled (non-optional) days of a program in order;
 * when every day is optional they all count as scheduled.
 */
export function getScheduledProgramDays(programDays) {
  const days = asArray(programDays).filter((day) => day && day.id !== undefined && day.id !== null);
  const scheduled = days.filter((day) => !day.isOptional);
  return scheduled.length ? scheduled : days;
}

/**
 * Decision H5-53. The day a fresh pointer starts on: `preferredId` when it
 * names a scheduled day, else the first scheduled day (H5-5: an optional day
 * is never "up next").
 */
export function getFirstScheduledDayId(programDays, preferredId = null) {
  const scheduled = getScheduledProgramDays(programDays);
  const preferred = isNullish(preferredId) ? null : scheduled.find((day) => String(day.id) === String(preferredId));
  return (preferred ?? scheduled[0])?.id ?? null;
}

/**
 * The scheduled day a stored pointer should name: itself when it is a
 * scheduled day, the next scheduled day in program order when it names an
 * optional day, the first scheduled day when it names no day of the program.
 */
export function getScheduledDayIdFrom(programDays, dayId) {
  const days = asArray(programDays).filter((day) => day && !isNullish(day.id));
  const scheduledIds = new Set(getScheduledProgramDays(days).map((day) => String(day.id)));
  const index = isNullish(dayId) ? -1 : days.findIndex((day) => String(day.id) === String(dayId));

  if (index < 0) {
    return getFirstScheduledDayId(days);
  }

  for (let step = 0; step < days.length; step += 1) {
    const candidate = days[(index + step) % days.length];

    if (scheduledIds.has(String(candidate.id))) {
      return candidate.id;
    }
  }

  return days[index].id;
}

/**
 * Decision H5-54. The ProgramState for display: `currentWeek` /
 * `currentCycle` derived from the stored sessions on READ (the rule of
 * H5-5), so a state written before H5 - or a program with no save since -
 * does not show "Week 1" over weeks of history. Read-only: nothing is
 * written; unreadable sessions or a program without sessions keep the
 * stored values.
 */
export function getProgramStateForDisplay(programId) {
  const state = getProgramState(programId);
  const sessionsResult = readStorageResult(STORAGE_KEYS.sessions, []);
  const sessions = sessionsResult.corrupt
    ? []
    : asArray(sessionsResult.value).filter((session) => session && session.programId === programId);

  if (!sessions.length) {
    return state;
  }

  const derived = deriveProgramStatePatchFromSessions(programId, sessions, getProgramDays(programId));
  return { ...state, currentWeek: derived.currentWeek, currentCycle: derived.currentCycle };
}

function getSessionTimeValue(session) {
  const time = new Date(session?.date ?? 0).getTime();
  return Number.isFinite(time) ? time : 0;
}

/**
 * Pure (fix round 2, decision new-E; optional days and week / cycle by
 * decision H5-5): the ProgramState a program should carry given its session
 * history. Derived from the sessions of that program:
 * - lastCompletedDayId / lastWorkoutDate: the most recent session's day and
 *   date (an optional day counts as completed too);
 * - nextRecommendedDayId: the scheduled (non-optional) day after the most
 *   recent session of a scheduled day; completing an optional day never
 *   moves the pointer past the scheduled day that was due; with no session
 *   of a scheduled day left, the first scheduled day;
 * - currentWeek: 1 + the number of full passes (every scheduled day
 *   completed at least once since the pass began, in any order; a repeated
 *   day does not count twice) since the program's first session;
 * - currentCycle: with `cycleWeeks` (options.cycleWeeks, else the stored
 *   program's field) every cycleWeeks passes start a new cycle and the week
 *   restarts at 1; without it the cycle stays 1 and the week keeps counting.
 * Sessions without a programId (legacy) never drive the state.
 */
export function deriveProgramStatePatchFromSessions(programId, sessions, programDays, options = {}) {
  const days = asArray(programDays);
  const scheduled = getScheduledProgramDays(days);
  const scheduledIds = new Set(scheduled.map((day) => String(day.id)));
  const firstDayId = scheduled[0]?.id ?? days[0]?.id ?? null;
  const cycleWeeks = hasOwn(options, "cycleWeeks")
    ? options.cycleWeeks
    : getAllPrograms().find((program) => program.id === programId)?.cycleWeeks ?? null;
  const ordered = asArray(sessions)
    .filter((session) => session && session.programId === programId)
    .map((session, index) => ({ session, index }))
    .sort((left, right) => getSessionTimeValue(left.session) - getSessionTimeValue(right.session) || left.index - right.index)
    .map((entry) => entry.session);
  const latest = ordered.length ? ordered[ordered.length - 1] : null;

  let passes = 0;
  let completedInPass = new Set();
  let latestScheduledDayId = null;

  ordered.forEach((session) => {
    const dayId = String(session.dayId ?? "");

    if (!scheduledIds.has(dayId)) {
      return;
    }

    latestScheduledDayId = dayId;
    completedInPass.add(dayId);

    if (completedInPass.size === scheduledIds.size) {
      passes += 1;
      completedInPass = new Set();
    }
  });

  const usesCycles = Number.isInteger(cycleWeeks) && cycleWeeks >= 1;
  const currentWeek = usesCycles ? (passes % cycleWeeks) + 1 : passes + 1;
  const currentCycle = usesCycles ? Math.floor(passes / cycleWeeks) + 1 : 1;

  if (!latest) {
    return {
      lastCompletedDayId: null,
      nextRecommendedDayId: firstDayId,
      lastWorkoutDate: null,
      currentWeek: 1,
      currentCycle: 1,
    };
  }

  const scheduledIndex = latestScheduledDayId === null ? -1 : scheduled.findIndex((day) => String(day.id) === latestScheduledDayId);
  const nextDay = scheduledIndex >= 0 ? scheduled[(scheduledIndex + 1) % scheduled.length] : scheduled[0] ?? days[0];

  return {
    lastCompletedDayId: latest.dayId ?? null,
    nextRecommendedDayId: nextDay?.id ?? latest.dayId ?? null,
    lastWorkoutDate: latest.date ?? null,
    currentWeek,
    currentCycle,
  };
}

export function getProgramBaseline(programId, programExerciseId) {
  return (
    getBaselines().find(
      (baseline) =>
        baseline.programId === programId && baseline.programExerciseId === programExerciseId,
    ) ?? null
  );
}

export function getProgramProgression(programId, programExerciseId) {
  return (
    getProgramProgressions().find(
      (progression) =>
        progression.programId === programId &&
        progression.programExerciseId === programExerciseId,
    ) ?? null
  );
}

/**
 * Turns one generated-plan exercise into a progression patch. Pure.
 */
export function buildProgressionPatchFromPlanExercise(plan, exercisePlan) {
  const recommendationNote =
    exercisePlan.reasons?.filter(Boolean).join(" ") ||
    exercisePlan.repFocus ||
    "Starting recommendation based on baseline.";

  return {
    lastRecommendedWeight: exercisePlan.recommendedWeight,
    lastRecommendedReps: {
      min: exercisePlan.repsMin,
      max: exercisePlan.repsMax,
      label: exercisePlan.repsLabel,
    },
    lastRecommendedSets: exercisePlan.sets,
    lastTargetRPE: exercisePlan.targetRPE,
    recommendationNote,
    repFocus: exercisePlan.repFocus ?? null,
    previousWeight: exercisePlan.previousWeight ?? null,
    totalReps: exercisePlan.totalReps ?? null,
    previousTotalReps: exercisePlan.previousTotalReps ?? null,
    exerciseRPE: exercisePlan.exerciseRPE ?? null,
    conservative: Boolean(exercisePlan.conservative),
    decision: exercisePlan.decision ?? null,
    confidence: exercisePlan.confidence ?? null,
    warnings: Array.isArray(exercisePlan.warnings) ? exercisePlan.warnings.filter(Boolean) : [],
    sourceSessionId: plan?.sourceSessionId ?? null,
    sourcePlanGeneratedAt: plan?.generatedAt ?? null,
  };
}

/**
 * Converts a generated plan into Array<{ programExerciseId, patch }>. Pure.
 */
export function buildProgressionUpdatesFromPlan(plan) {
  return asArray(plan?.exercises)
    .filter((exercisePlan) => exercisePlan && exercisePlan.exerciseId)
    // Decisions H5-6 / H5-7: a held exercise and a session logged under a
    // deload carry no progression evidence.
    .filter((exercisePlan) => exercisePlan.held !== true && exercisePlan.deloadSession !== true)
    .map((exercisePlan) => ({
      programExerciseId: exercisePlan.exerciseId,
      patch: buildProgressionPatchFromPlanExercise(plan, exercisePlan),
    }));
}

/**
 * Applies progression updates to a progressions array and returns a NEW array.
 * Pure: identity, id and updatedAt are enforced, everything else comes from the
 * existing record merged with the patch.
 */
export function applyProgressionUpdates(progressions, programId, updates, updatedAt = nowIso()) {
  const next = [...asArray(progressions)];

  asArray(updates).forEach((update) => {
    const programExerciseId = update?.programExerciseId;

    if (!programExerciseId) {
      return;
    }

    const existingIndex = next.findIndex(
      (progression) =>
        progression.programId === programId && progression.programExerciseId === programExerciseId,
    );
    const progressionRecord = {
      ...(existingIndex >= 0 ? next[existingIndex] : {}),
      ...(update.patch ?? {}),
      id: makeProgressionId(programExerciseId),
      programId,
      programExerciseId,
      updatedAt,
    };

    if (existingIndex >= 0) {
      next[existingIndex] = progressionRecord;
    } else {
      next.push(progressionRecord);
    }
  });

  return next;
}

function buildProgramStateRecord(states, programId, patch, updatedAt = nowIso()) {
  const existingIndex = states.findIndex((programState) => programState.programId === programId);
  const updatedState = {
    ...(existingIndex >= 0 ? states[existingIndex] : getProgramState(programId)),
    ...(patch ?? {}),
    programId,
    updatedAt,
  };
  const next = [...states];

  if (existingIndex >= 0) {
    next[existingIndex] = updatedState;
  } else {
    next.push(updatedState);
  }

  return { states: next, state: updatedState };
}

export function upsertProgramProgressionsFromPlan(programId, plan) {
  if (!programId || !plan?.exercises?.length) {
    return [];
  }

  const progressions = applyProgressionUpdates(
    getProgramProgressions(),
    programId,
    buildProgressionUpdatesFromPlan(plan),
  );

  writeStorage(STORAGE_KEYS.programProgressions, progressions);
  return progressions;
}

/**
 * Session save transaction (review finding F2, handoff section 7).
 *
 * persistWorkoutSave({
 *   sessions,            // full next sessions array (new session already prepended)
 *   nextPlans,           // full next nextPlans object
 *   workoutDrafts,       // full next workoutDrafts object
 *   programId,           // active program id (optional)
 *   progressionUpdates,  // Array<{ programExerciseId, patch }> (optional)
 *   plan,                // generated plan; converted to progressionUpdates when given
 *   programStatePatch,   // partial ProgramState (optional)
 *   deleteProgressionsForDayId, // day id whose stored progressions are removed
 *                        // (decision new-E: last session of a day deleted)
 *   deleteProgressionsForExerciseIds, // program exercise ids whose stored
 *                        // progression is removed (their target is newer)
 * })
 *
 * Any of sessions / nextPlans / workoutDrafts left `undefined` is not written.
 * Everything else is written in ONE writeStorageBatch: on failure nothing changes.
 *
 * Phase H5, when `sessions` and `programId` are given:
 * - the program state's nextRecommendedDayId / currentWeek / currentCycle are
 *   derived from the sessions (decision H5-5) and win over the caller's
 *   pointer, so an optional day never becomes "up next" by position;
 * - a NEW training session (id not stored before, with a generated plan)
 *   consumes one session of every hold / manual override whose exercise it
 *   logged (records at 0 or past their until date are removed, H5-6) and one
 *   session of an active deload (cleared at 0, H5-7); one that was started
 *   after the date of the session (a workout saved late) is not consumed;
 * - plan entries flagged held / deloadSession write no progression.
 *
 * Returns { ok: true, writtenKeys, progressions, programState,
 *           removedProgressionCount, consumedOverrides, expiredOverrides } or
 *         { ok: false, error, code, failedKey, rolledBack }.
 */
export function persistWorkoutSave({
  sessions,
  nextPlans,
  workoutDrafts,
  programId = null,
  progressionUpdates,
  plan,
  programStatePatch,
  deleteProgressionsForDayId = null,
  deleteProgressionsForExerciseIds = [],
} = {}) {
  const updatedAt = nowIso();
  const entries = [];

  if (sessions !== undefined) {
    entries.push({ key: STORAGE_KEYS.sessions, value: sessions });
  }

  if (nextPlans !== undefined) {
    entries.push({ key: STORAGE_KEYS.nextPlans, value: nextPlans });
  }

  if (workoutDrafts !== undefined) {
    entries.push({ key: STORAGE_KEYS.workoutDrafts, value: workoutDrafts });
  }

  let progressions = null;
  let programState = null;
  let removedProgressionCount = 0;
  let consumedOverrides = [];
  let expiredOverrides = [];

  if (programId) {
    const updates = [
      ...asArray(progressionUpdates),
      ...(plan ? buildProgressionUpdatesFromPlan(plan) : []),
    ];
    let currentProgressions = getProgramProgressions();

    if (deleteProgressionsForDayId || deleteProgressionsForExerciseIds.length) {
      const removedIds = new Set([
        ...deleteProgressionsForExerciseIds,
        ...asArray(readStorage(STORAGE_KEYS.programExercises, []))
          .filter(
            (programExercise) =>
              deleteProgressionsForDayId &&
              programExercise.programId === programId &&
              programExercise.dayId === deleteProgressionsForDayId,
          )
          .map((programExercise) => programExercise.id),
      ]);
      const remaining = currentProgressions.filter(
        (progression) =>
          !(progression.programId === programId && removedIds.has(progression.programExerciseId)),
      );
      removedProgressionCount = currentProgressions.length - remaining.length;
      currentProgressions = remaining;
    }

    if (updates.length || removedProgressionCount) {
      progressions = updates.length
        ? applyProgressionUpdates(currentProgressions, programId, updates, updatedAt)
        : currentProgressions;
      entries.push({ key: STORAGE_KEYS.programProgressions, value: progressions });
    }

    // A save of a NEW session: the session the plan was generated from is
    // not stored yet. Edits and deletes (new-E) pass a plan too, but their
    // session id is already stored, so they consume nothing.
    const savedSession =
      sessions !== undefined && plan?.sourceSessionId
        ? asArray(sessions).find((session) => session?.id === plan.sourceSessionId) ?? null
        : null;
    const storedSessionIds = savedSession
      ? new Set(asArray(readStorage(STORAGE_KEYS.sessions, [])).map((session) => session?.id))
      : null;
    const isNewTrainingSession =
      Boolean(savedSession) && !storedSessionIds.has(savedSession.id) && asArray(plan.exercises).length > 0;

    if (isNewTrainingSession) {
      const overrides = getProgramOverrides();
      const loggedIds = getLoggedProgramExerciseIds(savedSession, plan).filter(
        (id) => !isLaterThan(findOverrideRecord(overrides, id, programId)?.createdAt, savedSession.date),
      );
      const consumed = consumeOverrideSessions(overrides, {
        programId,
        loggedProgramExerciseIds: loggedIds,
        sessionDate: savedSession.date ?? null,
        updatedAt,
      });

      if (consumed.changed) {
        entries.push({ key: STORAGE_KEYS.programOverrides, value: consumed.records });
        consumedOverrides = loggedIds.filter((id) =>
          asArray(consumed.records).some((record) => record.programExerciseId === id) || consumed.expired.includes(id),
        );
        expiredOverrides = consumed.expired;
      }
    }

    let statePatch = programStatePatch && typeof programStatePatch === "object" ? { ...programStatePatch } : null;

    if (statePatch && sessions !== undefined) {
      const derived = deriveProgramStatePatchFromSessions(programId, sessions, getProgramDays(programId));
      statePatch = {
        ...statePatch,
        nextRecommendedDayId: derived.nextRecommendedDayId,
        currentWeek: derived.currentWeek,
        currentCycle: derived.currentCycle,
      };
    }

    if (isNewTrainingSession) {
      const currentState = getProgramStates().find((state) => state.programId === programId) ?? null;

      if (isDeloadActive(currentState?.deload) && !isLaterThan(currentState.deload.startedAt, savedSession.date)) {
        const remaining = Number.isFinite(currentState.deload.remainingSessions)
          ? currentState.deload.remainingSessions - 1
          : null;
        statePatch = {
          ...(statePatch ?? {}),
          deload: remaining === null ? currentState.deload : remaining >= 1 ? { ...currentState.deload, remainingSessions: remaining } : null,
        };

        // The deload is over: it is recorded as `lastDeload` (decision
        // H5-16) so the observations it answered are not re-suggested from
        // the same pre-deload sessions and check-ins.
        if (remaining !== null && remaining < 1) {
          const total = Number.isFinite(currentState.deload.totalSessions) ? currentState.deload.totalSessions : null;
          statePatch.lastDeload = {
            level: currentState.deload.level ?? null,
            startedAt: currentState.deload.startedAt ?? null,
            endedAt: savedSession.date ?? updatedAt,
            totalSessions: total,
            completedSessions: total,
          };
        }
      }
    }

    if (statePatch) {
      const built = buildProgramStateRecord(getProgramStates(), programId, statePatch, updatedAt);
      programState = built.state;
      entries.push({ key: STORAGE_KEYS.programStates, value: built.states });
    }
  }

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      ok: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      rolledBack: writeResult.rolledBack,
    };
  }

  return {
    ok: true,
    writtenKeys: writeResult.writtenKeys,
    progressions,
    programState,
    removedProgressionCount,
    consumedOverrides,
    expiredOverrides,
  };
}

/** True when both times are readable and `value` is after `reference`. */
export function isLaterThan(value, reference) {
  return Date.parse(value ?? "") > Date.parse(reference ?? "");
}

// The program exercise ids a saved session logged at least one set for
// (numeric reps / seconds / meters), by log key, log identity or workout sets.
function getLoggedProgramExerciseIds(session, plan) {
  const planIds = new Set(asArray(plan?.exercises).map((exercise) => exercise?.exerciseId).filter(Boolean));
  const logged = new Set();
  const hasValue = (set) =>
    Boolean(set) &&
    [set.reps, set.actualReps, set.seconds, set.meters].some((value) => !isNullish(value) && value !== "" && Number.isFinite(Number(value)));
  const logs = session?.exercises;
  const entries = Array.isArray(logs) ? logs.map((log) => [log?.programExerciseId ?? log?.id, log]) : Object.entries(logs ?? {});

  entries.forEach(([key, log]) => {
    const id = log?.programExerciseId ?? key;

    if (planIds.has(id) && asArray(log?.sets).some(hasValue)) {
      logged.add(id);
    }
  });

  asArray(session?.workoutSets).forEach((set) => {
    if (planIds.has(set?.programExerciseId) && hasValue(set)) {
      logged.add(set.programExerciseId);
    }
  });

  return [...logged];
}

/**
 * Day view models of a program. Phase H5 additions on every exercise:
 * measurement / unit / perSide (H5-1), profileOverrides and programProfile
 * (H5-3), `override` = the active hold / manual record or null (H5-6) and
 * `deload` = the program's active deload or null (H5-7); on every day:
 * programProfile, cycleWeeks and deload. `options.now` (Date / ISO / ms)
 * decides override expiry by date; default the current time.
 */
export function getProgramDayViewModels(programId, options = {}) {
  const program = getAllPrograms().find((entry) => entry.id === programId) ?? null;
  const programProfile = program?.programProfile ? cleanProgramProfile(program.programProfile) : null;
  const cycleWeeks = Number.isInteger(program?.cycleWeeks) ? program.cycleWeeks : null;
  const overrides = getProgramOverrides().filter((record) => record.programId === programId);
  const storedState = getProgramStates().find((state) => state.programId === programId) ?? null;
  const deload = isDeloadActive(storedState?.deload) ? storedState.deload : null;
  const now = options.now ?? new Date();

  return getProgramDays(programId).map((day) => {
    const sections = getProgramSections(day.id);
    const sectionById = new Map(sections.map((section) => [section.id, section]));
    const exercises = getProgramExercises(day.id).map((programExercise) => {
      const libraryExercise = getExerciseById(programExercise.exerciseId);
      const legacyExercise = getLegacyExerciseConfig(programExercise.exerciseId);
      const mainMuscles = libraryExercise?.mainMuscles?.length
        ? libraryExercise.mainMuscles.join(" / ")
        : legacyExercise?.muscleGroup ?? "";
      const loadProfile = resolveProgramExerciseLoadProfile(programExercise, libraryExercise);
      const measurementProfile = getMeasurementProfile(programExercise);
      const overrideRecord = findOverrideRecord(overrides, programExercise.id, programId);

      return {
        ...(legacyExercise ?? {}),
        id: programExercise.id,
        programExerciseId: programExercise.id,
        libraryExerciseId: programExercise.exerciseId,
        legacyExerciseId: programExercise.exerciseId,
        programId: programExercise.programId,
        dayId: programExercise.dayId,
        sectionId: programExercise.sectionId,
        sectionName: sectionById.get(programExercise.sectionId)?.name ?? "Main Work",
        name: libraryExercise?.name ?? legacyExercise?.name ?? "Exercise",
        category: libraryExercise?.category ?? legacyExercise?.category ?? "compound",
        equipment: libraryExercise?.equipment ?? legacyExercise?.equipment ?? "machine",
        muscleGroup: mainMuscles,
        priority: legacyExercise?.priority ?? "medium",
        progressionType: programExercise.type ?? legacyExercise?.progressionType ?? "hypertrophy",
        sets: programExercise.targetSets,
        repsMin: programExercise.targetReps?.min ?? null,
        repsMax: programExercise.targetReps?.max ?? null,
        repsLabel: getRepsLabel(programExercise.targetReps),
        targetRPE: programExercise.targetRPE,
        restSeconds: programExercise.restTime,
        recommendedWeight: programExercise.targetWeight,
        loadType: loadProfile.loadType,
        weightMode: loadProfile.weightMode,
        // Decision H2-4: a source-listed weight is reference text only.
        sourceWeight: programExercise.sourceWeight ?? null,
        incrementKg: legacyExercise?.incrementKg,
        roundToKg: legacyExercise?.roundToKg,
        // Phase H5 (decisions H5-1, H5-3, H5-6, H5-7).
        measurement: measurementProfile.measurement,
        unit: measurementProfile.unit,
        perSide: measurementProfile.perSide,
        profileOverrides: cleanProfileOverrides(programExercise.profileOverrides),
        programProfile,
        override: isOverrideActive(overrideRecord, now) ? overrideRecord : null,
        deload,
        mainMuscles: libraryExercise?.mainMuscles ?? [],
        secondaryMuscles: libraryExercise?.secondaryMuscles ?? [],
        difficulty: libraryExercise?.difficulty ?? "",
        goalTags: libraryExercise?.goalTags ?? [],
        setup: libraryExercise?.setup ?? "",
        mainCue: libraryExercise?.mainCue ?? "",
        howToDoIt: libraryExercise?.howToDoIt ?? "",
        executionTips: libraryExercise?.executionTips ?? [],
        commonMistakes: libraryExercise?.commonMistakes ?? [],
        whatYouShouldFeel: libraryExercise?.whatYouShouldFeel ?? "",
        whyItsThere: libraryExercise?.whyItsThere ?? "",
        progressionRegression: libraryExercise?.progressionRegression ?? "",
        safetyNotes: libraryExercise?.safetyNotes ?? "",
        videoUrl: libraryExercise?.videoUrl || libraryExercise?.video_url || "",
        notes: programExercise.notes ?? "",
        isOptional: Boolean(programExercise.isOptional),
        targetChangedAt: programExercise.targetChangedAt ?? null,
      };
    });
    const legacyDay = getLegacyDayConfig(day.id);
    const warmup =
      normalizeWarmup(day.warmup) ??
      ([DEFAULT_PROGRAM_ID, ATHLETIC_AESTHETIC_BASKETBALL_PROGRAM_ID].includes(day.programId)
        ? normalizeWarmup(legacyDay?.warmup)
        : null);

    return {
      ...day,
      shortName: legacyDay?.shortName ?? day.name,
      type: exercises.length ? "training" : "recovery",
      activities: legacyDay?.activities ?? [],
      warmup,
      notes: day.notes ?? legacyDay?.notes ?? "",
      isOptional: Boolean(day.isOptional ?? legacyDay?.isOptional),
      programProfile,
      cycleWeeks,
      deload,
      sections,
      exercises,
    };
  });
}

export function getProgramDayViewModel(programId, dayId) {
  return (
    getProgramDayViewModels(programId).find((day) => day.id === dayId) ??
    getProgramDayViewModels(programId)[0] ??
    null
  );
}

export const PROGRAM_SHARE_TYPE = "rpe-tracker-program-share";
export const PROGRAM_SHARE_SCHEMA_VERSION = 1;

export function exportProgramShare(programId) {
  const program = getAllPrograms().find((entry) => entry.id === programId);
  if (!program) {
    return null;
  }

  const days = getProgramDays(programId);
  const sections = asArray(readStorage(STORAGE_KEYS.programSections, [])).filter(
    (section) => section.programId === programId,
  );
  const programExercises = asArray(readStorage(STORAGE_KEYS.programExercises, [])).filter(
    (exercise) => exercise.programId === programId,
  );
  const referencedExerciseIds = new Set(programExercises.map((exercise) => exercise.exerciseId));
  const libraryExercises = uniqueById(
    asArray(readStorage(STORAGE_KEYS.exerciseLibrary, [])).filter((exercise) =>
      referencedExerciseIds.has(exercise.id),
    ),
  );

  return {
    app: "rpe-workout-tracker",
    type: PROGRAM_SHARE_TYPE,
    schemaVersion: PROGRAM_SHARE_SCHEMA_VERSION,
    exportedAt: nowIso(),
    program: {
      name: program.name,
      nickname: program.nickname ?? "",
      description: program.description ?? "",
      goal: program.goal ?? "",
      ...(program.programProfile ? { programProfile: cleanProgramProfile(program.programProfile) } : {}),
      ...(Number.isInteger(program.cycleWeeks) ? { cycleWeeks: program.cycleWeeks } : {}),
    },
    days,
    sections,
    programExercises: programExercises.map(withoutTargetChange),
    libraryExercises,
  };
}

export function validateProgramShare(share) {
  if (!share || typeof share !== "object" || Array.isArray(share)) {
    return { valid: false, error: "This file is not a valid program share." };
  }

  if (share.type !== PROGRAM_SHARE_TYPE) {
    return { valid: false, error: "This file is not a Load MS program." };
  }

  if (!share.program || typeof share.program !== "object" || !String(share.program.name ?? "").trim()) {
    return { valid: false, error: "The program share has no program name." };
  }

  const days = asArray(share.days);
  if (!days.length) {
    return { valid: false, error: "The program share contains no training days." };
  }

  if (days.some((day) => !day || typeof day !== "object" || !day.id)) {
    return { valid: false, error: "The program share has invalid day entries." };
  }

  return { valid: true };
}

function isValidTargetSets(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_TARGET_SETS;
}

function isHalfStepRpe(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 1 &&
    value <= 10 &&
    Number.isInteger(value * 2)
  );
}

function isValidShareRest(value) {
  if (Array.isArray(value)) {
    return (
      value.length === 2 &&
      isPositiveFiniteNumber(value[0]) &&
      isPositiveFiniteNumber(value[1]) &&
      value[0] <= value[1]
    );
  }

  return isPositiveFiniteNumber(value);
}

function isValidShareWeight(value) {
  if (value === null || value === undefined) {
    return true;
  }

  if (typeof value === "string") {
    return value.trim().toLowerCase() === "bw";
  }

  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNullish(value) {
  return value === null || value === undefined;
}

function findDuplicateIds(items) {
  const seen = new Set();
  const duplicates = new Set();

  items.forEach((item) => {
    const id = String(item?.id ?? "");

    if (!id) {
      return;
    }

    if (seen.has(id)) {
      duplicates.add(id);
    }

    seen.add(id);
  });

  return [...duplicates];
}

function describeShareExercise(programExercise, index) {
  return `Exercise ${index + 1}${programExercise?.exerciseId ? ` (${programExercise.exerciseId})` : ""}`;
}

const PROGRAM_EXERCISE_TARGET_FIELDS = Object.freeze([
  "targetSets",
  "targetReps",
  "targetRPE",
  "restTime",
  "targetWeight",
]);

/**
 * One rule set for program targets (decision new-R extended in fix round 2):
 * the strict share validator and updateProgramExerciseTargetChecked check the
 * same fields with the same messages, so every target the app stores exports
 * and imports again. `fields` limits the check to the given target fields
 * (a target edit only validates what the patch touched).
 * Returns message bodies (lower-case start, no label).
 */
export function collectProgramExerciseTargetErrors(programExercise, fields = PROGRAM_EXERCISE_TARGET_FIELDS) {
  const errors = [];
  const checks = new Set(fields);

  if (checks.has("targetSets") && !isValidTargetSets(programExercise.targetSets)) {
    errors.push(`sets must be a whole number from 1 to ${MAX_TARGET_SETS}.`);
  }

  if (checks.has("targetReps")) {
    const targetReps =
      programExercise.targetReps && typeof programExercise.targetReps === "object"
        ? programExercise.targetReps
        : {};
    const repsMin = targetReps.min;
    const repsMax = targetReps.max;
    const repsLabel = String(targetReps.label ?? "").trim();
    const hasMin = !isNullish(repsMin);
    const hasMax = !isNullish(repsMax);

    if (hasMin && !isPositiveFiniteNumber(repsMin)) {
      errors.push("minimum reps must be a positive number.");
    }

    if (hasMax && !isPositiveFiniteNumber(repsMax)) {
      errors.push("maximum reps must be a positive number.");
    }

    if (
      hasMin &&
      hasMax &&
      isPositiveFiniteNumber(repsMin) &&
      isPositiveFiniteNumber(repsMax) &&
      repsMin > repsMax
    ) {
      errors.push("minimum reps cannot exceed maximum reps.");
    }

    if (!hasMin && !hasMax && !repsLabel) {
      errors.push("needs a rep range or a rep label.");
    }
  }

  if (checks.has("targetRPE") && !isHalfStepRpe(programExercise.targetRPE)) {
    errors.push("target RPE must be 1-10 in .5 steps.");
  }

  if (checks.has("restTime") && !isValidShareRest(programExercise.restTime)) {
    errors.push("rest must be a positive number of seconds or a [min, max] range.");
  }

  if (checks.has("targetWeight") && !isValidShareWeight(programExercise.targetWeight)) {
    errors.push('target weight must be empty, a number of kg (0 or more) or "BW".');
  }

  return errors;
}

/**
 * Decision H2-2: loadType / weightMode are optional on a ProgramExercise (legacy
 * records derive them) but when present they must be one of the known values.
 * Returns message bodies like collectProgramExerciseTargetErrors.
 */
const MEASUREMENT_TARGET_NOUNS = Object.freeze({ reps: "reps", time: "seconds", distance: "meters" });

/**
 * The message body when an explicit `measurement` disagrees with the unit of
 * the target (range or label), or null. A record without an explicit
 * measurement, or without a target, never conflicts. Reads the stored shape
 * (`targetReps`) and the day view model shape (`repsMin` / `repsLabel`).
 */
export function findMeasurementTargetConflict(programExercise) {
  const measurement = programExercise?.measurement;

  if (isNullish(measurement) || !isValidMeasurement(measurement)) {
    return null;
  }

  const targetReps =
    programExercise?.targetReps && typeof programExercise.targetReps === "object" ? programExercise.targetReps : {};
  const label = String(targetReps.label ?? programExercise?.repsLabel ?? "").trim();
  const min = targetReps.min ?? programExercise?.repsMin ?? null;
  const max = targetReps.max ?? programExercise?.repsMax ?? null;

  if (!label && isNullish(min) && isNullish(max)) {
    return null;
  }

  const targetMeasurement = inferMeasurementFromLabel(label).measurement;

  if (targetMeasurement === measurement) {
    return null;
  }

  const shown = label || [min, max].filter((value) => !isNullish(value)).join("-");
  return `measurement "${measurement}" does not match the target "${shown}" (${targetMeasurement}); set the target in ${MEASUREMENT_TARGET_NOUNS[measurement]} first.`;
}

export function collectProgramExerciseProfileErrors(programExercise) {
  const errors = [];

  if (!isNullish(programExercise?.loadType) && !isValidLoadType(programExercise.loadType)) {
    errors.push(`load type must be one of ${LOAD_TYPES.join(", ")}.`);
  }

  if (!isNullish(programExercise?.weightMode) && !isValidWeightMode(programExercise.weightMode)) {
    errors.push(`weight mode must be one of ${WEIGHT_MODES.join(", ")}.`);
  }

  if (!isNullish(programExercise?.sourceWeight) && typeof programExercise.sourceWeight !== "string") {
    errors.push("source weight must be reference text.");
  }

  // Decision H5-1: measurement / perSide are optional; when present they
  // must be the known enum / a boolean.
  if (!isNullish(programExercise?.measurement) && !isValidMeasurement(programExercise.measurement)) {
    errors.push(`measurement must be one of ${MEASUREMENTS.join(", ")}.`);
  }

  if (!isNullish(programExercise?.perSide) && typeof programExercise.perSide !== "boolean") {
    errors.push("per side must be true or false.");
  }

  // H5 fix round 1 (decision H5-17): the measurement is the unit of the
  // target. An explicit measurement that disagrees with the unit the target
  // range / label is written in ("8-12" with measurement "time") would serve
  // the reps target as seconds, so it is refused everywhere the record is
  // validated: the profile writer, the Studio draft and the strict share.
  const targetConflict = findMeasurementTargetConflict(programExercise);

  if (targetConflict) {
    errors.push(targetConflict);
  }

  // Decision H5-3: profile overrides.
  const overrides = programExercise?.profileOverrides;

  if (!isNullish(overrides)) {
    if (typeof overrides !== "object" || Array.isArray(overrides)) {
      errors.push("profile overrides must be an object.");
    } else {
      Object.keys(overrides).forEach((field) => {
        if (!PROFILE_OVERRIDE_FIELDS.includes(field)) {
          errors.push(`profile override "${field}" is not a known field.`);
        }
      });

      if (!isNullish(overrides.progressionMode) && !PROGRESSION_MODES.includes(overrides.progressionMode)) {
        errors.push(`progression mode override must be one of ${PROGRESSION_MODES.join(", ")}.`);
      } else {
        // Decision H5-52: time_first / distance_first move a duration / a
        // distance, so they fit only an exercise measured that way.
        const modeMeasurement = getProgressionModeMeasurement(overrides.progressionMode);
        const measurement = getMeasurementProfile(programExercise).measurement;

        if (modeMeasurement && modeMeasurement !== measurement) {
          errors.push(
            `progression mode override "${overrides.progressionMode}" needs an exercise measured in ${MEASUREMENT_TARGET_NOUNS[modeMeasurement]}; this one is measured in ${MEASUREMENT_TARGET_NOUNS[measurement]}.`,
          );
        }
      }

      ["incrementKg", "roundToKg", "rpeMaxForLoadIncrease"].forEach((field) => {
        const value = overrides[field];
        const range = PROFILE_OVERRIDE_RANGES[field];

        if (!isNullish(value) && !(typeof value === "number" && Number.isFinite(value) && value >= range.min && value <= range.max)) {
          errors.push(`${field} override must be a number from ${range.min} to ${range.max}.`);
        }
      });

      if (!isNullish(overrides.priority) && !PROFILE_PRIORITIES.includes(overrides.priority)) {
        errors.push(`priority override must be one of ${PROFILE_PRIORITIES.join(", ")}.`);
      }

      if (!isNullish(overrides.canIncreaseLoad) && typeof overrides.canIncreaseLoad !== "boolean") {
        errors.push("canIncreaseLoad override must be true or false.");
      }
    }
  }

  return errors;
}

/**
 * Decision H5-3 / H5-5: program-level profile fields. `programProfile` is
 * { aggression: "conservative" | "standard", unit: "kg" } or absent;
 * `cycleWeeks` is a whole number of weeks (1-52) or null (no cycle).
 * Returns message bodies like collectProgramExerciseProfileErrors.
 */
export function collectProgramProfileErrors(program) {
  const errors = [];
  const profile = program?.programProfile;

  if (!isNullish(profile)) {
    if (typeof profile !== "object" || Array.isArray(profile)) {
      errors.push("program profile must be an object.");
    } else {
      if (!isNullish(profile.aggression) && !PROGRAM_AGGRESSIONS.includes(profile.aggression)) {
        errors.push(`program aggression must be one of ${PROGRAM_AGGRESSIONS.join(", ")}.`);
      }

      if (!isNullish(profile.unit) && profile.unit !== "kg") {
        errors.push('program unit must be "kg".');
      }
    }
  }

  if (
    !isNullish(program?.cycleWeeks) &&
    !(Number.isInteger(program.cycleWeeks) && program.cycleWeeks >= 1 && program.cycleWeeks <= MAX_CYCLE_WEEKS)
  ) {
    errors.push(`cycle weeks must be a whole number from 1 to ${MAX_CYCLE_WEEKS}, or empty.`);
  }

  return errors;
}

function cleanProgramProfile(profile) {
  if (!profile || typeof profile !== "object") {
    return null;
  }

  return {
    aggression: PROGRAM_AGGRESSIONS.includes(profile.aggression) ? profile.aggression : "standard",
    unit: "kg",
  };
}

function cleanProfileOverrides(overrides) {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
    return null;
  }

  const cleaned = {};

  PROFILE_OVERRIDE_FIELDS.forEach((field) => {
    if (!isNullish(overrides[field])) {
      cleaned[field] = overrides[field];
    }
  });

  return Object.keys(cleaned).length ? cleaned : null;
}

function capitalizeMessage(message) {
  return message.charAt(0).toUpperCase() + message.slice(1);
}

/**
 * Strict share validation used by importProgramShare. Checks every value that
 * the workout flow relies on and returns a readable list of problems.
 *
 * Returns { valid: true, errors: [] } or { valid: false, error, errors }.
 * `error` is the joined message; `errors` is one string per problem.
 */
export function validateProgramShareStrict(share) {
  const basic = validateProgramShare(share);

  if (!basic.valid) {
    return { valid: false, error: basic.error, errors: [basic.error] };
  }

  const errors = [];
  const days = asArray(share.days);
  const sections = asArray(share.sections).filter((section) => section && typeof section === "object");

  collectProgramProfileErrors(share.program).forEach((message) => {
    errors.push(`Program: ${message}`);
  });
  const programExercises = asArray(share.programExercises).filter(
    (programExercise) => programExercise && typeof programExercise === "object",
  );
  const libraryExercises = asArray(share.libraryExercises).filter(
    (exercise) => exercise && typeof exercise === "object",
  );

  if (asArray(share.programExercises).length !== programExercises.length) {
    errors.push("The program share has invalid exercise entries.");
  }

  const dayIds = new Set(days.map((day) => String(day.id)));

  findDuplicateIds(days).forEach((id) => errors.push(`Duplicate day id "${id}" in share.`));
  findDuplicateIds(sections).forEach((id) => errors.push(`Duplicate section id "${id}" in share.`));
  findDuplicateIds(programExercises).forEach((id) =>
    errors.push(`Duplicate program exercise id "${id}" in share.`),
  );
  // Duplicate library entries are tolerated: import only adds library ids that
  // are missing locally, keeping the first occurrence, so they cannot corrupt data.

  libraryExercises.forEach((exercise, index) => {
    if (!exercise.id) {
      errors.push(`Library exercise ${index + 1} has no id.`);
    }
  });

  sections.forEach((section, index) => {
    if (!section.id) {
      errors.push(`Section ${index + 1} has no id.`);
    }

    if (!dayIds.has(String(section.dayId))) {
      errors.push(`Section ${index + 1} references unknown day "${section.dayId}".`);
    }
  });

  // Decision new-V: every program exercise must point at a Library entry that
  // exists somewhere - in the share, in the local Library or in the built-in
  // config - otherwise the import would produce a placeholder "Exercise" with
  // no technique content that the workout flow then logs against.
  const shareLibraryIds = new Set(libraryExercises.map((exercise) => String(exercise.id ?? "")));
  const localLibraryIds = new Set(
    asArray(readStorage(STORAGE_KEYS.exerciseLibrary, [])).map((exercise) => String(exercise?.id ?? "")),
  );

  programExercises.forEach((programExercise, index) => {
    const label = describeShareExercise(programExercise, index);

    if (!programExercise.id) {
      errors.push(`${label} has no id.`);
    }

    if (!programExercise.exerciseId) {
      errors.push(`${label} has no library exercise id.`);
    } else {
      const exerciseId = String(programExercise.exerciseId);

      if (
        !shareLibraryIds.has(exerciseId) &&
        !localLibraryIds.has(exerciseId) &&
        !getLegacyExerciseConfig(exerciseId)
      ) {
        errors.push(
          `${label} references library exercise "${exerciseId}", which is neither in the share nor in your Library.`,
        );
      }
    }

    if (!dayIds.has(String(programExercise.dayId))) {
      errors.push(`${label} references unknown day "${programExercise.dayId}".`);
    }

    collectProgramExerciseTargetErrors(programExercise).forEach((message) => {
      errors.push(`${label}: ${message}`);
    });

    collectProgramExerciseProfileErrors(programExercise).forEach((message) => {
      errors.push(`${label}: ${message}`);
    });
  });

  // Unknown envelope fields such as `draftMeta` (draftToShare provenance) are
  // ignored here and by importProgramShare.
  if (errors.length) {
    return { valid: false, error: errors.join(" "), errors };
  }

  return { valid: true, errors: [] };
}

export function importProgramShare(share) {
  const validation = validateProgramShareStrict(share);
  if (!validation.valid) {
    return { ...validation, ok: false, program: null, programId: null };
  }

  const createdAt = nowIso();
  const newProgramId = makeCopyId("program-import");
  const shareDays = asArray(share.days);
  // Ids are compared as strings, exactly like validateProgramShareStrict does,
  // so a share with numeric day ids and string dayId references never passes
  // validation and then imports as a program without exercises.
  const dayIds = new Set(shareDays.map((day) => String(day.id)));
  const shareSections = asArray(share.sections).filter(
    (section) => section && section.id && dayIds.has(String(section.dayId)),
  );
  const sectionIds = new Set(shareSections.map((section) => String(section.id)));
  const shareProgramExercises = asArray(share.programExercises).filter(
    (exercise) =>
      exercise && exercise.id && exercise.exerciseId && dayIds.has(String(exercise.dayId)),
  );
  const shareLibraryExercises = uniqueById(
    asArray(share.libraryExercises).filter((exercise) => exercise && exercise.id),
  );

  const dayIdMap = new Map(
    shareDays.map((day, index) => [String(day.id), `${newProgramId}:day-${index + 1}`]),
  );
  const sectionIdMap = new Map(
    shareSections.map((section, index) => [
      String(section.id),
      `${newProgramId}:section-${index + 1}`,
    ]),
  );

  const importedName = String(share.program.name).trim();
  const program = {
    id: newProgramId,
    name: importedName,
    nickname: String(share.program.nickname ?? "").trim() || importedName,
    description: String(share.program.description ?? ""),
    goal: String(share.program.goal ?? ""),
    isDefault: false,
    isArchived: false,
    importedAt: createdAt,
    createdAt,
    updatedAt: createdAt,
  };

  if (share.program.programProfile) {
    program.programProfile = cleanProgramProfile(share.program.programProfile);
  }

  if (Number.isInteger(share.program.cycleWeeks)) {
    program.cycleWeeks = share.program.cycleWeeks;
  }

  const importedDays = shareDays.map((day, index) => ({
    ...day,
    id: dayIdMap.get(String(day.id)),
    programId: newProgramId,
    orderIndex: day.orderIndex ?? index,
  }));
  const importedSections = shareSections.map((section) => ({
    ...section,
    id: sectionIdMap.get(String(section.id)),
    programId: newProgramId,
    dayId: dayIdMap.get(String(section.dayId)),
  }));
  const importedProgramExercises = shareProgramExercises.map((programExercise, index) => {
    const importedDayId = dayIdMap.get(String(programExercise.dayId));
    const sectionKey = String(programExercise.sectionId ?? "");

    return {
      ...withoutTargetChange(programExercise),
      id: `${newProgramId}:exercise-${index + 1}-${programExercise.exerciseId}`,
      programId: newProgramId,
      dayId: importedDayId,
      sectionId: sectionIds.has(sectionKey)
        ? sectionIdMap.get(sectionKey)
        : importedSections.find((section) => section.dayId === importedDayId)?.id ?? null,
    };
  });
  const importedState = {
    programId: newProgramId,
    lastCompletedDayId: null,
    nextRecommendedDayId: getFirstScheduledDayId(importedDays),
    currentWeek: 1,
    currentCycle: 1,
    lastWorkoutDate: null,
    updatedAt: createdAt,
  };

  // Only add library exercises that do not exist locally; never overwrite local content.
  const existingLibrary = asArray(readStorage(STORAGE_KEYS.exerciseLibrary, []));
  const existingLibraryIds = new Set(existingLibrary.map((exercise) => exercise.id));
  const newLibraryExercises = shareLibraryExercises.filter(
    (exercise) => !existingLibraryIds.has(exercise.id),
  );

  const entries = [
    { key: STORAGE_KEYS.programs, value: [...getAllPrograms(), program] },
    {
      key: STORAGE_KEYS.programDays,
      value: [...asArray(readStorage(STORAGE_KEYS.programDays, [])), ...importedDays],
    },
    {
      key: STORAGE_KEYS.programSections,
      value: [...asArray(readStorage(STORAGE_KEYS.programSections, [])), ...importedSections],
    },
    {
      key: STORAGE_KEYS.programExercises,
      value: [
        ...asArray(readStorage(STORAGE_KEYS.programExercises, [])),
        ...importedProgramExercises,
      ],
    },
  ];

  if (newLibraryExercises.length) {
    entries.push({
      key: STORAGE_KEYS.exerciseLibrary,
      value: [...existingLibrary, ...newLibraryExercises],
    });
  }

  entries.push({ key: STORAGE_KEYS.programStates, value: [...getProgramStates(), importedState] });

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      ok: false,
      valid: false,
      error: writeResult.error,
      errors: [writeResult.error],
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      rolledBack: writeResult.rolledBack,
      program: null,
      programId: null,
    };
  }

  return {
    ok: true,
    valid: true,
    errors: [],
    program,
    programId: newProgramId,
    importedDayCount: importedDays.length,
    importedExerciseCount: importedProgramExercises.length,
    addedLibraryExerciseCount: newLibraryExercises.length,
  };
}

/**
 * Decision 19.4-1: a duplicate starts fresh. Progression records are rebuilt
 * from the copied program targets with the base note and no provenance.
 */
function createFreshProgressionFromTarget(programExercise, createdAt) {
  return {
    id: makeProgressionId(programExercise.id),
    programId: programExercise.programId,
    programExerciseId: programExercise.id,
    lastRecommendedWeight: cleanWeight(programExercise.targetWeight),
    lastRecommendedReps: {
      min: programExercise.targetReps?.min ?? null,
      max: programExercise.targetReps?.max ?? null,
      label: programExercise.targetReps?.label ?? null,
    },
    lastRecommendedSets: programExercise.targetSets ?? null,
    lastTargetRPE: programExercise.targetRPE ?? null,
    recommendationNote: BASE_RECOMMENDATION_NOTE,
    sourceSessionId: null,
    sourcePlanGeneratedAt: null,
    updatedAt: createdAt,
  };
}

/**
 * Returns { ok: true, program, programId } or { ok: false, error, code, failedKey, program: null, programId: null }.
 * Writes every key in one batch: on failure no partial copy is left behind.
 */
export function duplicateProgram(programId) {
  const sourceProgram = getAllPrograms().find((program) => program.id === programId);
  if (!sourceProgram) {
    return { ok: false, error: "Program not found.", program: null, programId: null };
  }

  const createdAt = nowIso();
  const newProgramId = makeCopyId("program-copy");
  const sourceDays = getProgramDays(sourceProgram.id);
  const sourceSections = asArray(readStorage(STORAGE_KEYS.programSections, [])).filter(
    (section) => section.programId === sourceProgram.id,
  );
  const sourceProgramExercises = asArray(readStorage(STORAGE_KEYS.programExercises, [])).filter(
    (exercise) => exercise.programId === sourceProgram.id,
  );
  const sourceBaselines = asArray(readStorage(STORAGE_KEYS.baselines, [])).filter(
    (baseline) => baseline.programId === sourceProgram.id,
  );
  const dayIdMap = new Map(
    sourceDays.map((day, index) => [day.id, `${newProgramId}:day-${index + 1}`]),
  );
  const sectionIdMap = new Map(
    sourceSections.map((section, index) => [
      section.id,
      `${newProgramId}:section-${index + 1}`,
    ]),
  );
  const programExerciseIdMap = new Map(
    sourceProgramExercises.map((programExercise, index) => [
      programExercise.id,
      `${newProgramId}:exercise-${index + 1}-${programExercise.exerciseId}`,
    ]),
  );
  const duplicate = {
    ...sourceProgram,
    id: newProgramId,
    name: `Copy of ${getProgramDisplayNickname(sourceProgram)}`,
    nickname: `Copy of ${getProgramDisplayNickname(sourceProgram)}`,
    isDefault: false,
    isArchived: false,
    createdAt,
    updatedAt: createdAt,
  };
  const copiedDays = sourceDays.map((day) => ({
    ...day,
    id: dayIdMap.get(day.id),
    programId: newProgramId,
  }));
  const copiedSections = sourceSections.map((section) => ({
    ...section,
    id: sectionIdMap.get(section.id),
    programId: newProgramId,
    dayId: dayIdMap.get(section.dayId),
  }));
  const copiedProgramExercises = sourceProgramExercises.map((programExercise) => ({
    ...withoutTargetChange(programExercise),
    id: programExerciseIdMap.get(programExercise.id),
    programId: newProgramId,
    dayId: dayIdMap.get(programExercise.dayId),
    sectionId: sectionIdMap.get(programExercise.sectionId),
  }));
  const copiedBaselines = sourceBaselines
    .filter((baseline) => programExerciseIdMap.has(baseline.programExerciseId))
    .map((baseline) => {
      const programExerciseId = programExerciseIdMap.get(baseline.programExerciseId);
      return {
        ...baseline,
        id: makeBaselineId(programExerciseId),
        programId: newProgramId,
        programExerciseId,
        createdAt,
      };
    });
  const copiedProgressions = copiedProgramExercises.map((programExercise) =>
    createFreshProgressionFromTarget(programExercise, createdAt),
  );
  const copiedState = {
    programId: newProgramId,
    lastCompletedDayId: null,
    nextRecommendedDayId: getFirstScheduledDayId(copiedDays),
    currentWeek: 1,
    currentCycle: 1,
    lastWorkoutDate: null,
    updatedAt: createdAt,
  };

  const writeResult = writeStorageBatch([
    { key: STORAGE_KEYS.programs, value: [...getAllPrograms(), duplicate] },
    {
      key: STORAGE_KEYS.programDays,
      value: [...asArray(readStorage(STORAGE_KEYS.programDays, [])), ...copiedDays],
    },
    {
      key: STORAGE_KEYS.programSections,
      value: [...asArray(readStorage(STORAGE_KEYS.programSections, [])), ...copiedSections],
    },
    {
      key: STORAGE_KEYS.programExercises,
      value: [
        ...asArray(readStorage(STORAGE_KEYS.programExercises, [])),
        ...copiedProgramExercises,
      ],
    },
    {
      key: STORAGE_KEYS.baselines,
      value: [...asArray(readStorage(STORAGE_KEYS.baselines, [])), ...copiedBaselines],
    },
    {
      key: STORAGE_KEYS.programProgressions,
      value: [
        ...asArray(readStorage(STORAGE_KEYS.programProgressions, [])),
        ...copiedProgressions,
      ],
    },
    { key: STORAGE_KEYS.programStates, value: [...getProgramStates(), copiedState] },
  ]);

  if (!writeResult.ok) {
    return {
      ok: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      rolledBack: writeResult.rolledBack,
      program: null,
      programId: null,
    };
  }

  return { ok: true, program: duplicate, programId: newProgramId };
}

// ---------------------------------------------------------------------------
// Phase H2: program drafts -> program storage (decisions H2-1..H2-4)
// ---------------------------------------------------------------------------

const DRAFT_WRITE_STORAGE_KEYS = [
  STORAGE_KEYS.programs,
  STORAGE_KEYS.programDays,
  STORAGE_KEYS.programSections,
  STORAGE_KEYS.exerciseLibrary,
  STORAGE_KEYS.programExercises,
  STORAGE_KEYS.baselines,
  STORAGE_KEYS.programProgressions,
  STORAGE_KEYS.programStates,
];

function getCorruptKeys(keys) {
  return keys.filter((key) => readStorageResult(key, null).corrupt);
}

function corruptKeysResult(corruptKeys, extra = {}) {
  return {
    ok: false,
    error: `Unreadable data in ${corruptKeys.join(", ")}. Nothing was written.`,
    code: "corrupt",
    corruptKeys,
    ...extra,
  };
}

function draftValidationResult(validation, extra = {}) {
  const messages = validation.errors.map((entry) => entry.message);

  return {
    ok: false,
    error: messages.join(" "),
    errors: validation.errors,
    code: "invalid",
    ...extra,
  };
}

// Persisted records that still point at a program exercise / day id after the
// record itself was removed: workout sessions, workout drafts, baselines,
// progressions, program states and the day-keyed next plans. Such an id stays
// reserved, so a later apply never mints it again for a new occurrence that
// would silently inherit the removed one's history (H2-1: added ones are new).
const REFERENCED_ID_FIELDS = new Set(["programExerciseId", "dayId", "lastCompletedDayId", "nextRecommendedDayId"]);
const REFERENCED_ID_STORAGE_KEYS = [
  STORAGE_KEYS.sessions,
  STORAGE_KEYS.workoutDrafts,
  STORAGE_KEYS.baselines,
  STORAGE_KEYS.programProgressions,
  STORAGE_KEYS.programStates,
];

// Every key applyProgramDraft reads or writes: refused while any is unreadable.
const APPLY_DRAFT_GUARDED_STORAGE_KEYS = [
  ...new Set([...DRAFT_WRITE_STORAGE_KEYS, ...REFERENCED_ID_STORAGE_KEYS, STORAGE_KEYS.nextPlans]),
];

function collectReferencedIds(value, into, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) {
    return into;
  }

  if (Array.isArray(value)) {
    value.forEach((entry) => collectReferencedIds(entry, into, depth + 1));
    return into;
  }

  Object.entries(value).forEach(([field, entry]) => {
    if (REFERENCED_ID_FIELDS.has(field) && (typeof entry === "string" || typeof entry === "number") && String(entry)) {
      into.add(String(entry));
    } else if (entry && typeof entry === "object") {
      collectReferencedIds(entry, into, depth + 1);
    }
  });

  return into;
}

function getReferencedRecordIds() {
  const reserved = new Set();

  REFERENCED_ID_STORAGE_KEYS.forEach((key) => collectReferencedIds(readStorage(key, null), reserved));
  Object.keys(readStorage(STORAGE_KEYS.nextPlans, null) ?? {}).forEach((dayId) => reserved.add(String(dayId)));

  return reserved;
}

function uniqueId(candidate, taken) {
  let id = candidate;
  let suffix = 2;

  while (taken.has(id)) {
    id = `${candidate}-${suffix}`;
    suffix += 1;
  }

  taken.add(id);
  return id;
}

/**
 * Turns a (validated) draft into storage records for `programId`. `ids`
 * resolves the record ids: { day(draftDay, index), section(draftSection, dayId, sectionIndex),
 * exercise(draftExercise, ordinal) }. orderIndex follows the array order; an
 * exercise's orderIndex is day-wide (sections in order) because the day view
 * lists exercises by orderIndex. Warm-up stays on the day record. Pure.
 */
function buildProgramRecordsFromDraft(draft, programId, ids) {
  const days = [];
  const sections = [];
  const programExercises = [];
  const proposedById = new Map(
    asArray(draft.libraryExercises)
      .filter((entry) => entry && entry.id)
      .map((entry) => [String(entry.id), entry]),
  );
  const libraryExercises = new Map();
  let ordinal = 0;

  asArray(draft.days).forEach((draftDay, dayIndex) => {
    const dayId = ids.day(draftDay, dayIndex);
    const day = {
      id: dayId,
      programId,
      name: String(draftDay.name ?? "").trim(),
      focus: String(draftDay.focus ?? "").trim(),
      orderIndex: dayIndex,
    };
    const warmup = normalizeWarmup(draftDay.warmup);

    if (warmup) {
      day.warmup = warmup;
    }

    if (draftDay.isOptional) {
      day.isOptional = true;
    }

    if (String(draftDay.notes ?? "").trim()) {
      day.notes = String(draftDay.notes).trim();
    }

    days.push(day);

    let dayOrderIndex = 0;

    asArray(draftDay.sections).forEach((draftSection, sectionIndex) => {
      const sectionId = ids.section(draftSection, dayId, sectionIndex);

      sections.push({
        id: sectionId,
        programId,
        dayId,
        name: String(draftSection.name ?? "").trim() || "Main Work",
        orderIndex: sectionIndex,
      });

      asArray(draftSection.exercises).forEach((draftExercise) => {
        ordinal += 1;
        const exerciseId = String(draftExercise.exerciseId);
        const record = {
          id: ids.exercise(draftExercise, ordinal),
          programId,
          dayId,
          sectionId,
          exerciseId,
          orderIndex: dayOrderIndex,
          targetSets: draftExercise.targetSets,
          targetReps: {
            min: draftExercise.targetReps?.min ?? null,
            max: draftExercise.targetReps?.max ?? null,
            label: draftExercise.targetReps?.label ?? null,
          },
          targetWeight: cleanWeight(draftExercise.targetWeight),
          targetRPE: draftExercise.targetRPE,
          restTime: draftExercise.restTime,
          notes: String(draftExercise.notes ?? "").trim(),
          type: String(draftExercise.type ?? "").trim() || "hypertrophy",
          isOptional: Boolean(draftExercise.isOptional),
          loadType: draftExercise.loadType,
          weightMode: draftExercise.weightMode,
        };

        // Decision H2-4: reference text only, never a target or a recommendation.
        if (String(draftExercise.sourceWeight ?? "").trim()) {
          record.sourceWeight = String(draftExercise.sourceWeight).trim();
        }

        // Phase H5 (H5-1 / H5-3): persisted when the draft exercise carries
        // them (the draft normaliser does not keep them yet, see H5-3).
        if (isValidMeasurement(draftExercise.measurement)) {
          record.measurement = draftExercise.measurement;
        }

        if (typeof draftExercise.perSide === "boolean") {
          record.perSide = draftExercise.perSide;
        }

        const draftOverrides = cleanProfileOverrides(draftExercise.profileOverrides);

        if (draftOverrides && !collectProgramExerciseProfileErrors({ profileOverrides: draftOverrides }).length) {
          record.profileOverrides = draftOverrides;
        }

        dayOrderIndex += 1;
        programExercises.push(record);

        if (draftExercise.libraryStatus === "new" && !libraryExercises.has(exerciseId)) {
          // Whitelist copy: only technique/identity text reaches the Library,
          // whatever a component attached to the draft object (H2-3).
          const entry =
            normalizeDraftLibraryEntry(proposedById.get(exerciseId)) ??
            normalizeDraftLibraryEntry(draftExercise.newLibraryExercise);

          if (entry && entry.id === exerciseId) {
            libraryExercises.set(exerciseId, entry);
          }
        }
      });
    });
  });

  return { days, sections, programExercises, libraryExercises: [...libraryExercises.values()] };
}

/**
 * Decision H2-1. Saves a draft as a NEW inactive custom program (isDefault
 * false, isArchived false, fresh ProgramState, no baselines / progressions:
 * the targets are the fallback until a session earns a recommendation, exactly
 * like importProgramShare). Proposed Library entries are added add-only; an
 * existing entry is never overwritten. Every key is written in ONE batch.
 *
 * Returns { ok: true, programId, program, addedLibraryExerciseCount } or
 *         { ok: false, error, code, errors?, corruptKeys?, failedKey?, programId: null }.
 */
export function saveProgramDraft(draft) {
  const corruptKeys = getCorruptKeys(DRAFT_WRITE_STORAGE_KEYS);

  if (corruptKeys.length) {
    return corruptKeysResult(corruptKeys, { programId: null, program: null });
  }

  const validation = validateProgramDraft(draft);

  if (!validation.valid) {
    return draftValidationResult(validation, { programId: null, program: null });
  }

  const createdAt = nowIso();
  const programId = makeCopyId("program-draft");
  const records = buildProgramRecordsFromDraft(draft, programId, {
    day: (draftDay, index) => `${programId}:day-${index + 1}`,
    section: (draftSection, dayId, index) => `${dayId}:section-${index + 1}`,
    exercise: (draftExercise, ordinal) => `${programId}:exercise-${ordinal}-${draftExercise.exerciseId}`,
  });
  const name = String(draft.program?.name ?? "").trim();
  const program = {
    id: programId,
    name,
    nickname: String(draft.program?.nickname ?? "").trim() || name,
    description: String(draft.program?.description ?? "").trim(),
    goal: String(draft.program?.goal ?? "").trim(),
    isDefault: false,
    isArchived: false,
    createdAt,
    updatedAt: createdAt,
  };
  const programState = {
    programId,
    lastCompletedDayId: null,
    nextRecommendedDayId: getFirstScheduledDayId(records.days),
    currentWeek: 1,
    currentCycle: 1,
    lastWorkoutDate: null,
    updatedAt: createdAt,
  };
  const existingLibrary = asArray(readStorage(STORAGE_KEYS.exerciseLibrary, []));
  const existingLibraryIds = new Set(existingLibrary.map((exercise) => String(exercise.id)));
  const newLibraryExercises = records.libraryExercises.filter(
    (exercise) => !existingLibraryIds.has(String(exercise.id)),
  );

  const entries = [
    { key: STORAGE_KEYS.programs, value: [...getAllPrograms(), program] },
    {
      key: STORAGE_KEYS.programDays,
      value: [...asArray(readStorage(STORAGE_KEYS.programDays, [])), ...records.days],
    },
    {
      key: STORAGE_KEYS.programSections,
      value: [...asArray(readStorage(STORAGE_KEYS.programSections, [])), ...records.sections],
    },
    {
      key: STORAGE_KEYS.programExercises,
      value: [...asArray(readStorage(STORAGE_KEYS.programExercises, [])), ...records.programExercises],
    },
  ];

  if (newLibraryExercises.length) {
    entries.push({
      key: STORAGE_KEYS.exerciseLibrary,
      value: [...existingLibrary, ...newLibraryExercises],
    });
  }

  entries.push({ key: STORAGE_KEYS.programStates, value: [...getProgramStates(), programState] });

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      ok: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      rolledBack: writeResult.rolledBack,
      programId: null,
      program: null,
    };
  }

  return {
    ok: true,
    programId,
    program,
    dayCount: records.days.length,
    exerciseCount: records.programExercises.length,
    addedLibraryExerciseCount: newLibraryExercises.length,
  };
}

const DRAFT_PRESCRIPTION_COMPARE_FIELDS = [
  "exerciseId",
  "targetSets",
  "targetReps",
  "targetWeight",
  "targetRPE",
  "restTime",
  "loadType",
  "weightMode",
  // H5-17: the measurement is the unit of the prescription.
  "measurement",
];

function comparablePrescription(record, libraryExercise) {
  const profile = resolveProgramExerciseLoadProfile(record, libraryExercise);

  return {
    measurement: getMeasurementProfile(record).measurement,
    exerciseId: String(record.exerciseId ?? ""),
    targetSets: record.targetSets ?? null,
    // A label that only repeats the range ("8-12") equals no label: an AI
    // echo or share round trip that adds it is not a prescription change.
    targetReps: comparableTargetReps(record.targetReps),
    targetWeight: cleanWeight(record.targetWeight),
    targetRPE: record.targetRPE ?? null,
    restTime: record.restTime ?? null,
    loadType: profile.loadType,
    weightMode: profile.weightMode,
  };
}

function prescriptionChanged(existing, next, libraryById) {
  const before = comparablePrescription(existing, libraryById.get(String(existing.exerciseId)) ?? null);
  const after = comparablePrescription(next, libraryById.get(String(next.exerciseId)) ?? null);

  return DRAFT_PRESCRIPTION_COMPARE_FIELDS.some(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  );
}

/**
 * Decision H2-1. Applies a draft to the EXISTING custom program it edits
 * (draft.sourceProgramId; default programs are refused) in ONE batch:
 * - exercises whose draft id equals a stored programExerciseId AND still
 *   point at the same Library exercise keep that id (and their baseline);
 *   added ones get new ids; removed ones lose their baseline and progression
 *   rows. A kept id whose Library exercise changed (remap) is a remove + add:
 *   the old occurrence keeps its history under the old id, the new one
 *   starts from its targets (H2-5);
 * - a new id is never one that a session, draft, baseline, progression or
 *   state still references (a removed id stays retired);
 * - an exercise whose prescription changed (library id, sets, reps, weight,
 *   RPE, rest, loadType, weightMode) loses its stored progression (19.4-2),
 *   unchanged ones keep it;
 * - days / sections / orderIndex are rebuilt (day and section ids that still
 *   exist are kept), program id / createdAt / isArchived and the ProgramState
 *   are kept, except that lastCompletedDayId / nextRecommendedDayId pointing
 *   at a removed day become null / the first day;
 * - workout sessions are never touched.
 *
 * The pending next-plan entries live in App state: the caller runs
 * removeExerciseFromNextPlans for every id in removedProgramExerciseIds and
 * changedProgramExerciseIds.
 *
 * Returns { ok: true, programId, program, summary: { added, removed, changed, kept },
 *           removedProgramExerciseIds, changedProgramExerciseIds, removedDayIds,
 *           addedLibraryExerciseCount }
 *      or { ok: false, error, code, errors?, corruptKeys?, failedKey?, programId }.
 */
export function applyProgramDraft(draft) {
  const programId = String(draft?.sourceProgramId ?? "").trim();
  // Before the lookup: an unreadable programs key must report "corrupt",
  // not "not found" from the empty fallback (new-U). The keys that reserve
  // retired ids (H2-6: sessions, workout drafts, next plans) count too: an
  // unreadable sessions key would otherwise reserve nothing, and a minted id
  // could re-attach the quarantined history once the user restores it.
  const corruptKeys = getCorruptKeys(APPLY_DRAFT_GUARDED_STORAGE_KEYS);

  if (corruptKeys.length) {
    return corruptKeysResult(corruptKeys, { programId: programId || null });
  }

  const program = programId ? getAllPrograms().find((entry) => entry.id === programId) : null;

  if (!program) {
    return {
      ok: false,
      error: "The draft does not edit an existing program.",
      code: "not-found",
      programId: programId || null,
    };
  }

  if (program.isDefault || program.id === DEFAULT_PROGRAM_ID) {
    return {
      ok: false,
      error: "Default programs are protected. Duplicate the program first.",
      code: "protected",
      programId,
    };
  }

  const validation = validateProgramDraft(draft);

  if (!validation.valid) {
    return draftValidationResult(validation, { programId });
  }

  const updatedAt = nowIso();
  const allDays = asArray(readStorage(STORAGE_KEYS.programDays, []));
  const allSections = asArray(readStorage(STORAGE_KEYS.programSections, []));
  const allExercises = asArray(readStorage(STORAGE_KEYS.programExercises, []));
  const existingDayIds = new Set(allDays.filter((day) => day.programId === programId).map((day) => String(day.id)));
  const existingSectionIds = new Set(
    allSections.filter((section) => section.programId === programId).map((section) => String(section.id)),
  );
  const existingExerciseById = new Map(
    allExercises
      .filter((exercise) => exercise.programId === programId)
      .map((exercise) => [String(exercise.id), exercise]),
  );
  const referencedIds = getReferencedRecordIds();
  const takenDayIds = new Set([...allDays.map((day) => String(day.id)), ...referencedIds]);
  const takenSectionIds = new Set(allSections.map((section) => String(section.id)));
  const takenExerciseIds = new Set([...allExercises.map((exercise) => String(exercise.id)), ...referencedIds]);
  const keepsStoredIdentity = (draftExercise) => {
    const existing = existingExerciseById.get(String(draftExercise.id));
    // H2-5: same occurrence only while it is the same Library exercise.
    return Boolean(existing) && String(existing.exerciseId ?? "") === String(draftExercise.exerciseId ?? "");
  };

  const records = buildProgramRecordsFromDraft(draft, programId, {
    day: (draftDay, index) =>
      existingDayIds.has(String(draftDay.id))
        ? String(draftDay.id)
        : uniqueId(`${programId}:day-${index + 1}`, takenDayIds),
    section: (draftSection, dayId, index) =>
      existingSectionIds.has(String(draftSection.id))
        ? String(draftSection.id)
        : uniqueId(`${dayId}:section-${index + 1}`, takenSectionIds),
    exercise: (draftExercise, ordinal) =>
      keepsStoredIdentity(draftExercise)
        ? String(draftExercise.id)
        : uniqueId(`${programId}:exercise-${ordinal}-${draftExercise.exerciseId}`, takenExerciseIds),
  });

  const existingLibrary = asArray(readStorage(STORAGE_KEYS.exerciseLibrary, []));
  const libraryById = new Map(existingLibrary.map((exercise) => [String(exercise.id), exercise]));
  const keptIds = new Set();
  const changedIds = [];
  let addedCount = 0;

  const nextProgramExercises = records.programExercises.map((record) => {
    const existing = existingExerciseById.get(record.id);
    const isChanged = Boolean(existing) && prescriptionChanged(existing, record, libraryById);

    if (!existing) {
      addedCount += 1;
      return record;
    }

    keptIds.add(record.id);

    if (isChanged) {
      changedIds.push(record.id);
    }

    const merged = { ...existing, ...record };

    if (!record.sourceWeight) {
      delete merged.sourceWeight;
    }

    // H5-19: the draft carries the coach profile; a draft exercise without
    // the key cleared it (back to inference / classification).
    ["measurement", "perSide", "profileOverrides"].forEach((field) => {
      if (!hasOwn(record, field)) {
        delete merged[field];
      }
    });

    return isChanged ? stampTargetChange(merged, updatedAt) : merged;
  });
  const removedIds = [...existingExerciseById.keys()].filter((id) => !keptIds.has(id));
  const removedIdSet = new Set(removedIds);
  const progressionResetIds = new Set([...removedIds, ...changedIds]);
  const newDayIds = new Set(records.days.map((day) => day.id));
  const removedDayIds = [...existingDayIds].filter((id) => !newDayIds.has(id));

  const nextLibraryExercises = records.libraryExercises.filter(
    (exercise) => !libraryById.has(String(exercise.id)),
  );
  const baselines = getBaselines();
  const nextBaselines = baselines.filter(
    (baseline) => !(baseline.programId === programId && removedIdSet.has(String(baseline.programExerciseId))),
  );
  const progressions = getProgramProgressions();
  const nextProgressions = progressions.filter(
    (progression) =>
      !(progression.programId === programId && progressionResetIds.has(String(progression.programExerciseId))),
  );

  const programs = getAllPrograms();
  const programIndex = programs.findIndex((entry) => entry.id === programId);
  const name = String(draft.program?.name ?? "").trim() || program.name;
  const nextPrograms = [...programs];
  nextPrograms[programIndex] = {
    ...program,
    name,
    nickname: String(draft.program?.nickname ?? "").trim() || name,
    description: String(draft.program?.description ?? "").trim(),
    goal: String(draft.program?.goal ?? "").trim(),
    updatedAt,
  };

  const entries = [
    { key: STORAGE_KEYS.programs, value: nextPrograms },
    {
      key: STORAGE_KEYS.programDays,
      value: [...allDays.filter((day) => day.programId !== programId), ...records.days],
    },
    {
      key: STORAGE_KEYS.programSections,
      value: [...allSections.filter((section) => section.programId !== programId), ...records.sections],
    },
    {
      key: STORAGE_KEYS.programExercises,
      value: [...allExercises.filter((exercise) => exercise.programId !== programId), ...nextProgramExercises],
    },
  ];

  if (nextLibraryExercises.length) {
    entries.push({ key: STORAGE_KEYS.exerciseLibrary, value: [...existingLibrary, ...nextLibraryExercises] });
  }

  if (nextBaselines.length !== baselines.length) {
    entries.push({ key: STORAGE_KEYS.baselines, value: nextBaselines });
  }

  if (nextProgressions.length !== progressions.length) {
    entries.push({ key: STORAGE_KEYS.programProgressions, value: nextProgressions });
  }

  // Decision H5-6: a prescription change or a removal ends the exercise's
  // hold / manual override, in the same batch.
  const overrideRemoval = removeOverrideRecords(getProgramOverrides(), [...progressionResetIds], programId);

  if (overrideRemoval.removed) {
    entries.push({ key: STORAGE_KEYS.programOverrides, value: overrideRemoval.records });
  }

  const states = getProgramStates();
  const stateIndex = states.findIndex((state) => state.programId === programId);

  if (stateIndex >= 0) {
    const state = states[stateIndex];
    const statePatch = {};

    if (state.lastCompletedDayId && !newDayIds.has(String(state.lastCompletedDayId))) {
      statePatch.lastCompletedDayId = null;
    }

    // Decision H5-5 / H5-53: an optional day is never "up next", so a
    // pointer on a day that was removed OR is optional now moves to the next
    // scheduled day in program order.
    const repointedDayId = getScheduledDayIdFrom(records.days, state.nextRecommendedDayId);

    if (repointedDayId !== (state.nextRecommendedDayId ?? null)) {
      statePatch.nextRecommendedDayId = repointedDayId;
    }

    if (Object.keys(statePatch).length) {
      const nextStates = [...states];
      nextStates[stateIndex] = { ...state, ...statePatch, updatedAt };
      entries.push({ key: STORAGE_KEYS.programStates, value: nextStates });
    }
  }

  const writeResult = writeStorageBatch(entries);

  if (!writeResult.ok) {
    return {
      ok: false,
      error: writeResult.error,
      code: writeResult.code,
      failedKey: writeResult.failedKey,
      rolledBack: writeResult.rolledBack,
      programId,
    };
  }

  return {
    ok: true,
    programId,
    program: nextPrograms[programIndex],
    summary: {
      added: addedCount,
      removed: removedIds.length,
      changed: changedIds.length,
      kept: keptIds.size - changedIds.length,
    },
    removedProgramExerciseIds: removedIds,
    changedProgramExerciseIds: changedIds,
    removedDayIds,
    addedLibraryExerciseCount: nextLibraryExercises.length,
  };
}

// ---------------------------------------------------------------------------
// Saved drafts (decision H2-3): at most MAX_STORED_PROGRAM_DRAFTS entries
// { draftId, origin, sourceProgramId, updatedAt, draft } under
// PROGRAM_DRAFTS_STORAGE_KEY. A stored draft is the whitelist-normalised
// draft only: never a raw upload, image data or the Gemini key.
// ---------------------------------------------------------------------------

function readStoredDraftEntries() {
  return asArray(readStorage(PROGRAM_DRAFTS_STORAGE_KEY, [])).filter(
    (entry) => entry && typeof entry === "object" && entry.draftId && entry.draft && typeof entry.draft === "object",
  );
}

function byUpdatedAtDesc(left, right) {
  return String(right.updatedAt ?? "").localeCompare(String(left.updatedAt ?? ""));
}

/**
 * Returns { ok: true, draftId, storedCount, droppedDraftIds, droppedDrafts } or
 *         { ok: false, error, code }.
 * Upserts by draftId, newest first, and drops the oldest beyond the cap;
 * droppedDrafts lists them as { draftId, origin, programName }.
 */
export function saveDraftToStorage(draft) {
  if (readStorageResult(PROGRAM_DRAFTS_STORAGE_KEY, null).corrupt) {
    return corruptKeysResult([PROGRAM_DRAFTS_STORAGE_KEY]);
  }

  if (!draft || typeof draft !== "object") {
    return { ok: false, error: "There is no draft to save.", code: "invalid" };
  }

  const clean = normalizeProgramDraft(draft, { keepNulls: true });
  const serialized = JSON.stringify(clean);

  if (serialized.length > MAX_STORED_PROGRAM_DRAFT_BYTES) {
    return {
      ok: false,
      error: "This draft is too large to keep. Drafts hold program text only, not source files.",
      code: "too-large",
    };
  }

  const updatedAt = nowIso();
  const entry = {
    draftId: clean.draftId,
    origin: clean.origin,
    sourceProgramId: clean.sourceProgramId,
    updatedAt,
    draft: { ...clean, updatedAt },
  };
  const others = readStoredDraftEntries().filter((stored) => stored.draftId !== clean.draftId);
  const ordered = [entry, ...others].sort(byUpdatedAtDesc);
  const kept = ordered.slice(0, MAX_STORED_PROGRAM_DRAFTS);
  // Beyond the cap the oldest entries go; the caller gets their ids and
  // names so the eviction can be told to the user instead of happening silently.
  const droppedDrafts = ordered.slice(MAX_STORED_PROGRAM_DRAFTS).map((stored) => ({
    draftId: stored.draftId,
    origin: stored.origin ?? stored.draft?.origin ?? "blank",
    programName: String(stored.draft?.program?.name ?? "").trim(),
  }));
  const droppedDraftIds = droppedDrafts.map((stored) => stored.draftId);
  const writeResult = writeStorage(PROGRAM_DRAFTS_STORAGE_KEY, kept);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code };
  }

  return { ok: true, draftId: clean.draftId, storedCount: kept.length, droppedDraftIds, droppedDrafts };
}

/**
 * Newest first: [{ draftId, origin, sourceProgramId, updatedAt, programName, dayCount, exerciseCount }].
 */
export function listStoredDrafts() {
  return readStoredDraftEntries()
    .sort(byUpdatedAtDesc)
    .map((entry) => {
      const days = asArray(entry.draft.days);

      return {
        draftId: entry.draftId,
        origin: entry.origin ?? entry.draft.origin ?? "blank",
        sourceProgramId: entry.sourceProgramId ?? entry.draft.sourceProgramId ?? null,
        updatedAt: entry.updatedAt ?? entry.draft.updatedAt ?? null,
        programName: String(entry.draft.program?.name ?? "").trim(),
        dayCount: days.length,
        exerciseCount: days.reduce(
          (total, day) =>
            total +
            asArray(day?.sections).reduce((dayTotal, section) => dayTotal + asArray(section?.exercises).length, 0),
          0,
        ),
      };
    });
}

/** The normalised draft, or null when no draft has that id. */
export function loadStoredDraft(draftId) {
  const entry = readStoredDraftEntries().find((stored) => stored.draftId === draftId);
  return entry ? normalizeProgramDraft(entry.draft, { keepNulls: true }) : null;
}

/** Returns { ok: true, removed } or { ok: false, error, code }. */
export function deleteStoredDraft(draftId) {
  if (readStorageResult(PROGRAM_DRAFTS_STORAGE_KEY, null).corrupt) {
    return corruptKeysResult([PROGRAM_DRAFTS_STORAGE_KEY]);
  }

  const entries = readStoredDraftEntries();
  const remaining = entries.filter((stored) => stored.draftId !== draftId);

  if (remaining.length === entries.length) {
    return { ok: true, removed: false };
  }

  const writeResult = writeStorage(PROGRAM_DRAFTS_STORAGE_KEY, remaining);

  if (!writeResult.ok) {
    return { ok: false, error: writeResult.error, code: writeResult.code };
  }

  return { ok: true, removed: true };
}
