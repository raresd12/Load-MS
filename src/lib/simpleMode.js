// Simple view (decisions LS-1 to LS-7): everyday words over the same data.
// Pure helpers: which view a device starts in, the effort words and the RPE
// they store, plain sentences for the engine's decisions, and the plan the
// first-run questions lead to. Nothing here recommends a load: the engine in
// progression.js stays the only source (this file only words its decision).
// Fixture: scripts/verify-simple-mode.mjs.
import { getStarterProgram, starterPrograms } from "../config/starterPrograms.js";
import { DEFAULT_PROGRAM_ID } from "./programStorage.js";
import { resolveRestSeconds } from "./rest.js";
import { isBodyweightText } from "./sessionLog.js";
import { isBlank, numberValue } from "./sessionNormalize.js";
import { formatSetTargetLabel, getSetEntryProfile } from "./setEntryView.js";

export const VIEW_MODES = Object.freeze({ simple: "simple", detailed: "detailed" });

function hasEntries(value) {
  return Array.isArray(value) ? value.length > 0 : Boolean(value) && Object.keys(value).length > 0;
}

/**
 * True when this device has never been used: nothing logged, no check-in, no
 * draft, no program of the person's own, no other active program and no
 * account. Only such a device sees the first-run questions.
 */
export function isFreshDevice({ sessions, readinessByDate, workoutDrafts, programs, activeProgramId, hasAccount = false } = {}) {
  return (
    !hasAccount &&
    !hasEntries(sessions) &&
    !hasEntries(readinessByDate) &&
    !hasEntries(workoutDrafts) &&
    !(programs ?? []).some((program) => !program.isDefault) &&
    (!activeProgramId || activeProgramId === DEFAULT_PROGRAM_ID)
  );
}

/** The stored choice wins; without one a used device keeps the detailed view it always had. */
export function resolveViewMode(appUiState, isFresh) {
  const stored = appUiState?.viewMode;

  if (stored === VIEW_MODES.simple || stored === VIEW_MODES.detailed) {
    return stored;
  }

  return isFresh ? VIEW_MODES.simple : VIEW_MODES.detailed;
}

export function shouldShowOnboarding(appUiState, isFresh) {
  return isFresh && !appUiState?.onboarding?.completedAt;
}

// ---------------------------------------------------------------------------
// Effort in words
// ---------------------------------------------------------------------------

/** One set: `rpe` is what is stored, `left` the reps the person still had in them. */
export const SET_EFFORTS = Object.freeze([
  Object.freeze({ rpe: 6, label: "Very easy", left: "4+ left" }),
  Object.freeze({ rpe: 7, label: "Easy", left: "3 left" }),
  Object.freeze({ rpe: 8, label: "Good", left: "2 left" }),
  Object.freeze({ rpe: 9, label: "Hard", left: "1 left" }),
  Object.freeze({ rpe: 10, label: "Max", left: "0 left" }),
]);

/**
 * The whole workout. It has its own scale: the engine holds every increase
 * from a session score of 9, so a normal "Hard" workout must stay below it.
 */
export const SESSION_EFFORTS = Object.freeze([
  Object.freeze({ rpe: 4, label: "Very easy" }),
  Object.freeze({ rpe: 6, label: "Easy" }),
  Object.freeze({ rpe: 7, label: "Good" }),
  Object.freeze({ rpe: 8, label: "Hard" }),
  Object.freeze({ rpe: 9, label: "Too much" }),
]);

/** The option closest to a stored RPE (the harder one on a tie), or null. */
export function findEffort(rpe, efforts = SET_EFFORTS) {
  const value = numberValue(rpe, NaN);

  if (!Number.isFinite(value)) {
    return null;
  }

  return efforts.reduce((best, option) =>
    Math.abs(option.rpe - value) <= Math.abs(best.rpe - value) ? option : best,
  );
}

export function describeEffort(rpe, efforts = SET_EFFORTS) {
  return findEffort(rpe, efforts)?.label ?? "Not set";
}

// ---------------------------------------------------------------------------
// Prescription and decision in plain words
// ---------------------------------------------------------------------------

/** "10-12 reps", "20-40 sec", "8 reps each side". */
export function formatSimpleTarget(prescription, exercise) {
  const profile = getSetEntryProfile(exercise);
  const label = formatSetTargetLabel(prescription, profile);

  if (!label) {
    return "as many as you can";
  }

  if (/fail|amrap/i.test(label)) {
    return "as many as you can";
  }

  const eachSide = profile.perSide ? " each side" : "";
  const count = label.replace(/\/side$/, "").replace(/ s$/, " sec");
  return profile.measurement === "reps" && /^[\d\s–-]+$/.test(count) ? `${count} reps${eachSide}` : `${count}${eachSide}`;
}

