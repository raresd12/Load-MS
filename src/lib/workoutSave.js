// Save Workout assembly (H4 fix round 3, decision H4-14). The pure part of
// App.jsx `saveWorkout`, moved as it was: the session record, the plan the
// engine generates from it, and the next values of sessions / nextPlans /
// workoutDrafts / program state. Nothing here writes storage or touches React
// state (a late workout and an exercise that left the program read the
// program's own records): App.jsx validates the draft first, passes the
// bundle's `persistArgs` to `persistWorkoutSave` (one checked batch) and only
// then updates state. Fixture: scripts/verify-session-h4-repeat.mjs.
import { workoutProgram } from "../config/workoutProgram.js";
import { createId, getLocalDateKey } from "./date.js";
import { findLatestSession, keepNewerTargets, sortSessionsByDate } from "./historyChange.js";
import { generateNextPlan, getPlanForDay, interpretWellness } from "./progression.js";
import {
  deriveProgramStatePatchFromSessions,
  describeRemovedProgramExercise,
  isLaterThan,
} from "./programStorage.js";
import { getSessionAnalytics } from "./sessionAnalytics.js";
import { buildPlannedExercisesSnapshot, buildResolvedPlan, getRetainedSessionExercises } from "./sessionEdit.js";
import {
  createNeutralReadiness,
  createWorkoutSetLogs,
  getRetainedDraftEntries,
  isBlank,
  normalizeExerciseLogs,
  normalizeWellness,
  numberValue,
} from "./sessionNormalize.js";
import { resolveWorkoutDate } from "./workoutDraft.js";

export const WORKOUT_SESSION_SCHEMA_VERSION = 6;

/**
 * buildWorkoutSaveBundle({
 *   day,             // the selected program day view model
 *   draft,           // the validated Workout Log draft
 *   plan,            // the RESOLVED plan of the day (decision 19.4-2), what the log showed
 *   sessions,        // saved sessions before this save (newest first)
 *   nextPlans,       // stored nextPlans object before this save
 *   workoutDrafts,   // stored workoutDrafts object before this save
 *   draftKey,        // key of the draft being saved (removed from workoutDrafts)
 *   program,         // active program or null
 *   programDays,     // day view models of the active program (next recommended day, week / cycle)
 *   readinessEntry,  // today's readiness check-in or null
 *   readinessByDate, // every check-in by local date key: a workout of an earlier
 *                    // day takes the check-in of that day
 *   draftEntry,      // stored entry of the draft (default: workoutDrafts[draftKey])
 *   todayDateKey,    // local date key (decision H4-2)
 *   now,             // Date of the save (default: new Date())
 *   id,              // session id (default: createId())
 * })
 *
 * Repeat-session rule (H4-14): every save is a NEW session with its own id,
 * prepended to `sessions`; an earlier session of the same program + day (same
 * date or not) is never replaced, merged or modified. The engine receives the
 * earlier sessions as history, and the generated plan replaces
 * `nextPlans[day.id]`.
 *
 * Late rule: a draft started on an earlier day is saved with the day it was
 * done (resolveWorkoutDate) and that day's check-in. It takes its place by date
 * in `sessions`. When a newer session of the same program + day exists, the
 * next plan is rebuilt from that newer session, with the late one as history;
 * a target changed after the source session stays (keepNewerTargets). A manual
 * override, hold or deload set after the workout was done is not part of it:
 * the session does not carry it and does not use up one of its sessions.
 *
 * Exercises logged in the draft that the day no longer has are saved with the
 * session (log, set rows, analytics); they get no plan.
 */
