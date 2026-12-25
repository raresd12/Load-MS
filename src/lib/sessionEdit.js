// History session edit (Phase H4, decision H4-1; decision new-E): the resolved
// plan and planned snapshot a session is saved against, the draft-shaped view
// of a saved session and the rebuild after an edit. An edit changes only what
// the user changed: every stored set, log and snapshot entry it does not touch
// stays byte for byte, exercises the program no longer has included.
// Fixtures: scripts/verify-session-edit.mjs, verify-session-edit-retained.mjs.
import { getMeasurementProfile } from "./measurement.js";
import { resolveDayPrescriptions } from "./prescriptionView.js";
import { getSessionAnalytics } from "./sessionAnalytics.js";
import {
  createDefaultWellness,
  createWorkoutSetLogs,
  getDraftSetCount,
  getExerciseStorageIds,
  getPlanExercise,
  getSetRpe,
  hasDraftSetData,
  isBlank,
  normalizeExerciseLogs,
  numberValue,
  readDraftWeight,
  validateDraftDetailed,
} from "./sessionNormalize.js";

/**
 * Plan for a day with every exercise replaced by its resolved prescription
 * (decision 19.4-2). Keeps the coach fields of the underlying plan entry.
 * `options` ({ sessions, now }) are those of resolveDayPrescriptions.
 */
export function buildResolvedPlan(programId, day, plan, options) {
  const resolved = resolveDayPrescriptions(programId, day, plan, options);

  return {
    ...(plan ?? {}),
    exercises: (day?.exercises ?? []).map((exercise) => {
      // The freeze flags of a stored plan entry (`held` / `overrideMode` /
      // `deloadSession`, H5-6 / H5-7) say what the LAST session was logged
      // under; they are replaced by the override / deload active NOW (H5 fix
      // round 1, decision H5-26). A hold that ran out or was cleared is
      // otherwise copied into the next session's snapshot, read as "Held by
      // you" in its recap and, through H5-15, frozen again by the engine.
      const {
        held: staleHeld,
        overrideMode: staleOverrideMode,
        overrideRemainingSessions: staleRemaining,
        deloadSession: staleDeloadSession,
        deloadLevel: staleDeloadLevel,
        comeback: staleComeback,
        ...planExercise
      } = getPlanExercise(plan, exercise.id) ?? {};
      const prescription = resolved[exercise.id];
      const override = prescription.override && typeof prescription.override === "object" ? prescription.override : null;

      return {
        ...planExercise,
        ...(override
          ? {
              overrideMode: override.mode ?? null,
              overrideRemainingSessions: override.remainingSessions ?? null,
              ...(override.mode === "hold" ? { held: true } : {}),
            }
          : {}),
        ...(prescription.deload ? { deloadSession: true, deloadLevel: prescription.deload.level ?? null } : {}),
        exerciseId: exercise.id,
        name: exercise.name,
        sets: prescription.sets,
        repsMin: prescription.repsMin,
        repsMax: prescription.repsMax,
        repsLabel: prescription.repsLabel,
        targetRPE: prescription.targetRPE,
        restSeconds: prescription.restSeconds,
        recommendedWeight: prescription.recommendedWeight,
        prescriptionSource: prescription.source,
        // H5 fix round 1: the deload of the resolution (base load / sets) so
        // the Workout Log's manual-override form prefills the base values.
        ...(prescription.deload ? { deload: prescription.deload } : {}),
        // Lighter first session after a break: what the cards explain and the
        // normal weight the engine goes back to when the exercise is skipped.
        ...(prescription.comeback ? { comeback: prescription.comeback } : {}),
      };
    }),
  };
}