export function formatSimplePlan(prescription, exercise) {
  const sets = numberValue(prescription?.sets, 0);
  return `${sets} ${sets === 1 ? "set" : "sets"} of ${formatSimpleTarget(prescription, exercise)}`;
}

function formatKgNumber(value) {
  return String(Math.round(value * 100) / 100);
}

/** "Bodyweight", "20 kg each", "Bodyweight + 5 kg", "" when no weight is known yet. */
export function formatSimpleWeight(weight, exercise) {
  const profile = getSetEntryProfile(exercise);
  const added = profile.loadType === "optionalExternal" || profile.weightMode === "additional load";

  if (profile.loadType === "bodyweight" || (!isBlank(weight) && isBodyweightText(weight))) {
    return "Bodyweight";
  }

  const value = numberValue(weight, NaN);

  if (!Number.isFinite(value)) {
    return profile.loadType === "optionalExternal" ? "Bodyweight" : "";
  }

  if (added) {
    return value > 0 ? `Bodyweight + ${formatKgNumber(value)} kg` : "Bodyweight";
  }

  return `${formatKgNumber(value)} kg${profile.weightMode === "per dumbbell" ? " each" : ""}`;
}

const DECISION_TEXT = Object.freeze({
  increase_load: "You earned it: a bit more weight this time.",
  increase_reps: "Same weight. Try to add a rep where it feels clean.",
  increase_time: "Try to go a little longer this time.",
  increase_distance: "Try to go a little further this time.",
  hold: "Repeat this one and make it feel smoother.",
  reduce_load: "A little lighter this time, so every rep feels good.",
  reduce_volume: "One set less this time, to help you recover.",
});

const PAIN_TEXT = "You marked pain here last time, so nothing was added. Stop if it hurts.";
const FIRST_TIME_TEXT = "First time? Start light. The last rep should feel like you could do 2 more.";

/**
 * One friendly sentence for what the engine decided, or "" when there is
 * nothing to say. `recommendation` is the resolved prescription or a plan entry.
 */
export function describeRecommendation(recommendation, exercise) {
  if (recommendation?.override) {
    return "You set these numbers yourself.";
  }

  if (recommendation?.deload) {
    return "Lighter on purpose, so you can recover.";
  }

  // Lighter weights after a long break say why (decision V1-B1).
  if (recommendation?.comeback) {
    return recommendation.comeback.message;
  }

  if ((recommendation?.warnings ?? []).some((warning) => /pain/i.test(String(warning)))) {
    return PAIN_TEXT;
  }

  if (!formatSimpleWeight(recommendation?.recommendedWeight, exercise)) {
    return FIRST_TIME_TEXT;
  }

  return DECISION_TEXT[recommendation?.decision] ?? "";
}

/** Up to `limit` "what changes next time" lines of a generated plan; increases first. */
export function buildNextTimeLines(plan, day, limit = 3) {
  const order = ["increase_load", "increase_reps", "increase_time", "increase_distance", "reduce_load", "reduce_volume"];

  return (plan?.exercises ?? [])
    .map((entry) => {
      const exercise = day?.exercises?.find((candidate) => candidate.id === entry.exerciseId);
      const rank = order.indexOf(entry.decision);
      return exercise && rank >= 0
        ? { key: exercise.id, rank, name: exercise.name, text: describeRecommendation(entry, exercise), weight: entry.decision === "increase_load" || entry.decision === "reduce_load" ? formatSimpleWeight(entry.recommendedWeight, exercise) : "" }
        : null;
    })
    .filter((line) => line?.text)
    .sort((left, right) => left.rank - right.rank)
    .slice(0, limit);
}

/** Rough length of a workout in minutes: sets, their rests and the warm-up, to the nearest 5. */
export function estimateWorkoutMinutes(plan) {
  const seconds = (plan?.exercises ?? []).reduce(
    (total, entry) => total + numberValue(entry.sets, 0) * (45 + resolveRestSeconds(entry.restSeconds).seconds),
    0,
  );
  return seconds ? Math.max(10, Math.round((seconds / 60 + 5) / 5) * 5) : 0;
}

