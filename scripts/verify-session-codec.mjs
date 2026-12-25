import assert from "node:assert/strict";

// The short stored form of saved workouts (src/lib/sessionCodec.js): lossless
// or not used, applied only at the storage boundary, invisible to state,
// backups and the sync.

class MemoryLocalStorage {
  constructor() {
    this.store = new Map();
  }
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
}

let storage;
const install = () => {
  storage = new MemoryLocalStorage();
  globalThis.window = { localStorage: storage };
};
install();

const { compactSession, compactSessions, expandSession, expandSessions, SHORT_SETS_FIELD } = await import(
  "../src/lib/sessionCodec.js"
);
const { createLocalBackup, readStorage, readStorageResult, restoreLocalBackup, STORAGE_KEYS, writeStorage, writeStorageBatch } =
  await import("../src/lib/storage.js");
const { readCollection, writeCollections } = await import("../src/lib/repository.js");
const { canonicalJson, enumerateLocalRecords, hashLocalRecords } = await import("../src/lib/syncRecords.js");
const { getPlanForDay } = await import("../src/lib/progression.js");
const { getProgramDayViewModels, getPrograms, seedDefaultProgramIfNeeded } = await import("../src/lib/programStorage.js");
const { buildResolvedPlan } = await import("../src/lib/sessionEdit.js");
const { createDraft, getExerciseLog } = await import("../src/lib/sessionNormalize.js");
const { computeSessionAdherence, countLoggedSetsByExercise } = await import("../src/lib/adherence.js");
const { buildWorkoutSaveBundle } = await import("../src/lib/workoutSave.js");

const json = (value) => JSON.parse(JSON.stringify(value));
const size = (value) => JSON.stringify(value).length;
// What a reader gets after the session went through storage.
const roundTrip = (session) => expandSession(json(compactSession(session)));

/** Lossless, and storing what was read gives the same text (two tabs never answer each other's writes). */
function assertLossless(session, message, { short = null } = {}) {
  const stored = compactSession(session);
  const text = JSON.stringify(stored);
  const read = expandSession(JSON.parse(text));

  assert.deepEqual(read, json(session), `${message}: read back unchanged`);
  assert.equal(JSON.stringify(compactSession(read)), text, `${message}: writing it again changes nothing`);

  if (short !== null) {
    assert.equal(SHORT_SETS_FIELD in stored, short, `${message}: ${short ? "short" : "whole"} form`);
    assert.equal("workoutSets" in stored, !short, `${message}: the sets are ${short ? "left out" : "kept"}`);
  }
}

// ---------------------------------------------------------------------------
// Real sessions: every training day of the built-in programs
// ---------------------------------------------------------------------------
seedDefaultProgramIfNeeded();

const REAL_SESSIONS = [];
getPrograms().forEach((program) => {
  const programDays = getProgramDayViewModels(program.id);

  programDays
    .filter((day) => day.exercises.length)
    .forEach((baseDay, dayIndex) => {
      // One exercise per side, one timed, one by distance, one with nothing logged.
      const day = {
        ...baseDay,
        exercises: baseDay.exercises.map((exercise, index) => ({
          ...exercise,
          ...(index === 1 ? { perSide: true } : {}),
          ...(index === 2 ? { measurement: "time" } : {}),
          ...(index === 3 ? { measurement: "distance" } : {}),
        })),
      };
      const now = new Date(Date.UTC(2026, 5, 1 + REAL_SESSIONS.length, 9));
      const plan = buildResolvedPlan(program.id, day, getPlanForDay(day, null));
      const draft = createDraft(day, plan);

      day.exercises.forEach((exercise, index) => {
        draft.exercises[exercise.id].sets.forEach((set, setIndex) => {
          if (index === 4 || (index === 5 && setIndex === 1)) {
            return;
          }
          set[index === 2 ? "seconds" : index === 3 ? "meters" : "reps"] = String(8 + setIndex);
          set.weight = exercise.loadType === "external" ? String(40 + setIndex * 1.25) : setIndex ? "BW" : "5";
          set.rpe = "7.5";
        });
      });
      draft.sessionRpe = "7";
      draft.sessionNotes = "Umăr ok, „bine”";

      REAL_SESSIONS.push(
        buildWorkoutSaveBundle({
          day,
          draft,
          plan,
          program,
          programDays,
          todayDateKey: "2026-06-01",
          readinessEntry: { wellness: { soreness: 3, fatigue: 3, mood: 4, stress: 3, sleep: 4 } },
          now,
          id: `session-${dayIndex}-${program.id}`,
        }).session,
      );
    });
});