export function buildPlannedExercisesSnapshot(day, resolvedPlan) {
  return Object.fromEntries(
    (day?.exercises ?? []).map((exercise) => {
      const planExercise = getPlanExercise(resolvedPlan, exercise.id);
      // The resolved plan entry keeps the H4 key set, so the active override /
      // deload of the day view model (H5-6 / H5-7) supplies the flags.
      const overrideMode = planExercise?.overrideMode ?? exercise.override?.mode ?? null;
      const held = planExercise?.held === true || overrideMode === "hold";
      const deloadSession = planExercise?.deloadSession === true || Boolean(exercise.deload);
      // The level travels with the flag so a regeneration after the deload
      // ended still names it (decision H5-15).
      const deloadLevel = deloadSession ? planExercise?.deloadLevel ?? exercise.deload?.level ?? null : null;

      return [
        exercise.id,
        {
          sets: planExercise?.sets ?? exercise.sets,
          repsMin: planExercise?.repsMin ?? exercise.repsMin,
          repsMax: planExercise?.repsMax ?? exercise.repsMax,
          repsLabel: planExercise?.repsLabel ?? exercise.repsLabel,
          targetRPE: planExercise?.targetRPE ?? exercise.targetRPE,
          recommendedWeight: planExercise?.recommendedWeight ?? exercise.recommendedWeight,
          restSeconds: planExercise?.restSeconds ?? exercise.restSeconds ?? null,
          prescriptionSource: planExercise?.prescriptionSource ?? null,
          // H5-12: hold / manual override / deload flags of the plan entry are
          // part of the snapshot only when set, so History and adherence can
          // tell "held by you" from an engine hold.
          ...(held ? { held: true } : {}),
          ...(overrideMode ? { overrideMode } : {}),
          ...(deloadSession ? { deloadSession: true } : {}),
          ...(deloadLevel ? { deloadLevel } : {}),
          ...(planExercise?.comeback
            ? { comeback: { factor: planExercise.comeback.factor, normalWeight: planExercise.comeback.normalWeight } }
            : {}),
        },
      ];
    }),
  );
}

/**
 * The plan a saved session was logged against, rebuilt from its own
 * plannedExercises snapshot (falls back to the current targets only for
 * exercises the snapshot does not know).
 */
export function buildPlanFromSessionSnapshot(session, day) {
  const planned = session?.plannedExercises ?? {};

  return {
    status: "snapshot",
    exercises: (day?.exercises ?? []).map((exercise) => ({
      exerciseId: exercise.id,
      sets: exercise.sets,
      repsMin: exercise.repsMin,
      repsMax: exercise.repsMax,
      repsLabel: exercise.repsLabel,
      targetRPE: exercise.targetRPE,
      restSeconds: exercise.restSeconds,
      recommendedWeight: exercise.recommendedWeight,
      ...(planned[exercise.id] ?? {}),
    })),
  };
}

export function stringifyDraftValue(value) {
  return isBlank(value) ? "" : String(value);
}

// ---------------------------------------------------------------------------
// Which stored data belongs to which exercise of the current day.
//
// Identity is the programExerciseId (new-J). A log or set without one matches
// by its Library / legacy id, but only when a single exercise of the day has
// that id; an ambiguous or conflicting record is never guessed. Whatever is
// not matched is "retained": read-only for the editor and never rewritten.
// ---------------------------------------------------------------------------

function getProgramExerciseId(exercise) {
  return exercise.programExerciseId ?? exercise.id;
}

function uniqueIds(values) {
  return [...new Set(values.filter((value) => value !== null && value !== undefined && value !== ""))];
}

/** Stored exercise logs of any session shape: [{ key, log }] (key = map key or array index). */
function getStoredLogEntries(session) {
  const logs = session?.exercises;

  if (Array.isArray(logs)) {
    return logs.map((log, index) => ({ key: index, log })).filter(({ log }) => log && typeof log === "object");
  }

  return Object.entries(logs && typeof logs === "object" ? logs : {})
    .map(([key, log]) => ({ key, log }))
    .filter(({ log }) => log && typeof log === "object");
}

function getLogIds({ key, log }) {
  return uniqueIds([
    typeof key === "string" ? key : null,
    log.id,
    log.exerciseId,
    log.libraryExerciseId,
    log.legacyExerciseId,
  ]);
}