/** validateDraft's messages without the training jargon. */
export function toPlainError(message) {
  return String(message ?? "")
    .replace("Session RPE needs a 1-10 score.", "Tell us how the whole workout felt.")
    .replace("enter set RPE.", "tap how hard it was.")
    .replace(/set RPE was entered without \w+\./, "this set is not finished.")
    .replace("set RPE must be 1-10 in .5 steps.", "tap how hard it was.")
    .replace("enter kg or BW.", "enter the weight.")
    .replace("enter a valid kg value or BW.", "enter the weight.")
    .replace(/kg\/BW was entered without (\w+)\./, "enter the $1.")
    .replace("+kg must be a number or blank.", "Enter the added weight as a number.")
    .replace("Kg must be a valid number or BW.", "Enter the weight as a number.")
    .replace("Log at least one complete set before generating recommendations.", "Save at least one set first.");
}

/** The problems of validateDraftDetailed in plain words; two that read the same are listed once. */
export function toPlainProblems(problems) {
  const byMessage = new Map();

  for (const problem of problems) {
    const message = toPlainError(problem.message);

    if (!byMessage.has(message)) {
      byMessage.set(message, { ...problem, message });
    }
  }

  return [...byMessage.values()];
}

// ---------------------------------------------------------------------------
// Week goal
// ---------------------------------------------------------------------------

/** Workouts saved since Monday 00:00 local time. */
export function countWorkoutsThisWeek(sessions, now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  return (sessions ?? []).filter((session) => {
    const time = new Date(session?.date).getTime();
    return Number.isFinite(time) && time >= monday && time <= now.getTime();
  }).length;
}

/** Days a week the person aims for: a starter plan's own number, else the training days of the program. */
export function getWeeklyGoal(program, days) {
  const starter = getStarterProgram(program?.id);
  const trainingDays = (days ?? []).filter((day) => day.type !== "recovery" && !day.isOptional).length;
  return starter?.daysPerWeek ?? (Math.min(7, trainingDays) || 3);
}

// ---------------------------------------------------------------------------
// First-run questions
// ---------------------------------------------------------------------------

export const EXPERIENCE_LEVELS = Object.freeze([
  Object.freeze({ id: "new", label: "I'm just starting", detail: "New to the gym, or back after a long break", days: Object.freeze([2, 3]) }),
  Object.freeze({ id: "some", label: "I've trained before", detail: "I know the basic machines and moves", days: Object.freeze([2, 3, 4]) }),
  Object.freeze({ id: "advanced", label: "I train seriously", detail: "I want every number and setting", days: Object.freeze([3, 4, 5]) }),
]);

/** -> { programId, viewMode } for the two answers. */
export function pickPlan(levelId, daysPerWeek) {
  const viewMode = levelId === "advanced" ? VIEW_MODES.detailed : VIEW_MODES.simple;
  const starter = starterPrograms.find((program) => program.daysPerWeek === daysPerWeek);
  return { programId: starter?.id ?? DEFAULT_PROGRAM_ID, viewMode };
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

/**
 * Best weight per exercise and how much it grew since its first workout,
 * biggest gain first. `setRecords` comes from buildProgressAnalytics. Added
 * loads (bodyweight + kg) are left out: "5 kg" would not mean the weight moved.
 */
export function buildWeightGains(setRecords, limit = 6) {
  const byExercise = new Map();

  for (const set of setRecords ?? []) {
    if (!set.completed || !Number.isFinite(set.weight) || set.weight <= 0 || !set.reps || set.weightMode === "additional load") {
      continue;
    }

    // The weight mode is part of the key: a dumbbell and a total are not compared.
    const key = `${set.exerciseName}|${set.weightMode ?? "kg"}`;
    const time = new Date(set.date).getTime();
    const entry = byExercise.get(key) ?? { key, name: set.exerciseName, firstTime: Infinity, first: 0, best: 0 };

    if (time < entry.firstTime) {
      entry.firstTime = time;
      entry.first = set.weight;
    } else if (time === entry.firstTime) {
      entry.first = Math.max(entry.first, set.weight);
    }

    entry.best = Math.max(entry.best, set.weight);
    byExercise.set(key, entry);
  }

  return [...byExercise.values()]
    .map(({ key, name, first, best }) => ({ key, name, best, gain: Math.round((best - first) * 100) / 100 }))
    .sort((left, right) => right.gain - left.gain || right.best - left.best)
    .slice(0, limit);
}
