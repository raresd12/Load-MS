// Pure helpers for the Workout Log draft. App.jsx owns the React state; these
// functions decide which stored draft the log works on and when a draft has to
// be rebuilt, so the rules can be verified without a browser.
import { getLocalDateKey } from "./date.js";
import { getRetainedDraftEntries, hasDraftExerciseData, isBlank } from "./sessionNormalize.js";

// A draft that was last touched within this window is still "the workout in
// progress" even after the local date rolled over at midnight. 36 hours covers
// a session that crosses midnight and an app left open until the next day;
// older unsaved drafts are treated as abandoned and stay under their own key.
export const DRAFT_RESUME_WINDOW_MS = 36 * 60 * 60 * 1000;

function hasText(value) {
  return String(value ?? "").trim().length > 0;
}

export function getWorkoutDraftKey(programId, dayId, dateKey) {
  return [programId ?? "no-program", dayId ?? "no-day", dateKey].join("::");
}

/**
 * True when the athlete has entered anything into the draft: a set value, a
 * pain flag, exercise notes, session RPE/notes or recovery activities/notes.
 */
export function draftHasLoggedData(draft) {
  if (!draft || typeof draft !== "object") {
    return false;
  }

  if (!isBlank(draft.sessionRpe) || hasText(draft.sessionNotes) || hasText(draft.recoveryNotes)) {
    return true;
  }

  if (Object.values(draft.recoveryActivities ?? {}).some(Boolean)) {
    return true;
  }

  return Object.values(draft.exercises ?? {}).some(hasDraftExerciseData);
}

function toTime(value) {
  const time = Date.parse(value ?? "");
  return Number.isFinite(time) ? time : null;
}

/**
 * Picks the draft key the Workout Log should work on for `programId` + `dayId`.
 *
 * Normally that is today's key. When today's draft is empty and an in-progress
 * draft of the same program + day from an earlier date still has logged data
 * and was updated within DRAFT_RESUME_WINDOW_MS, that earlier draft is
 * resumed instead: a workout that crosses midnight (or is reopened right after
 * it) keeps its logged sets on screen instead of being replaced by a blank
 * draft while the sets sit orphaned under yesterday's key.
 *
 * `requestedDraftKey` is the draft the user opened from the list of unfinished
 * workouts: it wins, whatever its age, while it exists, is not completed and
 * belongs to this program + day.
 *
 * Returns { key, dateKey, resumedFromDateKey }.
 */
export function resolveWorkoutDraftKey({
  workoutDrafts,
  programId,
  dayId,
  todayDateKey,
  requestedDraftKey = null,
  now = Date.now(),
}) {
  const todayKey = getWorkoutDraftKey(programId, dayId, todayDateKey);
  const drafts = workoutDrafts && typeof workoutDrafts === "object" ? workoutDrafts : {};
  const todayEntry = drafts[todayKey];
  const todayResult = { key: todayKey, dateKey: todayDateKey, resumedFromDateKey: null };
  const requested = requestedDraftKey ? describeDraftEntry(requestedDraftKey, drafts[requestedDraftKey]) : null;

  if (
    requested?.dateKey &&
    requested.programId === (programId ?? null) &&
    requested.dayId === (dayId ?? null)
  ) {
    return {
      key: requestedDraftKey,
      dateKey: requested.dateKey,
      resumedFromDateKey: requested.dateKey === todayDateKey ? null : requested.dateKey,
    };
  }

  if (todayEntry && todayEntry.status !== "completed" && draftHasLoggedData(todayEntry.draft)) {
    return todayResult;
  }

  let best = null;

  Object.entries(drafts).forEach(([key, entry]) => {
    if (!entry || typeof entry !== "object" || entry.status === "completed") {
      return;
    }

    if ((entry.programId ?? null) !== (programId ?? null) || (entry.dayId ?? null) !== (dayId ?? null)) {
      return;
    }

    const dateKey = typeof entry.date === "string" ? entry.date : null;

    if (!dateKey || !todayDateKey || dateKey >= todayDateKey) {
      return;
    }

    const updatedAt = toTime(entry.updatedAt);

    if (updatedAt === null || now - updatedAt > DRAFT_RESUME_WINDOW_MS || updatedAt > now) {
      return;
    }

    if (!draftHasLoggedData(entry.draft)) {
      return;
    }

    if (!best || updatedAt > best.updatedAt) {
      best = { key, dateKey, updatedAt };
    }
  });

  if (!best) {
    return todayResult;
  }

  return { key: best.key, dateKey: best.dateKey, resumedFromDateKey: best.dateKey };
}