function matchSessionToDay(session, day) {
  const exercises = day?.exercises ?? [];
  const entries = getStoredLogEntries(session);
  const rows = (Array.isArray(session?.workoutSets) ? session.workoutSets : []).filter(Boolean);
  // The only exercise of the day that carries one of the ids, else null.
  const findByLibraryId = (ids) => {
    const found = exercises.filter((exercise) => getExerciseStorageIds(exercise).some((id) => ids.includes(id)));
    return found.length === 1 ? found[0] : null;
  };
  const matches = new Map(exercises.map((exercise) => [exercise.id, { entry: null, rows: [] }]));
  const claimedLogs = new Set();
  const claimedRows = new Set();
  const claimLog = (exercise, entry) => {
    const match = exercise ? matches.get(exercise.id) : null;

    if (match && !match.entry && !claimedLogs.has(entry.log)) {
      match.entry = entry;
      claimedLogs.add(entry.log);
    }
  };

  entries.forEach((entry) => {
    claimLog(
      exercises.find((exercise) => (entry.log.programExerciseId ?? entry.key) === getProgramExerciseId(exercise)),
      entry,
    );
  });
  entries
    .filter((entry) => !entry.log.programExerciseId)
    .forEach((entry) => claimLog(findByLibraryId(getLogIds(entry)), entry));

  rows.forEach((row) => {
    const exercise = row.programExerciseId
      ? exercises.find((candidate) => getProgramExerciseId(candidate) === row.programExerciseId)
      : findByLibraryId(uniqueIds([row.exerciseId]));

    if (exercise) {
      matches.get(exercise.id).rows.push(row);
      claimedRows.add(row);
    }
  });

  return {
    matches,
    retainedEntries: entries.filter((entry) => !claimedLogs.has(entry.log)),
    retainedRows: rows.filter((row) => !claimedRows.has(row)),
  };
}

function sortRows(rows) {
  return rows.slice().sort((left, right) => numberValue(left.setNumber, 0) - numberValue(right.setNumber, 0));
}

// One stored set (any shape) as draft text. Old sets may say kg / actualReps.
function toDraftSet(set) {
  const seconds = set?.seconds ?? set?.actualSeconds;
  const meters = set?.meters ?? set?.actualMeters;

  return {
    reps: stringifyDraftValue(set?.reps ?? set?.actualReps),
    weight: stringifyDraftValue(set?.weight ?? set?.kg ?? set?.actualWeight),
    rpe: stringifyDraftValue(set?.rpe ?? set?.actualRPE),
    // H5-13: timed / distance counts travel with the set only when logged.
    ...(isBlank(seconds) ? {} : { seconds: stringifyDraftValue(seconds) }),
    ...(isBlank(meters) ? {} : { meters: stringifyDraftValue(meters) }),
  };
}

function getMatchedDraftSets(match) {
  const logSets = match?.entry?.log?.sets;

  if (Array.isArray(logSets) && logSets.length) {
    return logSets.map(toDraftSet);
  }

  return sortRows(match?.rows ?? []).map(toDraftSet);
}

/**
 * Draft-shaped view of a saved session (what the History editor edits).
 * Sets come from the session's own log so the edit never invents rows.
 */
export function buildDraftFromSession(session, day) {
  const { matches } = matchSessionToDay(session, day);

  return buildDraftFromMatches(session, day, matches);
}

function buildDraftFromMatches(session, day, matches) {
  const exercises = Object.fromEntries(
    (day?.exercises ?? []).map((exercise) => {
      const match = matches.get(exercise.id);
      const storedSets = getMatchedDraftSets(match);
      const plannedSets = numberValue(session?.plannedExercises?.[exercise.id]?.sets, null);
      const blankCount = storedSets.length ? 0 : plannedSets || exercise.sets || 0;

      return [
        exercise.id,
        {
          notes: match.entry?.log.notes ?? "",
          painFlag: Boolean(match.entry?.log.painFlag),
          sets: [...storedSets, ...Array.from({ length: blankCount }, () => toDraftSet(null))],
        },
      ];
    }),
  );

  return {
    exercises,
    wellness: session?.wellness ?? createDefaultWellness(),
    recoveryActivities: session?.recoveryActivities ?? {},
    recoveryNotes: session?.recoveryNotes ?? "",
    sessionRpe: stringifyDraftValue(session?.sessionRpe),
    sessionNotes: session?.sessionNotes ?? "",
  };
}