assert.ok(REAL_SESSIONS.length >= 8, "sessions of both programs");
REAL_SESSIONS.forEach((session) => {
  assertLossless(session, session.dayName, { short: true });
  assert.equal(JSON.stringify(roundTrip(session)), JSON.stringify(session), "even the key order is kept");
  assert.equal(size(roundTrip(session)), size(session));
});

const before = size(REAL_SESSIONS) / REAL_SESSIONS.length;
const after = size(compactSessions(REAL_SESSIONS)) / REAL_SESSIONS.length;
assert.ok(after < before * 0.5, `the stored text is less than half (${Math.round(before)} -> ${Math.round(after)})`);

// Keys sorted at every level, as the server sends a body back.
REAL_SESSIONS.forEach((session) => {
  const pulled = JSON.parse(canonicalJson(session));
  assertLossless(pulled, "a pulled session", { short: true });
  assert.equal(canonicalJson(roundTrip(pulled)), canonicalJson(session), "same content for the sync");
});

// ---------------------------------------------------------------------------
// Hand-made shapes: short when derivable, whole when not
// ---------------------------------------------------------------------------
function makeSession(change = () => {}) {
  const sets = [
    { reps: 8, weight: 60, rpe: 8 },
    { reps: 7, weight: 60, rpe: 8.5 },
    { reps: null, weight: null, rpe: null },
  ];
  const session = {
    id: "s1",
    date: "2026-05-01T10:00:00.000Z",
    programId: "p1",
    dayId: "d1",
    plannedExercises: { bench: { sets: 3, repsLabel: "6-8", recommendedWeight: 60 }, row: { repsLabel: "8-10" } },
    exercises: {
      bench: { programExerciseId: "bench", exerciseId: "lib-bench", notes: "", sets },
      row: { programExerciseId: "row", exerciseId: "lib-row", notes: "", sets: [{ reps: 10, weight: "BW", rpe: 7 }] },
    },
    workoutSets: ["bench", "row"].flatMap((id) =>
      (id === "bench" ? sets : [{ reps: 10, weight: "BW", rpe: 7 }]).map((set, index) => ({
        sessionId: "s1",
        programId: "p1",
        dayId: "d1",
        programExerciseId: id,
        exerciseId: `lib-${id}`,
        setNumber: index + 1,
        plannedWeight: id === "bench" ? 60 : null,
        plannedReps: id === "bench" ? "6-8" : "8-10",
        actualWeight: set.weight,
        actualReps: set.reps,
        actualRPE: set.rpe,
        measurement: "reps",
        perSide: false,
        weightMode: "kg",
        loadType: "external",
        completed: set.reps !== null,
      })),
    ),
    analytics: {},
  };

  change(session);
  return session;
}