export function buildWorkoutSaveBundle({
  day,
  draft,
  plan,
  sessions = [],
  nextPlans = {},
  workoutDrafts = {},
  draftKey,
  program = null,
  programDays = [],
  readinessEntry = null,
  readinessByDate = null,
  draftEntry = workoutDrafts?.[draftKey] ?? null,
  todayDateKey,
  now = new Date(),
  id = createId(),
}) {
  const programId = program?.id ?? null;
  // The stored entry fills in what an open Workout Log no longer holds.
  const storedExercises = draftEntry?.status === "completed" ? {} : draftEntry?.draft?.exercises ?? {};
  const fullDraft = { ...draft, exercises: { ...storedExercises, ...draft.exercises } };
  const retainedExercises = getRetainedDraftEntries(day, fullDraft).map(([exerciseId, draftExercise]) =>
    describeRetainedExercise(exerciseId, draftExercise, programDays, sessions),
  );
  retainedExercises.forEach(({ id: exerciseId }) => {
    const { notes = "", painFlag = false, sets } = fullDraft.exercises[exerciseId];
    fullDraft.exercises[exerciseId] = { notes, painFlag, sets: Array.isArray(sets) ? sets : [] };
  });
  // What is recorded: the day's exercises, then the ones that left the program.
  const loggedDay = { ...day, exercises: [...day.exercises, ...retainedExercises] };
  const workoutDate = resolveWorkoutDate({ draftEntry, draftKey, todayDateKey, now });
  const { dateKey: readinessDate, entry: checkIn } = workoutDate.isLate
    ? findLateCheckIn(workoutDate, readinessByDate, readinessEntry)
    : { dateKey: todayDateKey, entry: readinessEntry };
  const readinessSnapshot = checkIn
    ? {
        ...checkIn,
        wellness: normalizeWellness(checkIn.wellness),
        readiness: checkIn.readiness ?? interpretWellness(checkIn.wellness),
      }
    : null;
  const normalizedWellness = readinessSnapshot?.wellness ?? null;
  const readinessSummary = readinessSnapshot?.readiness ?? createNeutralReadiness();

  // The planned snapshot uses the same resolver as Workouts / Workout Log so
  // history compares against what was actually shown (decision 19.4-2).
  const { day: planDay, plan: sessionPlan } = workoutDate.isLate
    ? getPrescriptionOfDate({ day, plan, programId, storedPlan: nextPlans[day.id], sessions, date: workoutDate.date })
    : { day, plan };
  const plannedExercises = buildPlannedExercisesSnapshot(planDay, sessionPlan);
  const normalizedExerciseLogs = normalizeExerciseLogs(loggedDay, fullDraft.exercises);
  // The program no longer names a removed exercise, so its log does.
  retainedExercises.filter((exercise) => exercise.name).forEach(({ id: exerciseId, name }) => {
    normalizedExerciseLogs[exerciseId].name = name;
  });
  const workoutSets = createWorkoutSetLogs({
    sessionId: id,
    programId,
    day: loggedDay,
    plan: sessionPlan,
    draft: fullDraft,
  });

  const session = {
    id,
    schemaVersion: WORKOUT_SESSION_SCHEMA_VERSION,
    appVersion: workoutProgram.version,
    date: workoutDate.date.toISOString(),
    programId,
    programName: program?.name ?? workoutProgram.name,
    readinessDate,
    readinessSnapshot,
    readinessMissing: !readinessSnapshot,
    dayId: day.id,
    dayName: day.name,
    dayType: day.type,
    plannedExercises,
    exercises: normalizedExerciseLogs,
    workoutSets,
    wellness: normalizedWellness,
    readiness: readinessSummary,
    recoveryActivities: draft.recoveryActivities,
    recoveryNotes: draft.recoveryNotes.trim(),
    sessionRpe: numberValue(draft.sessionRpe, null),
    sessionNotes: draft.sessionNotes.trim(),
    analytics: getSessionAnalytics(loggedDay, fullDraft),
  };

  const nextSessions = workoutDate.isLate ? insertByDate(sessions, session) : [session, ...sessions];
  const { plan: generatedPlan, keptTargetExerciseIds } = workoutDate.isLate
    ? generateLatePlan(day, planDay, session, nextSessions, programId)
    : { plan: generateNextPlan(day, session, sessions), keptTargetExerciseIds: [] };
  const nextPlansValue = { ...nextPlans, [day.id]: generatedPlan };

  if (!generatedPlan) {
    delete nextPlansValue[day.id];
  }

  const nextWorkoutDrafts = { ...workoutDrafts };
  delete nextWorkoutDrafts[draftKey];

  let programStatePatch;
  if (programId) {
    // Decision H5-28: the bundle states the same pointer persistWorkoutSave
    // writes (H5-5: optional days are never "up next", week / cycle derived
    // from the sessions). The cycle length comes from the program passed in,
    // so nothing is read from storage here.
    const derived = deriveProgramStatePatchFromSessions(programId, nextSessions, programDays, {
      cycleWeeks: program?.cycleWeeks ?? null,
    });

    programStatePatch = {
      ...derived,
      nextRecommendedDayId: derived.nextRecommendedDayId ?? day.id,
      // A late workout is not the last one when a newer session exists.
      ...(workoutDate.isLate ? {} : { lastCompletedDayId: day.id, lastWorkoutDate: session.date }),
    };
  }

  return {
    session,
    generatedPlan,
    sessions: nextSessions,
    nextPlans: nextPlansValue,
    workoutDrafts: nextWorkoutDrafts,
    programStatePatch,
    persistArgs: {
      sessions: nextSessions,
      nextPlans: nextPlansValue,
      workoutDrafts: nextWorkoutDrafts,
      programId,
      plan: generatedPlan,
      programStatePatch,
      ...(keptTargetExerciseIds.length ? { deleteProgressionsForExerciseIds: keptTargetExerciseIds } : {}),
    },
  };
}

/**
 * The logged exercises of an open draft that the day no longer has, for a
 * read-only block in the Workout Log ("saved with this workout"). Same shape as
 * getRetainedSessionExercises.
 */