const PROFILE_FIELDS = ["measurement", "perSide", "weightMode", "loadType"];

function pickProfile(source) {
  return Object.fromEntries(
    PROFILE_FIELDS.filter((field) => source?.[field] !== undefined && source?.[field] !== null).map((field) => [
      field,
      source[field],
    ]),
  );
}

// The exercise as the stored sets were logged (H5-20): a program that later
// switched to kg per dumbbell or to seconds never changes what an old set means.
function getLoggedExercise(exercise, match) {
  return { ...exercise, ...pickProfile(match.rows.find((row) => Object.keys(pickProfile(row)).length)) };
}

/**
 * Read-only view of the logged exercises of a session that `day` does not have
 * any more (removed from the program or remapped):
 * [{ key, programExerciseId, exerciseId, name, sets, notes, painFlag }], sets =
 * [{ setNumber, reps, seconds, meters, weight, rpe, measurement, perSide,
 * weightMode }] with null for a missing value and logged sets only. An exercise
 * with nothing logged is left out here, but an edit still keeps its data.
 * Without a day (program or day deleted) every exercise is returned.
 */
export function getRetainedSessionExercises(session, day, { exerciseLibrary = [] } = {}) {
  const libraryNames = new Map((exerciseLibrary ?? []).filter(Boolean).map((entry) => [entry.id, entry.name]));

  return groupRetained(matchSessionToDay(session, day))
    .map((group) => {
      const ids = uniqueIds([group.exerciseId, group.key]);
      const libraryId = ids.find((id) => libraryNames.get(id));

      return {
        key: group.key,
        programExerciseId: group.programExerciseId,
        exerciseId: group.exerciseId,
        name:
          libraryNames.get(libraryId) ??
          group.log?.name ??
          group.log?.exerciseName ??
          group.rows.find((row) => row.exerciseName)?.exerciseName ??
          "Removed exercise",
        sets: group.sets
          .map((set, index) => ({ set, index, row: getRowOfSet(group.rows, index, Boolean(group.log?.sets?.length)) }))
          .filter(({ set }) => hasDraftSetData(set))
          .map(({ set, index, row }) => ({
            setNumber: numberValue(row?.setNumber, index + 1),
            reps: numberValue(set.reps, null),
            seconds: numberValue(set.seconds, null),
            meters: numberValue(set.meters, null),
            weight: readDraftWeight(set.weight),
            rpe: numberValue(set.rpe, null),
            measurement: row?.measurement ?? null,
            perSide: row?.perSide ?? false,
            weightMode: row?.weightMode ?? null,
          })),
        notes: String(group.log?.notes ?? "").trim(),
        painFlag: Boolean(group.log?.painFlag) || group.rows.some((row) => Boolean(row.painFlag)),
      };
    })
    .filter((exercise) => exercise.sets.length || exercise.notes || exercise.painFlag);
}

// Retained logs and set rows of the same occurrence become one group.
function groupRetained({ retainedEntries, retainedRows }) {
  const groups = retainedEntries.map(({ key, log }) => ({
    key: String(log.programExerciseId ?? log.exerciseId ?? log.id ?? (typeof key === "string" ? key : log.name ?? `exercise-${key + 1}`)),
    programExerciseId: log.programExerciseId ?? null,
    exerciseId: log.exerciseId ?? log.libraryExerciseId ?? null,
    log,
    rows: [],
  }));

  retainedRows.forEach((row) => {
    const rowKey = String(row.programExerciseId ?? row.exerciseId ?? "exercise");
    let group = groups.find((candidate) => candidate.key === rowKey);

    if (!group) {
      group = { key: rowKey, programExerciseId: row.programExerciseId ?? null, exerciseId: null, log: null, rows: [] };
      groups.push(group);
    }

    group.rows.push(row);
    group.exerciseId ??= row.exerciseId ?? null;
  });

  return groups.map((group) => {
    const sets = getMatchedDraftSets({ entry: group.log ? { log: group.log } : null, rows: group.rows });
    // Without a stored profile the count field of the sets says what they are.
    const measurement = sets.some((set) => !isBlank(set.seconds))
      ? "time"
      : sets.some((set) => !isBlank(set.meters))
        ? "distance"
        : "reps";

    return { ...group, sets, exercise: getLoggedExercise({ id: group.key, measurement }, group) };
  });
}

