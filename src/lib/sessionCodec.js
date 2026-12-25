// Short stored form of saved workouts. `session.workoutSets` repeats what
// `session.exercises` and `session.plannedExercises` already hold and is about
// two thirds of a session, so storage.js leaves it out on the way to
// localStorage and rebuilds it on the way back. Nothing outside storage.js
// sees the short form: state, backups and the sync work with full sessions.
//
// Lossless or not used: a session is shortened only when rebuilding it gives
// a deeply equal session (a missing field is not a null one). Anything else,
// including every shape this file does not know, is stored as it is.
//
// The short form replaces `workoutSets` with
//   workoutSetsShort: { v: 1, exercises: [{ id, values?, missing? }] }
// one entry per exercise in set order: `id` is its key in session.exercises,
// `values` holds profile and planned fields that cannot be derived (the same on
// every set of the exercise), `missing` the usual fields these sets lack. Changing
// the rebuild rules or the defaults needs a new `v`. An app version that does
// not know the field reads the sets from session.exercises.

export const SHORT_SETS_FIELD = "workoutSetsShort";
export const SHORT_SETS_VERSION = 1;

// Pinned by v: 1, whatever the measurement defaults become later.
const PROFILE_DEFAULTS = Object.freeze({
  measurement: "reps",
  perSide: false,
  weightMode: "kg",
  loadType: "external",
});
const PROFILE_FIELDS = Object.freeze(Object.keys(PROFILE_DEFAULTS));
// The only fields a record may state itself. What was logged always comes from
// session.exercises, so an app version that reads only those loses nothing.
const STATED_FIELDS = new Set([...PROFILE_FIELDS, "plannedWeight", "plannedReps"]);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A value JSON gives back unchanged. */
function isStorableLeaf(value) {
  return value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
}

/**
 * True when both set records hold the same fields with the same plain values.
 * An undefined field counts as absent, as in JSON; an object, NaN or anything
 * else JSON would change makes them unequal, so the session is kept whole.
 */
function areSetsEqual(left, right) {
  if (!isPlainObject(left) || !isPlainObject(right)) {
    return false;
  }

  let leftCount = 0;

  for (const key in left) {
    if (left[key] === undefined) {
      continue;
    }

    if (!isStorableLeaf(left[key]) || !hasOwn(right, key) || left[key] !== right[key]) {
      return false;
    }

    leftCount += 1;
  }

  let rightCount = 0;

  for (const key in right) {
    rightCount += right[key] === undefined ? 0 : 1;
  }

  return leftCount === rightCount;
}

/** The set records of one exercise as createWorkoutSetLogs writes them, or null. */
function buildExerciseSets(session, entry) {
  const id = entry?.id;

  if (typeof id !== "string" || !isPlainObject(session.exercises) || !hasOwn(session.exercises, id)) {
    return null;
  }

  const log = session.exercises[id];

  if (!isPlainObject(log) || !Array.isArray(log.sets)) {
    return null;
  }

  const planned =
    isPlainObject(session.plannedExercises) && hasOwn(session.plannedExercises, id) ? session.plannedExercises[id] : null;
  const values = entry.values ?? {};
  const missing = entry.missing ?? [];
  const valueFields = Object.keys(values);
  // The profile fields these sets carry; without values it is the default one.
  const profileFields = missing.length ? PROFILE_FIELDS.filter((field) => !missing.includes(field)) : PROFILE_FIELDS;
  const measurement = missing.includes("measurement")
    ? null
    : hasOwn(values, "measurement")
      ? values.measurement
      : PROFILE_DEFAULTS.measurement;
  const countField = measurement === "time" ? "seconds" : measurement === "distance" ? "meters" : null;
  const sets = [];

  for (let index = 0; index < log.sets.length; index += 1) {
    const logged = log.sets[index];

    if (!isPlainObject(logged)) {
      return null;
    }

    const actualWeight = logged.weight ?? null;
    const actualReps = logged.reps ?? null;
    const actualRPE = logged.rpe ?? null;
    const actualCount = countField ? logged[countField] ?? null : null;
    const set = {
      sessionId: session.id,
      programId: session.programId ?? null,
      dayId: session.dayId,
      programExerciseId: log.programExerciseId,
      exerciseId: log.exerciseId,
      setNumber: index + 1,
      plannedWeight: planned?.recommendedWeight ?? null,
      plannedReps: planned?.repsLabel ?? null,
      actualWeight,
      actualReps,
      actualRPE,
    };

    if (countField) {
      set[countField === "seconds" ? "actualSeconds" : "actualMeters"] = actualCount;
    }

    for (const field of profileFields) {
      set[field] = PROFILE_DEFAULTS[field];
    }

    set.completed = (actualCount ?? actualReps) !== null && actualWeight !== null && actualRPE !== null;

    for (const field of valueFields) {
      set[field] = values[field];
    }

    for (const field of missing) {
      delete set[field];
    }

    sets.push(set);
  }

  return sets;
}

function isShortRecord(record) {
  return (
    isPlainObject(record) &&
    record.v === SHORT_SETS_VERSION &&
    Array.isArray(record.exercises) &&
    record.exercises.every(
      (entry) =>
        isPlainObject(entry) &&
        (entry.values === undefined || isPlainObject(entry.values)) &&
        (entry.missing === undefined || Array.isArray(entry.missing)),
    )
  );
}

function rebuildWorkoutSets(session, record) {
  if (!isShortRecord(record)) {
    return null;
  }

  const sets = [];

  for (const entry of record.exercises) {
    const exerciseSets = buildExerciseSets(session, entry);

    if (!exerciseSets) {
      return null;
    }

    sets.push(...exerciseSets);
  }

  return sets;
}