export function getRetainedDraftExercises({ day, draft, programDays = [], sessions = [], exerciseLibrary = [] }) {
  const entries = getRetainedDraftEntries(day, draft);
  const exercises = entries.map(([exerciseId, draftExercise]) =>
    describeRetainedExercise(exerciseId, draftExercise, programDays, sessions),
  );
  const draftExercises = Object.fromEntries(
    entries.map(([exerciseId, entry]) => [exerciseId, { ...entry, sets: Array.isArray(entry.sets) ? entry.sets : [] }]),
  );
  const loggedDay = { id: day?.id ?? null, exercises };
  const names = exercises.filter((exercise) => exercise.name).map(({ libraryExerciseId, name }) => ({ id: libraryExerciseId, name }));

  return getRetainedSessionExercises(
    {
      exercises: normalizeExerciseLogs(loggedDay, draftExercises),
      workoutSets: createWorkoutSetLogs({ sessionId: null, programId: null, day: loggedDay, plan: null, draft: { exercises: draftExercises } }),
    },
    day,
    { exerciseLibrary: [...names, ...exerciseLibrary] },
  );
}

// A removed exercise as the set records need it. The program record is gone, so
// its identity and set meaning come from another day it was moved to, from the
// last session that logged it, or from its own id.
function describeRetainedExercise(exerciseId, draftExercise, programDays, sessions) {
  const moved = programDays.flatMap((day) => day?.exercises ?? []).find((exercise) => exercise.id === exerciseId);

  if (moved) {
    return moved;
  }

  const loggedRow = sessions
    .flatMap((session) => (Array.isArray(session?.workoutSets) ? session.workoutSets : []))
    .find((row) => row?.programExerciseId === exerciseId && row.exerciseId);
  const known = describeRemovedProgramExercise(exerciseId);
  const sets = Array.isArray(draftExercise.sets) ? draftExercise.sets : [];
  const hasCount = (field) => sets.some((set) => !isBlank(set?.[field]));

  return {
    id: exerciseId,
    libraryExerciseId: loggedRow?.exerciseId ?? known?.exerciseId ?? null,
    name: known?.name ?? null,
    measurement: hasCount("seconds") ? "time" : hasCount("meters") ? "distance" : loggedRow?.measurement ?? "reps",
    perSide: loggedRow?.perSide ?? false,
    loadType: loggedRow?.loadType ?? known?.loadType,
    weightMode: loggedRow?.weightMode ?? known?.weightMode,
  };
}

/**
 * The day and resolved plan as they were on `date`: without a hold, manual
 * override or deload that was set later, and without the lighter weights of a
 * break that only began after the workout.
 */
function getPrescriptionOfDate({ day, plan, programId, storedPlan, sessions, date }) {
  const dateIso = date.toISOString();
  const keepOlder = (record, startedAt) => (isLaterThan(startedAt, dateIso) ? null : record ?? null);
  const pastDay = {
    ...day,
    deload: keepOlder(day.deload, day.deload?.startedAt),
    exercises: day.exercises.map((exercise) => ({
      ...exercise,
      override: keepOlder(exercise.override, exercise.override?.createdAt),
      deload: keepOlder(exercise.deload, exercise.deload?.startedAt),
    })),
  };
  const isSame =
    pastDay.deload === (day.deload ?? null) &&
    pastDay.exercises.every(
      (exercise, index) =>
        exercise.override === (day.exercises[index].override ?? null) && exercise.deload === (day.exercises[index].deload ?? null),
    ) &&
    !plan?.exercises?.some((exercise) => exercise.comeback);

  return isSame
    ? { day, plan }
    : { day: pastDay, plan: buildResolvedPlan(programId, pastDay, getPlanForDay(pastDay, storedPlan), { sessions, now: date }) };
}

// The check-in of the day the workout was done. A workout that ran past
// midnight belongs to the check-in made before it: a check-in saved after its
// last set gives way to the one of the day it was started.
function findLateCheckIn({ date, dateKey }, readinessByDate, readinessEntry) {
  const byDate = { ...(readinessEntry?.date ? { [readinessEntry.date]: readinessEntry } : {}), ...(readinessByDate ?? {}) };
  const ownKey = getLocalDateKey(date);
  const isMadeAfter = isLaterThan(byDate[ownKey]?.savedAt, date.toISOString());
  const key = (isMadeAfter ? [dateKey, ownKey] : [ownKey, dateKey]).find((candidate) => byDate[candidate]) ?? ownKey;

  return { dateKey: key, entry: byDate[key] ?? null };
}

function insertByDate(sessions, session) {
  const time = Date.parse(session.date);
  const index = sessions.findIndex((candidate) => !(Date.parse(candidate?.date ?? "") > time));
  const position = index < 0 ? sessions.length : index;

  return [...sessions.slice(0, position), session, ...sessions.slice(position)];
}

// `planDay`: the day without what was set after the workout. A hold set later
// still freezes the next plan of its exercise, as the athlete asked.
function generateLatePlan(day, planDay, session, nextSessions, programId) {
  const source = findLatestSession(nextSessions, programId, day.id) ?? session;
  const history = sortSessionsByDate(nextSessions).filter((candidate) => candidate.id !== source.id);
  // A stored source session is judged by its own snapshot (H5-47), like an edit.
  const options =
    source.id === session.id
      ? { overrides: day.exercises.map((exercise) => exercise.override).filter(Boolean) }
      : { regenerated: true };

  return keepNewerTargets(generateNextPlan(planDay, source, history, options), day, source.date);
}