// The stored row of draft set `index`: by set number when the exercise also has
// a log, by position when the rows are the only record.
function getRowOfSet(rows, index, hasLogSets) {
  return (hasLogSets ? rows.find((row) => numberValue(row.setNumber, null) === index + 1) : sortRows(rows)[index]) ?? null;
}

function isSameSet(left, right) {
  return ["reps", "seconds", "meters", "weight", "rpe"].every(
    (field) => stringifyDraftValue(left?.[field]) === stringifyDraftValue(right?.[field]),
  );
}

// Checks only the sets the user changed, so an old incomplete set never blocks
// a correction elsewhere.
function getChangedSetProblems(exercise, sets, changedIndexes) {
  return validateDraftDetailed(
    { type: "training", exercises: [exercise] },
    { sessionRpe: 5, exercises: { [exercise.id]: { sets } } },
  ).filter((problem) => problem.code !== "no_complete_set" && changedIndexes.has(problem.setIndex));
}

// Names an old set row may use for the values the edit writes as actual*.
const OLD_ROW_VALUE_FIELDS = ["reps", "weight", "kg", "rpe", "seconds", "meters"];
const OLD_LOG_TOTAL_FIELDS = [
  "exerciseRpe",
  "totalReps",
  "completedReps",
  "repsCompleted",
  "actualReps",
  "topWeight",
  "maxWeight",
  "averageWeight",
  "actualWeight",
  "setCount",
  "loggedSetCount",
  "completedSetCount",
];

function dropFields(record, fields) {
  return Object.fromEntries(Object.entries(record).filter(([field]) => !fields.includes(field)));
}

function rebuildExercise({ session, day, change, match, baseSets, plan }) {
  const { exercise } = change;
  const sets = change.sets ?? baseSets;
  const storedLog = match.entry?.log ?? null;
  const storedSets = Array.isArray(storedLog?.sets) ? storedLog.sets : [];
  const isUntouched = (index) => Boolean(baseSets[index]) && isSameSet(sets[index], baseSets[index]);
  const getRow = (index) => getRowOfSet(match.rows, index, storedSets.length > 0);
  const [log] = Object.values(
    normalizeExerciseLogs({ exercises: [exercise] }, { [exercise.id]: { notes: "", painFlag: false, sets } }),
  );
  const rows = createWorkoutSetLogs({
    sessionId: session.id,
    programId: session.programId ?? null,
    day: { id: day.id, exercises: [exercise] },
    plan,
    draft: { exercises: { [exercise.id]: { sets } } },
  }).map((built, index) => {
    const stored = getRow(index);

    if (!stored || isUntouched(index)) {
      return stored ?? built;
    }

    // The values change; identity, plan and the profile the set was logged
    // under stay, unless the new values only make sense in the current one.
    return {
      ...dropFields(stored, OLD_ROW_VALUE_FIELDS),
      actualWeight: built.actualWeight,
      actualReps: built.actualReps,
      actualRPE: built.actualRPE,
      ...("actualSeconds" in built || "actualSeconds" in stored ? { actualSeconds: built.actualSeconds ?? null } : {}),
      ...("actualMeters" in built || "actualMeters" in stored ? { actualMeters: built.actualMeters ?? null } : {}),
      ...(change.usesCurrentProfile ? pickProfile(built) : {}),
      completed: built.completed,
    };
  });
  // Stored rows with no set in the log are not shown in the editor: they stay.
  const shownRows = new Set(baseSets.map((_, index) => getRow(index)));

  // Totals an old log keeps next to its sets describe the old sets.
  const isCleared = !sets.some(hasDraftSetData);
  const storedRpe = isCleared ? null : storedLog?.exerciseRPE ?? storedLog?.exerciseRpe ?? null;

  return {
    rows: [...rows, ...match.rows.filter((row) => !shownRows.has(row))],
    log: {
      ...(storedLog ? dropFields(storedLog, isCleared ? OLD_LOG_TOTAL_FIELDS : ["exerciseRpe"]) : log),
      exerciseRPE: log.exerciseRPE ?? storedRpe,
      sets: log.sets.map((built, index) => {
        const stored = storedSets[index];

        if (!stored || isUntouched(index)) {
          return stored ?? built;
        }

        const { kg, actualReps, actualWeight, actualRPE, actualSeconds, actualMeters, seconds, meters, ...rest } = stored;
        return { ...rest, ...built };
      }),
    },
  };
}