// Identity of a stored draft entry, or null for a completed / unreadable one.
// Entries carry programId / dayId / date; the key ("program::day::date") fills
// in for an entry that lost one.
function describeDraftEntry(key, entry) {
  if (!entry || typeof entry !== "object" || entry.status === "completed") {
    return null;
  }

  const [keyProgramId, keyDayId, keyDate] = String(key).split("::");
  const fromKey = (value, placeholder) => (value && value !== placeholder ? value : null);
  const dateKey = typeof entry.date === "string" && entry.date ? entry.date : keyDate;

  return {
    programId: entry.programId ?? fromKey(keyProgramId, "no-program"),
    dayId: entry.dayId ?? fromKey(keyDayId, "no-day"),
    dateKey: /^\d{4}-\d{2}-\d{2}$/.test(dateKey ?? "") ? dateKey : null,
  };
}

/** Sets of a draft with a typed count (reps, seconds or meters). */
export function countLoggedDraftSets(draft) {
  return Object.values(draft?.exercises ?? {}).reduce(
    (total, exercise) =>
      total +
      (Array.isArray(exercise?.sets) ? exercise.sets : []).filter(
        (set) => !isBlank(set?.reps) || !isBlank(set?.seconds) || !isBlank(set?.meters),
      ).length,
    0,
  );
}

function getLookupValue(lookup, id) {
  return (lookup instanceof Map ? lookup.get(id) : lookup?.[id]) ?? null;
}

/**
 * Workouts with something logged that were never saved, newest change first:
 * [{ key, programId, programName, dayId, dayName, canOpen, dateKey,
 *    lastChangedAt, loggedSetCount, removedExerciseCount, resumesAutomatically }].
 *
 * workoutDrafts:        the stored drafts object.
 * activeDraftKey:       the draft the Workout Log has open (left out).
 * programs:             program records, archived included (names).
 * programDaysByProgram: { [programId]: days } or a Map (day names).
 * now:                  Date / ms, for `resumesAutomatically`.
 *
 * Names are null when the program or day was deleted; `canOpen` is false then.
 * `removedExerciseCount`: logged exercises the day no longer has; they are saved
 * with the workout but cannot be changed in the Workout Log.
 * `resumesAutomatically`: opening that day is enough, the Workout Log picks
 * this draft by itself; otherwise pass `key` as `requestedDraftKey`.
 */
export function listUnfinishedWorkouts({
  workoutDrafts,
  activeDraftKey = null,
  programs = [],
  programDaysByProgram = {},
  now = Date.now(),
} = {}) {
  const nowMs = new Date(now).getTime();
  const todayDateKey = getLocalDateKey(new Date(nowMs));

  return Object.entries(workoutDrafts && typeof workoutDrafts === "object" ? workoutDrafts : {})
    .flatMap(([key, entry]) => {
      const identity = key === activeDraftKey ? null : describeDraftEntry(key, entry);

      if (!identity || !draftHasLoggedData(entry.draft)) {
        return [];
      }

      const { programId, dayId, dateKey } = identity;
      const program = (programs ?? []).find((candidate) => candidate?.id === programId) ?? null;
      const days = getLookupValue(programDaysByProgram, programId);
      const day = (Array.isArray(days) ? days : []).find((candidate) => candidate?.id === dayId) ?? null;

      return [
        {
          key,
          programId,
          programName: program?.nickname || program?.name || null,
          dayId,
          dayName: day?.name ?? null,
          canOpen: Boolean(day),
          dateKey,
          lastChangedAt: toTime(entry.updatedAt) === null ? null : entry.updatedAt,
          loggedSetCount: countLoggedDraftSets(entry.draft),
          removedExerciseCount: day ? getRetainedDraftEntries(day, entry.draft).length : 0,
          resumesAutomatically:
            resolveWorkoutDraftKey({ workoutDrafts, programId, dayId, todayDateKey, now: nowMs }).key === key,
        },
      ];
    })
    .sort(
      (left, right) =>
        (toTime(right.lastChangedAt ?? right.dateKey) ?? 0) - (toTime(left.lastChangedAt ?? left.dateKey) ?? 0),
    );
}