// A copy of `session` with `field` renamed and replaced in place, so the key
// order (and with it the text of a backup) stays what it was.
function replaceField(session, field, nextField, nextValue) {
  return Object.fromEntries(
    Object.entries(session).map((entry) => (entry[0] === field ? [nextField, nextValue] : entry)),
  );
}

/**
 * The full session of a stored one. A full session is returned as it is. When
 * a session has both forms (an older app version edited a short one) the
 * written-out sets are the newer ones and the short record is dropped. A
 * short record this version cannot read is left in place: readers use
 * session.exercises and nothing is lost when the session is written again.
 */
export function expandSession(session) {
  if (!isPlainObject(session) || !hasOwn(session, SHORT_SETS_FIELD)) {
    return session;
  }

  if (session.workoutSets !== undefined) {
    const { [SHORT_SETS_FIELD]: outdated, ...full } = session;
    return full;
  }

  const record = session[SHORT_SETS_FIELD];
  const workoutSets = rebuildWorkoutSets(session, record);

  if (!workoutSets) {
    return session;
  }

  const full = replaceField(session, SHORT_SETS_FIELD, "workoutSets", workoutSets);
  recordBySession.set(full, record);
  return full;
}

function findExerciseKey(session, set) {
  if (typeof set?.programExerciseId === "string" && hasOwn(session.exercises, set.programExerciseId)) {
    return set.programExerciseId;
  }

  return (
    Object.keys(session.exercises).find((key) => {
      const log = session.exercises[key];
      return isPlainObject(log) && log.programExerciseId === set?.programExerciseId && log.exerciseId === set?.exerciseId;
    }) ?? null
  );
}

// The record entry of one exercise: compares the sets as they would be
// rebuilt with the real ones, field by field. null when a difference is not
// the same on every set.
function describeExerciseSets(session, id, sets) {
  const values = {};
  const missing = [];
  const addDifference = (field, rebuilt) => {
    if (sets.every((set, index) => set[field] === rebuilt[index][field])) {
      return true;
    }

    const value = sets[0][field];

    if (!sets.every((set) => set[field] === value)) {
      return false;
    }

    if (value === undefined) {
      missing.push(field);
      return true;
    }

    if (!STATED_FIELDS.has(field)) {
      return false;
    }

    values[field] = value;
    return true;
  };
  const build = () => buildExerciseSets(session, { id, values, missing });
  let rebuilt = build();

  // The profile first: the measurement decides which count fields exist.
  if (!rebuilt || !PROFILE_FIELDS.every((field) => addDifference(field, rebuilt))) {
    return null;
  }

  rebuilt = build();
  const fields = new Set([...Object.keys(rebuilt[0]), ...Object.keys(sets[0])]);

  if (![...fields].every((field) => addDifference(field, rebuilt))) {
    return null;
  }

  return {
    id,
    ...(Object.keys(values).length ? { values } : {}),
    ...(missing.length ? { missing } : {}),
  };
}

function isLosslessRecord(session, record) {
  const sets = session.workoutSets;
  const rebuilt = rebuildWorkoutSets(session, record);

  return Boolean(rebuilt) && rebuilt.length === sets.length && rebuilt.every((set, index) => areSetsEqual(set, sets[index]));
}

// The record found for a session object, so a save works it out for the new
// workout only. A hit is still checked against the sets it stands for: a
// session changed in place can never be stored with an outdated record.
const recordBySession = new WeakMap();

/** The short record of a full session, or null when it cannot be lossless. */
function getShortRecord(session) {
  if (!Array.isArray(session.workoutSets) || !session.workoutSets.length || !isPlainObject(session.exercises)) {
    return null;
  }

  const known = recordBySession.get(session);

  if (known && isLosslessRecord(session, known)) {
    return known;
  }

  const record = createShortRecord(session);

  if (!record || !isLosslessRecord(session, record)) {
    recordBySession.delete(session);
    return null;
  }

  recordBySession.set(session, record);
  return record;
}

function createShortRecord(session) {
  const sets = session.workoutSets;

  if (!sets.every(isPlainObject)) {
    return null;
  }

  const exercises = [];
  let start = 0;

  while (start < sets.length) {
    const id = findExerciseKey(session, sets[start]);
    const count = id === null ? 0 : session.exercises[id]?.sets?.length ?? 0;
    const group = sets.slice(start, start + count);

    // An exercise listed twice holds sets its log does not have.
    if (!count || group.length !== count || exercises.some((entry) => entry.id === id)) {
      return null;
    }

    const entry = describeExerciseSets(session, id, group);

    if (!entry) {
      return null;
    }

    exercises.push(entry);
    start += count;
  }

  return { v: SHORT_SETS_VERSION, exercises };
}

/** The form of a session that goes to storage: short when lossless, else as it is. */
export function compactSession(session) {
  const full = expandSession(session);

  if (!isPlainObject(full) || hasOwn(full, SHORT_SETS_FIELD)) {
    return full;
  }

  const record = getShortRecord(full);

  return record ? replaceField(full, "workoutSets", SHORT_SETS_FIELD, record) : full;
}

/** compactSession for the stored list; anything that is not a list passes through. */
export function compactSessions(sessions) {
  return Array.isArray(sessions) ? sessions.map(compactSession) : sessions;
}

/** expandSession for the stored list; anything that is not a list passes through. */
export function expandSessions(sessions) {
  return Array.isArray(sessions) ? sessions.map(expandSession) : sessions;
}