const each = (session, change) => session.workoutSets.forEach(change);
const SHORT_CASES = {
  plain: () => {},
  "sets from before the profile fields": (session) =>
    each(session, (set) => ["measurement", "perSide", "weightMode", "loadType"].forEach((field) => delete set[field])),
  "a missing planned weight": (session) => each(session, (set) => delete set.plannedWeight),
  "a null profile field": (session) => each(session, (set) => (set.loadType = null)),
  "another planned weight than the snapshot": (session) => each(session, (set) => (set.plannedWeight = 55)),
  "another weight mode": (session) => each(session, (set) => (set.weightMode = "per dumbbell")),
  "no program": (session) => {
    session.programId = null;
    each(session, (set) => (set.programId = null));
  },
  "a session without the programId field": (session) => {
    delete session.programId;
    each(session, (set) => (set.programId = null));
  },
  "exercises in another order than the sets": (session) => {
    session.exercises = { row: session.exercises.row, bench: session.exercises.bench };
  },
  "an exercise with a log and no sets": (session) => {
    session.exercises.curl = { programExerciseId: "curl", exerciseId: "lib-curl", sets: [] };
  },
  "logs keyed by the Library id": (session) => {
    session.exercises = { "lib-bench": session.exercises.bench, "lib-row": session.exercises.row };
    each(session, (set) => (set.plannedWeight = null));
    each(session, (set) => (set.plannedReps = null));
  },
};
const WHOLE_CASES = {
  "planned weight differs inside an exercise": (session) => (session.workoutSets[1].plannedWeight = 65),
  "a set missing from the list": (session) => session.workoutSets.splice(1, 1),
  "one set more than the log": (session) => session.workoutSets.push({ ...session.workoutSets[3], setNumber: 2 }),
  "sets of two exercises mixed": (session) => session.workoutSets.reverse(),
  "a different count than the log": (session) => (session.workoutSets[0].actualReps = 9),
  "null in one set, missing in another": (session) => delete session.workoutSets[2].actualRPE,
  "a field this file does not know": (session) => each(session, (set) => (set.source = "import")),
  "one logged value for all sets, another in the log": (session) => (session.workoutSets[3].actualReps = 11),
  "a field on one set only": (session) => (session.workoutSets[0].tempo = "3-1-1"),
  "a set with an object in it": (session) => each(session, (set) => (set.extra = { deep: true })),
  "a list of logs": (session) => (session.exercises = Object.values(session.exercises)),
  "no logs": (session) => delete session.exercises,
  "no sets": (session) => (session.workoutSets = []),
  "sets that are not a list": (session) => (session.workoutSets = { 0: "x" }),
  "null sets": (session) => (session.workoutSets = null),
  "a null set": (session) => session.workoutSets.push(null),
  "sets without ids": (session) => each(session, (set) => delete set.programExerciseId),
};

Object.entries(SHORT_CASES).forEach(([name, change]) => assertLossless(makeSession(change), name, { short: true }));
Object.entries(WHOLE_CASES).forEach(([name, change]) => {
  const session = makeSession(change);
  const stored = compactSession(session);
  assert.equal(stored, session, `${name}: stored as it is`);
  assert.deepEqual(roundTrip(session), json(session), name);
});

// A field that is null is not a field that is missing.
const withNull = makeSession((session) => each(session, (set) => (set.plannedWeight = null)));
const withoutIt = makeSession((session) => each(session, (set) => delete set.plannedWeight));
assert.ok(roundTrip(withNull).workoutSets.every((set) => set.plannedWeight === null));
assert.ok(roundTrip(withoutIt).workoutSets.every((set) => !("plannedWeight" in set)));

// What JSON changes (NaN, undefined) reads back exactly as it did before.
const odd = makeSession((session) => {
  session.workoutSets[0].actualWeight = NaN;
  session.exercises.bench.sets[0].weight = NaN;
  session.exercises.row.sets[0].seconds = undefined;
  session.workoutSets[3].note = undefined;
});
assert.deepEqual(roundTrip(odd), json(odd), "NaN and undefined end up as without the short form");

for (const value of [null, undefined, 5, "text", [], { id: "s1" }]) {
  assert.equal(compactSession(value), value);
  assert.equal(expandSession(value), value);
}
assert.deepEqual(compactSessions({ not: "a list" }), { not: "a list" });
assert.deepEqual(expandSessions([null, 3, "x"]), [null, 3, "x"], "broken entries are not dropped");