function hasCompleteSet(sets, exercise) {
  const loadOptional = ["bodyweight", "optionalExternal"].includes(getMeasurementProfile(exercise).loadType);

  return sets.some(
    (set) =>
      !isBlank(getDraftSetCount(set, exercise).value) &&
      (loadOptional || readDraftWeight(set.weight) !== null) &&
      getSetRpe(set) !== null,
  );
}

/**
 * Decision new-E: a saved session with the user's corrections applied. Only
 * what the edit changes is rewritten; id, date, program / day identity, the
 * planned snapshot, untouched sets and every exercise the current day does not
 * have are carried over as stored, in the session's own shape (a session
 * without `workoutSets` stays without). `updatedAt` is bumped.
 *
 * Returns { ok: true, session, errors: [] } or
 * { ok: false, error, errors, problems } (problems: see validateDraftDetailed).
 */
export function rebuildSessionFromEdits(session, day, edits) {
  const matched = matchSessionToDay(session, day);
  const baseDraft = buildDraftFromMatches(session, day, matched.matches);
  const problems = [];
  const changes = new Map();
  let setsChanged = false;

  const sessionRpe = stringifyDraftValue(edits?.sessionRpe ?? baseDraft.sessionRpe);
  const sessionNotes = String(edits?.sessionNotes ?? baseDraft.sessionNotes).trim();

  if (sessionRpe !== baseDraft.sessionRpe) {
    problems.push(
      ...validateDraftDetailed({ type: "recovery", exercises: [] }, { sessionRpe, exercises: {} }),
    );
  }

  (day?.exercises ?? []).forEach((exercise) => {
    const edited = edits?.exercises?.[exercise.id];
    const base = baseDraft.exercises[exercise.id];

    if (!edited) {
      return;
    }

    const sets = (edited.sets ?? base.sets).map(toDraftSet);
    const changedIndexes = new Set(
      sets.map((set, index) => (base.sets[index] && isSameSet(set, base.sets[index]) ? null : index)).filter((index) => index !== null),
    );
    const change = {
      sets: changedIndexes.size || sets.length !== base.sets.length ? sets : null,
      notes: String(edited.notes ?? base.notes) === String(base.notes) ? null : String(edited.notes).trim(),
      painFlag: Boolean(edited.painFlag ?? base.painFlag) === base.painFlag ? null : Boolean(edited.painFlag),
      exercise,
    };

    if (change.sets) {
      const match = matched.matches.get(exercise.id);
      const candidates = [getLoggedExercise(exercise, match), exercise];
      // Checked as the set was logged first, then as the exercise is today.
      const candidateProblems = candidates.map((candidate) => getChangedSetProblems(candidate, sets, changedIndexes));
      const usable = candidateProblems.findIndex((entry) => entry.length === 0);

      setsChanged = true;
      problems.push(...(usable < 0 ? candidateProblems[0] : []));
      change.exercise = candidates[Math.max(0, usable)];
      change.usesCurrentProfile = usable === 1;
    }

    if (change.sets || change.notes !== null || change.painFlag !== null) {
      changes.set(exercise.id, change);
    }
  });

  if (!problems.length && setsChanged && !hasAnyCompleteSet(day, matched, baseDraft, changes)) {
    problems.push(
      ...validateDraftDetailed(day, { sessionRpe: 5, exercises: Object.fromEntries((day.exercises ?? []).map((exercise) => [exercise.id, { sets: [] }])) }),
    );
  }

  if (problems.length) {
    const errors = problems.map((problem) => problem.message);
    return { ok: false, error: errors[0], errors, problems };
  }

  const rebuiltSession = {
    ...session,
    ...applyExerciseChanges(session, day, matched, baseDraft, changes),
    ...(sessionRpe === baseDraft.sessionRpe ? {} : { sessionRpe: numberValue(sessionRpe, null) }),
    ...(sessionNotes === String(baseDraft.sessionNotes).trim() ? {} : { sessionNotes }),
    updatedAt: new Date().toISOString(),
  };

  if (setsChanged) {
    rebuiltSession.analytics = getStoredSessionAnalytics(rebuiltSession, day);
  }

  return { ok: true, session: rebuiltSession, errors: [] };
}

