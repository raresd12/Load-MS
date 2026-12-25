// What a session edit or delete changes besides the session itself (decision
// new-E): the next plan, the progressions and the program state are rebuilt
// from the most recent remaining session of the same program + day. Pure:
// nothing here reads or writes storage. App.jsx passes `persistArgs` to
// persistWorkoutSave (one checked batch) and updates its state only after that
// succeeded. Fixture: scripts/verify-history-change.mjs.
import { generateNextPlan } from "./progression.js";
import { deriveProgramStatePatchFromSessions } from "./programStorage.js";
import { hasDraftSetData } from "./sessionNormalize.js";

function toTime(value) {
  const time = new Date(value ?? "").getTime();
  return Number.isFinite(time) ? time : 0;
}

/** Newest first; sessions of the same moment keep their order. */
export function sortSessionsByDate(sessions) {
  return [...(sessions ?? [])].sort((left, right) => toTime(right?.date) - toTime(left?.date));
}

/** The most recent session of a program + day, or null. */
export function findLatestSession(sessions, programId, dayId) {
  return (
    sortSessionsByDate(sessions).find(
      (session) => session?.dayId === dayId && (session.programId ?? null) === (programId ?? null),
    ) ?? null
  );
}

/**
 * Decision 19.4-2 for a plan generated from a session that is already in the
 * past: an exercise whose program target was changed after that session
 * (`targetChangedAt`) stays on the new target. Its plan entry is left out, and
 * its stored progression has to be removed so the resolver reaches the target.
 *
 * Returns { plan (null when no entry is left), keptTargetExerciseIds }.
 */
export function keepNewerTargets(plan, day, sessionDate) {
  const loggedAt = toTime(sessionDate);
  const keptTargetExerciseIds = (day?.exercises ?? [])
    .filter((exercise) => exercise.targetChangedAt && toTime(exercise.targetChangedAt) > loggedAt)
    .map((exercise) => exercise.id);

  if (!plan || !keptTargetExerciseIds.length) {
    return { plan: plan ?? null, keptTargetExerciseIds };
  }

  const exercises = plan.exercises.filter((entry) => !keptTargetExerciseIds.includes(entry.exerciseId));

  return { plan: exercises.length ? { ...plan, exercises } : null, keptTargetExerciseIds };
}

// A log with no typed set and no pain flag says nothing about training: writing
// a note on an exercise that was skipped creates one.
function hasTrainingData(log) {
  return Boolean(log?.painFlag) || !Array.isArray(log?.sets) || log.sets.some(hasDraftSetData);
}

const NOTE_FIELDS = ["sessionNotes", "recoveryNotes", "updatedAt"];

function withoutNotes(record, fields) {
  return Object.fromEntries(Object.entries(record ?? {}).filter(([field]) => !fields.includes(field)));
}

function getTrainingText(session) {
  const logs = session?.exercises ?? {};
  const exercises = (Array.isArray(logs) ? logs.map((log, index) => [index, log]) : Object.entries(logs))
    .filter(([, log]) => hasTrainingData(log))
    .map(([key, log]) => [key, withoutNotes(log, ["notes"])])
    .sort(([left], [right]) => String(left).localeCompare(String(right)));

  return JSON.stringify({ ...withoutNotes(session, [...NOTE_FIELDS, "exercises"]), exercises });
}

/** True when two versions of a session differ in notes only (or not at all). */
export function isNotesOnlyChange(before, after) {
  return getTrainingText(before) === getTrainingText(after);
}

/**
 * buildHistoryChange({
 *   sessions,         // stored sessions before the change
 *   sessionId,        // the session that is edited or deleted
 *   updatedSession,   // the edited session (rebuildSessionFromEdits); omit it to delete
 *   nextPlans,        // stored nextPlans object
 *   activeProgramId,  // active program id or null
 *   programDays,      // getProgramDayViewModels(session.programId), [] without a program
 * })
 *
 * Returns { ok: false, error } when the session does not exist, otherwise
 * {
 *   ok: true,
 *   regenerated,            // false: only `sessions` has to be written
 *   sessions,               // next sessions array
 *   nextPlans,              // next nextPlans object (the same reference when unchanged)
 *   plan,                   // the plan rebuilt from the latest remaining session, or null
 *   keptTargetExerciseIds,  // exercises left on a target that is newer than that session
 *   persistArgs,            // argument of persistWorkoutSave
 * }
 *
 * - An edit of notes only regenerates nothing.
 * - The rebuilt plan is judged by the session's own snapshot (H5-47).
 * - nextPlans is keyed by day id, so it is touched only for the active program.
 * - With no session left for the day, its plan and progressions are cleared.
 */
export function buildHistoryChange({
  sessions = [],
  sessionId,
  updatedSession = null,
  nextPlans = {},
  activeProgramId = null,
  programDays = [],
}) {
  const session = sessions.find((candidate) => candidate.id === sessionId);

  if (!session) {
    return { ok: false, error: "Session not found." };
  }

  const nextSessions = updatedSession
    ? sessions.map((candidate) => (candidate.id === sessionId ? updatedSession : candidate))
    : sessions.filter((candidate) => candidate.id !== sessionId);

  if (updatedSession && isNotesOnlyChange(session, updatedSession)) {
    return {
      ok: true,
      regenerated: false,
      sessions: nextSessions,
      nextPlans,
      plan: null,
      keptTargetExerciseIds: [],
      persistArgs: { sessions: nextSessions },
    };
  }

  const programId = session.programId ?? null;
  const dayId = session.dayId ?? null;
  const day = programDays.find((candidate) => candidate.id === dayId) ?? null;
  const latestSession = day ? findLatestSession(nextSessions, programId, dayId) : null;
  const { plan, keptTargetExerciseIds } = latestSession
    ? keepNewerTargets(
        generateNextPlan(
          day,
          latestSession,
          sortSessionsByDate(nextSessions).filter((candidate) => candidate.id !== latestSession.id),
          { regenerated: true },
        ),
        day,
        latestSession.date,
      )
    : { plan: null, keptTargetExerciseIds: [] };
  let nextPlansValue = nextPlans;

  if (programId === (activeProgramId ?? null) && (plan || nextPlans?.[dayId])) {
    nextPlansValue = { ...nextPlans };

    if (plan) {
      nextPlansValue[dayId] = plan;
    } else {
      delete nextPlansValue[dayId];
    }
  }

  // No session left for this program + day: its progressions go in the same
  // batch, so a failed write leaves everything as it was.
  const clearsDay = Boolean(programId && day && !latestSession);
  const programStatePatch =
    programId && programDays.length
      ? deriveProgramStatePatchFromSessions(programId, nextSessions, programDays, {
          cycleWeeks: programDays[0].cycleWeeks ?? null,
        })
      : undefined;

  return {
    ok: true,
    regenerated: true,
    sessions: nextSessions,
    nextPlans: nextPlansValue,
    plan,
    keptTargetExerciseIds,
    persistArgs: {
      sessions: nextSessions,
      nextPlans: nextPlansValue === nextPlans ? undefined : nextPlansValue,
      programId: programStatePatch ? programId : null,
      plan: plan ?? undefined,
      programStatePatch,
      deleteProgressionsForDayId: clearsDay ? dayId : null,
      ...(programId && keptTargetExerciseIds.length ? { deleteProgressionsForExerciseIds: keptTargetExerciseIds } : {}),
    },
  };
}