// ---------------------------------------------------------------------------
// Many random changes: whatever happens to a session, nothing is lost
// ---------------------------------------------------------------------------
{
  let seed = 20261225;
  const random = (count) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed % count;
  };
  const VALUES = [null, 0, 1, 7.5, "BW", "", "reps", "time", "distance", true, false, undefined, "bench", { a: 1 }];
  const FIELDS = ["actualReps", "actualWeight", "actualRPE", "actualSeconds", "actualMeters", "plannedWeight", "plannedReps", "setNumber",
    "measurement", "perSide", "loadType", "completed", "exerciseId", "programExerciseId", "sessionId", "dayId", "other"];
  let shortCount = 0;

  for (let round = 0; round < 4000; round += 1) {
    const session = round % 2 ? makeSession() : json(REAL_SESSIONS[random(REAL_SESSIONS.length)]);
    const changes = random(4);

    for (let index = 0; index < changes; index += 1) {
      const value = VALUES[random(VALUES.length)];
      const field = FIELDS[random(FIELDS.length)];
      const logs = Object.values(session.exercises);
      const log = logs[random(logs.length)];
      const kind = random(6);

      if (kind === 0) {
        session.workoutSets.forEach((set) => (set[field] = value));
      } else if (kind === 1) {
        session.workoutSets[random(session.workoutSets.length)][field] = value;
      } else if (kind === 2) {
        session.workoutSets.forEach((set) => delete set[field]);
      } else if (kind === 3 && log.sets.length) {
        log.sets[random(log.sets.length)][["reps", "weight", "rpe", "seconds"][random(4)]] = value;
      } else if (kind === 4) {
        const target = log.programExerciseId;
        session.workoutSets.filter((set) => set.programExerciseId === target).forEach((set) => (set[field] = value));
      } else {
        delete session[["programId", "dayId", "plannedExercises", "analytics"][random(4)]];
      }
    }

    assertLossless(session, `random session ${round}`);
    shortCount += SHORT_SETS_FIELD in compactSession(session) ? 1 : 0;
  }

  assert.ok(shortCount > 1000 && shortCount < 4000, `both forms were exercised (${shortCount} of 4000 short)`);
}

// ---------------------------------------------------------------------------
// The remembered record never outlives a change of the session
// ---------------------------------------------------------------------------
{
  const session = makeSession();
  const first = compactSession(session);
  assert.equal(compactSession(session)[SHORT_SETS_FIELD], first[SHORT_SETS_FIELD], "found once per session object");
  session.workoutSets[0].actualReps = 12;
  assert.equal(compactSession(session), session, "changed in place: the difference is not hidden");
  session.exercises.bench.sets[0].reps = 12;
  assertLossless(session, "changed in both places", { short: true });
}

// ---------------------------------------------------------------------------
// Other versions of the app
// ---------------------------------------------------------------------------
{
  // An older version edited a short session: it wrote the sets out again and
  // carried the unknown field along. The sets it wrote are the newer ones.
  const stored = json(compactSession(makeSession()));
  const edited = makeSession((session) => {
    session.exercises.bench.sets[0].reps = 5;
    session.workoutSets[0].actualReps = 5;
  });
  const both = { ...stored, exercises: edited.exercises, workoutSets: edited.workoutSets };
  assert.deepEqual(expandSession(both), edited, "the written-out sets win and the short record goes");
  assert.deepEqual(roundTrip(both), edited);

  // A short record of a later version stays where it is.
  const future = { ...stored, [SHORT_SETS_FIELD]: { v: 2, packed: "???" } };
  assert.equal(expandSession(future), future);
  assert.equal(compactSession(future), future, "and is written back untouched");
  assert.equal(getExerciseLog(future, "bench").sets.length, 3, "its sets are read from the exercise logs");

  for (const broken of [null, {}, { v: 1 }, { v: 1, exercises: [null] }, { v: 1, exercises: [{ id: "gone" }] }, { v: 1, exercises: [{ id: "bench", missing: 5 }] }]) {
    const session = { ...stored, [SHORT_SETS_FIELD]: broken };
    assert.equal(expandSession(session), session, "an unreadable short record is no crash and no loss");
  }
}