function hasAnyCompleteSet(day, matched, baseDraft, changes) {
  const inDay = (day?.exercises ?? []).some((exercise) => {
    const change = changes.get(exercise.id);
    return hasCompleteSet(change?.sets ?? baseDraft.exercises[exercise.id].sets, change?.exercise ?? getLoggedExercise(exercise, matched.matches.get(exercise.id)));
  });

  return (
    inDay ||
    groupRetained(matched).some((group) => hasCompleteSet(group.sets, group.exercise))
  );
}

/** The changed `exercises` / `workoutSets` fields of the session, in its own shape. */
function applyExerciseChanges(session, day, matched, baseDraft, changes) {
  if (!changes.size) {
    return {};
  }

  const plan = buildPlanFromSessionSnapshot(session, day);
  const logs = Array.isArray(session.exercises) ? [...session.exercises] : { ...(session.exercises ?? {}) };
  let rows = session.workoutSets;

  changes.forEach((change, exerciseId) => {
    const match = matched.matches.get(exerciseId);
    let log = match.entry?.log ?? null;

    if (change.sets || !log) {
      const rebuilt = rebuildExercise({
        session,
        day,
        change,
        match,
        baseSets: baseDraft.exercises[exerciseId].sets,
        plan,
      });

      log = rebuilt.log;

      // A session that never had set rows is read from its logs; adding rows
      // for one exercise would hide all the others from those readers.
      if (change.sets && Array.isArray(rows) && rows.length) {
        rows = replaceRows(rows, match.rows, rebuilt.rows);
      }
    }

    log = {
      ...log,
      ...(change.notes === null ? {} : { notes: change.notes }),
      ...(change.painFlag === null ? {} : { painFlag: change.painFlag }),
    };

    if (match.entry) {
      logs[match.entry.key] = log;
    } else if (Array.isArray(logs)) {
      logs.push(log);
    } else {
      logs[exerciseId] = log;
    }
  });

  return { exercises: logs, ...(rows === session.workoutSets ? {} : { workoutSets: rows }) };
}

// The new rows of one exercise take the place of its old ones; every other row
// keeps its position and its object.
function replaceRows(allRows, oldRows, newRows) {
  const old = new Set(oldRows);
  const firstIndex = allRows.findIndex((row) => old.has(row));
  const position = firstIndex < 0 ? allRows.length : firstIndex;

  return [
    ...allRows.slice(0, position),
    ...newRows,
    ...allRows.slice(position).filter((row) => !old.has(row)),
  ];
}

/** Analytics over everything the session holds: the day's exercises, then the retained ones. */
function getStoredSessionAnalytics(session, day) {
  const matched = matchSessionToDay(session, day);
  const draft = buildDraftFromMatches(session, day, matched.matches);
  const parts = [
    ...(day?.exercises ?? [])
      .filter((exercise) => matched.matches.get(exercise.id).entry || matched.matches.get(exercise.id).rows.length)
      .map((exercise) => ({
        exercise: getLoggedExercise(exercise, matched.matches.get(exercise.id)),
        sets: draft.exercises[exercise.id].sets,
      })),
    ...groupRetained(matched),
  ].map(({ exercise, sets }, index, all) => ({
    // Two stored logs of one exercise id stay two entries.
    exercise: all.findIndex((part) => part.exercise.id === exercise.id) === index ? exercise : { ...exercise, id: `${exercise.id}#${index + 1}` },
    sets,
  }));

  return getSessionAnalytics(
    { exercises: parts.map((part) => part.exercise) },
    { exercises: Object.fromEntries(parts.map((part) => [part.exercise.id, { sets: part.sets }])) },
  );
}