const SET_VALUE_FIELDS = ["reps", "seconds", "meters", "weight", "rpe"];

// The logged values only, so a set that gained blank default fields is unchanged.
function getSetValuesText(draft) {
  return JSON.stringify(
    Object.entries(draft?.exercises ?? {})
      .map(([exerciseId, exercise]) => [
        exerciseId,
        (Array.isArray(exercise?.sets) ? exercise.sets : [])
          .map((set, index) => [index, ...SET_VALUE_FIELDS.map((field) => String(set?.[field] ?? ""))])
          .filter(([, ...values]) => values.some(Boolean)),
      ])
      .filter(([, sets]) => sets.length),
  );
}

/**
 * The stored entry of a Workout Log draft. `updatedAt` moves with every edit;
 * `lastSetAt` only when a logged set changes, so typing the session RPE or a
 * note a week later does not move the day the workout was done.
 */
export function buildWorkoutDraftEntry({
  key,
  programId = null,
  dayId = null,
  dateKey,
  draft,
  previousEntry = null,
  status = "in_progress",
  now = new Date(),
}) {
  const updatedAt = new Date(now).toISOString();
  const setsChanged = getSetValuesText(previousEntry?.draft) !== getSetValuesText(draft);
  const lastSetAt = setsChanged ? updatedAt : previousEntry?.lastSetAt ?? previousEntry?.updatedAt ?? null;

  return {
    schemaVersion: 1,
    key,
    status,
    programId,
    dayId,
    date: dateKey,
    updatedAt,
    ...(lastSetAt ? { lastSetAt } : {}),
    draft,
  };
}

/**
 * When the workout of a draft was done: { date: Date, dateKey, isLate }.
 *
 * - The draft was started today: now.
 * - Otherwise: the last change of its sets (`lastSetAt`, else `updatedAt`), as
 *   long as that is on the day it was started or the day after (a workout that
 *   crossed midnight).
 * - A draft reopened later than that, or one without a usable time: noon of the
 *   day it was started. The day is right, the hour is not known.
 *
 * `dateKey` is the day the draft was started.
 */
export function resolveWorkoutDate({ draftEntry = null, draftKey = null, todayDateKey, now = new Date() } = {}) {
  const nowDate = new Date(now);
  const todayKey = todayDateKey ?? getLocalDateKey(nowDate);
  const startedKey = describeDraftEntry(draftKey, draftEntry)?.dateKey ?? null;

  if (!startedKey || startedKey >= todayKey) {
    return { date: nowDate, dateKey: todayKey, isLate: false };
  }

  const [year, month, day] = startedKey.split("-").map(Number);
  const nextDayKey = getLocalDateKey(new Date(year, month - 1, day + 1, 12));
  const lastChange = toTime(draftEntry.lastSetAt ?? draftEntry.updatedAt);
  const changedAt = lastChange === null || lastChange > nowDate.getTime() ? null : new Date(lastChange);
  const isUsable = changedAt !== null && [startedKey, nextDayKey].includes(getLocalDateKey(changedAt));

  return {
    date: isUsable ? changedAt : new Date(year, month - 1, day, 12),
    dateKey: startedKey,
    isLate: true,
  };
}

/**
 * Signature of the set slots a plan asks for (exercise id + set count per
 * entry). The Workout Log rebuilds its draft when this changes even if the
 * plan's generatedAt did not, e.g. after a program target edit changed the
 * set count of one exercise while the rest of the day plan stayed generated.
 */
export function getPlanSlotSignature(plan) {
  return (Array.isArray(plan?.exercises) ? plan.exercises : [])
    .map((exercise) => `${exercise?.exerciseId ?? ""}:${exercise?.sets ?? ""}`)
    .join("|");
}