// An older version in another tab reads the short form as a session without
// workoutSets and falls back to session.exercises: same sets, same counts.
REAL_SESSIONS.forEach((session) => {
  const full = json(session);
  const short = json(compactSession(session));
  const day = { exercises: Object.keys(full.exercises).map((id) => ({ id, programExerciseId: id, name: id })) };
  assert.ok(!("workoutSets" in short));
  assert.deepEqual(short.exercises, full.exercises, "the logs themselves are never touched");
  day.exercises.forEach((exercise) => assert.deepEqual(getExerciseLog(short, exercise), getExerciseLog(full, exercise)));
  assert.deepEqual([...countLoggedSetsByExercise(short)], [...countLoggedSetsByExercise(full)]);
  assert.deepEqual(computeSessionAdherence({ session: short }), computeSessionAdherence({ session: full }));
});

// ---------------------------------------------------------------------------
// The storage boundary
// ---------------------------------------------------------------------------
const KEY = STORAGE_KEYS.sessions;
const sessions = json(REAL_SESSIONS);
const whole = JSON.stringify(sessions);
const isShort = (text) => text.length < whole.length / 2 && text.includes(SHORT_SETS_FIELD);

install();
storage.setItem(KEY, whole);
assert.deepEqual(readStorage(KEY, []), sessions, "sessions stored by an older version load unchanged");
assert.equal(writeStorage(KEY, readStorage(KEY, [])).ok, true);
assert.ok(isShort(storage.getItem(KEY)), "writeStorage stores the short form");
assert.deepEqual(readStorageResult(KEY, []).value, sessions, "readers get the full sessions");
assert.deepEqual(readCollection("sessions"), sessions);

install();
assert.equal(writeStorageBatch([{ key: KEY, value: sessions }, { key: STORAGE_KEYS.nextPlans, value: {} }]).ok, true);
assert.ok(isShort(storage.getItem(KEY)), "so does a batch");
assert.equal(writeCollections([{ name: "sessions", value: sessions }], { reason: "sync" }).ok, true);
assert.ok(isShort(storage.getItem(KEY)), "and the sync's write");

// Another key is never shortened, even when it holds sessions.
writeStorage(STORAGE_KEYS.syncConflicts, [{ id: "c1", body: sessions[0] }]);
assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEYS.syncConflicts)), [{ id: "c1", body: sessions[0] }]);

// Backup: today's full format, so an older version can restore it.
const backup = createLocalBackup();
assert.deepEqual(backup.data[KEY], sessions, "a backup holds full sessions");
assert.ok(!JSON.stringify(backup).includes(SHORT_SETS_FIELD), "and nothing of the short form");
assert.equal(JSON.stringify(backup.data[KEY]), whole, "byte for byte what was exported before");

install();
assert.equal(restoreLocalBackup(json(backup)).valid, true);
assert.ok(isShort(storage.getItem(KEY)), "a restored backup is stored short");
assert.deepEqual(readStorage(KEY, []), sessions);

// A backup exported by an older tab over the short text still restores in full.
install();
const olderExport = { ...json(backup), data: { [KEY]: json(compactSessions(sessions)) } };
assert.equal(restoreLocalBackup(olderExport).valid, true);
assert.deepEqual(readStorage(KEY, []), sessions);

// The sync sees the same bodies and the same hashes.
{
  const bodies = async (list) => {
    install();
    storage.setItem(KEY, list);
    const { records, invalid } = enumerateLocalRecords((name) => (name === "sessions" ? readCollection("sessions") : null));
    assert.deepEqual(invalid, []);
    return hashLocalRecords(records);
  };
  const fromWhole = await bodies(whole);
  const fromShort = await bodies(JSON.stringify(compactSessions(sessions)));
  assert.deepEqual(fromShort, fromWhole, "same bodies, ids and content hashes");
  assert.equal(fromShort.length, sessions.length);
}

// Unreadable text and wrong shapes behave as before.
{
  const warn = console.warn;
  console.warn = () => {};
  install();
  storage.setItem(KEY, "{broken");
  assert.equal(readStorageResult(KEY, []).corrupt, true);
  assert.equal(writeStorage(KEY, sessions).code, "corrupt");
  assert.equal(storage.getItem(KEY), "{broken");
  console.warn = warn;
}

console.log(
  `Session codec verification passed (${REAL_SESSIONS.length} real sessions, ${Math.round(before)} -> ${Math.round(after)} characters each).`,
);
