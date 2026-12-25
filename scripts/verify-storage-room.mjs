import assert from "node:assert/strict";

// Room in browser storage on every browser: stored texts stay one byte per
// character for Safari, a full storage is made room in before a save fails,
// the usage warning comes before the first failed save, and a device signed in
// to the sync stores what an older app version in another tab can sync.

/** localStorage with the real limit; `safari` counts two bytes per character for a text outside Latin-1. */
class LimitedStorage {
  constructor({ safari = false, limit = 5 * 1024 * 1024 } = {}) {
    Object.assign(this, { store: new Map(), used: 0, safari, limit });
  }
  size(key, value) {
    return (key.length + value.length) * (this.safari && /[\u0100-\uffff]/.test(value) ? 2 : 1);
  }
  get length() {
    return this.store.size;
  }
  key(index) {
    return [...this.store.keys()][index] ?? null;
  }
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  setItem(key, value) {
    const text = String(value);
    const used = this.used - (this.store.has(key) ? this.size(key, this.store.get(key)) : 0) + this.size(key, text);
    if (used > this.limit) {
      throw new DOMException("full", "QuotaExceededError");
    }
    this.used = used;
    this.store.set(key, text);
  }
  removeItem(key) {
    if (this.store.has(key)) {
      this.used -= this.size(key, this.store.get(key));
      this.store.delete(key);
    }
  }
}

let storage;
const install = (options) => {
  storage = new LimitedStorage(options);
  globalThis.window = { localStorage: storage };
};
install();
console.warn = () => {};

const {
  clearSecret, clearStorageIssue, createLocalBackup, DEVICE_STORAGE_KEYS, getStorageIssues, readStorage, restoreLocalBackup, SECRET_STORAGE_KEYS,
  STORAGE_KEYS, writeDeviceValue, writeSecret, writeStorage, writeStorageBatch,
} = await import("../src/lib/storage.js");
const { SHORT_SETS_FIELD } = await import("../src/lib/sessionCodec.js");
const { getStorageUsage } = await import("../src/lib/storageHealth.js");
const { enumerateLocalRecords, hashLocalRecords } = await import("../src/lib/syncRecords.js");

const KEY = STORAGE_KEYS.sessions;
const TOKEN = SECRET_STORAGE_KEYS.syncToken;
const makeSession = (index, exerciseCount = 8) => {
  const ids = Array.from({ length: exerciseCount }, (_, exercise) => `program-1:exercise-${exercise}`);
  const sets = [1, 2, 3].map((set) => ({ reps: 8 + set, weight: 60 + (index % 10), rpe: 8 }));
  return {
    id: `session-${index}`,
    date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
    programId: "program-1",
    dayId: "day-1",
    // The dash and the letters a real workout holds.
    dayName: "Upper \u2013 strength",
    sessionNotes: "It\u2019s fine, um\u0103r ok \u{1F4AA}",
    plannedExercises: Object.fromEntries(ids.map((id) => [id, { recommendedWeight: 60, repsLabel: "8-11" }])),
    exercises: Object.fromEntries(ids.map((id) => [id, { programExerciseId: id, exerciseId: `lib-${id}`, notes: "", sets }])),
    workoutSets: ids.flatMap((id) =>
      sets.map((set, setIndex) => ({
        sessionId: `session-${index}`, programId: "program-1", dayId: "day-1", programExerciseId: id, exerciseId: `lib-${id}`,
        setNumber: setIndex + 1, plannedWeight: 60, plannedReps: "8-11", actualWeight: set.weight, actualReps: set.reps, actualRPE: 8,
        measurement: "reps", perSide: false, weightMode: "kg", loadType: "external", completed: true,
      })),
    ),
  };
};
const makeSessions = (count) => Array.from({ length: count }, (_, index) => makeSession(index));
const isShort = () => storage.getItem(KEY).includes(SHORT_SETS_FIELD);
const isNarrow = (text) => !/[\u0100-\uffff]/.test(text);

// ---------------------------------------------------------------------------
// One byte per character
// ---------------------------------------------------------------------------
{
  const values = ["dash \u2014", "\u201equotes\u201d", "\u0219i \u{1F4AA} \u2028 \ud800", "caf\u00e9", "back\\slash \\u2014 \"q\"", { "k\u0103y": ["\u0103", null, 1.5] }];
  values.forEach((part) => {
    const value = { filler: "x".repeat(400), part };
    install({ safari: true });
    assert.equal(writeStorage(STORAGE_KEYS.appUiState, value).ok, true);
    assert.ok(isNarrow(storage.getItem(STORAGE_KEYS.appUiState)), JSON.stringify(part));
    assert.deepEqual(readStorage(STORAGE_KEYS.appUiState, null), value);
    assert.deepEqual(createLocalBackup().data[STORAGE_KEYS.appUiState], value);
  });

  // Text mostly in another alphabet is kept: escaped it would be six times as long.
  const greek = { text: "\u03b1\u03b2\u03b3".repeat(100) };
  writeStorage(STORAGE_KEYS.appUiState, greek);
  assert.equal(storage.getItem(STORAGE_KEYS.appUiState), JSON.stringify(greek));
  assert.equal(getStorageUsage().characters, STORAGE_KEYS.appUiState.length + 2 * JSON.stringify(greek).length, "and counts double");
}

// ---------------------------------------------------------------------------
// The warning comes long before the first failed save, in both kinds of browser
// ---------------------------------------------------------------------------
const saved = {};
for (const safari of [true, false]) {
  install({ safari });
  const levels = [];
  let count = 0;

  for (;;) {
    if (!writeStorage(KEY, makeSessions(count + 40)).ok) {
      break;
    }
    count += 40;
    levels.push([count, getStorageUsage().level]);
  }

  const firstCount = (level) => levels.find((entry) => entry[1] === level)?.[0] ?? Infinity;
  assert.ok(firstCount("high") < firstCount("critical") && firstCount("critical") <= count, `${safari ? "Safari" : "Chromium"}: ${JSON.stringify(levels.slice(-6))}`);
  assert.equal(readStorage(KEY, []).length, count, "the failed save changed nothing");
  saved[safari] = count;
  clearStorageIssue(KEY);
}
assert.equal(saved[true], saved[false], "Safari holds as many workouts as Chromium");

// ---------------------------------------------------------------------------
// A full storage of an older version: saving goes on, nothing is lost
// ---------------------------------------------------------------------------
const OLD = makeSessions(300);
const oldText = JSON.stringify(OLD);
for (const safari of [true, false]) {
  const limit = (oldText.length + 2000) * (safari ? 2 : 1);
  const fill = () => {
    install({ safari, limit });
    storage.setItem(KEY, oldText);
  };

  fill();
  const draft = { "day-1": { notes: "x".repeat(4000) } };
  assert.equal(writeStorage(STORAGE_KEYS.workoutDrafts, draft).ok, true, "a draft still fits");
  assert.deepEqual(readStorage(STORAGE_KEYS.workoutDrafts, {}), draft);
  assert.deepEqual(readStorage(KEY, []), OLD);
  assert.deepEqual(getStorageIssues(), [], "no storage warning");

  fill();
  const next = [...OLD, makeSession(300)];
  const result = writeStorageBatch([{ key: STORAGE_KEYS.workoutDrafts, value: draft }, { key: KEY, value: next }]);
  assert.deepEqual(result, { ok: true, writtenKeys: [STORAGE_KEYS.workoutDrafts, KEY] });
  assert.deepEqual(readStorage(KEY, []), next);

  fill();
  storage.limit = storage.used + 10;
  assert.equal(writeSecret(TOKEN, "token").ok, true, "and so does what is not user data");
  assert.equal(writeDeviceValue(DEVICE_STORAGE_KEYS.syncMeta, { deviceId: "d".repeat(500) }).ok, true);
  assert.deepEqual(readStorage(KEY, []), OLD);

  // Data that still fits once it is stored shorter raises no alarm.
  fill();
  storage.limit = Infinity;
  storage.setItem(KEY, JSON.stringify(makeSessions(700)));
  assert.equal(getStorageUsage().level, "ok");
}

// A save that cannot fit at all fails as before, and everything is still there.
{
  install({ limit: 200_000 });
  assert.equal(writeStorageBatch([{ key: KEY, value: makeSessions(10) }, { key: STORAGE_KEYS.workoutDrafts, value: { a: 1 } }]).ok, true);
  const before = [...storage.store];
  const failed = writeStorageBatch([
    { key: STORAGE_KEYS.workoutDrafts, value: {} },
    { key: KEY, value: makeSessions(20) },
    { key: STORAGE_KEYS.nextPlans, value: { big: "x".repeat(300_000) } },
  ]);
  assert.deepEqual([failed.ok, failed.code, failed.failedKey, failed.rolledBack], [false, "quota", STORAGE_KEYS.nextPlans, true]);
  assert.deepEqual([...storage.store], before);
  writeStorage(STORAGE_KEYS.nextPlans, {});
}

// Putting back several keys in a full storage: the order does not matter.
{
  install({ limit: 1000 });
  const text = (length) => "x".repeat(length);
  assert.equal(writeStorage(STORAGE_KEYS.programs, text(600)).ok, true);
  assert.equal(writeStorage(STORAGE_KEYS.baselines, text(200)).ok, true);
  const before = [...storage.store];
  const failed = writeStorageBatch([
    { key: STORAGE_KEYS.programs, value: text(100) },
    { key: STORAGE_KEYS.baselines, value: text(700) },
    { key: STORAGE_KEYS.nextPlans, value: text(500) },
  ]);
  assert.equal(failed.rolledBack, true);
  assert.deepEqual([...storage.store], before);
}

// ---------------------------------------------------------------------------
// Signed in to the sync: the stored text itself is what gets synced
// ---------------------------------------------------------------------------
{
  const sessions = makeSessions(5);
  const hashes = async (value) =>
    hashLocalRecords(enumerateLocalRecords((name) => (name === "sessions" ? value : null)).records);
  const expected = await hashes(sessions);
  // An older version in another tab uses what JSON.parse gives it.
  const assertOlderVersionSyncs = async (message) => {
    assert.ok(!isShort(), message);
    assert.deepEqual(await hashes(JSON.parse(storage.getItem(KEY))), expected, message);
  };

  install();
  writeStorage(KEY, sessions);
  assert.ok(isShort(), "without an account: short");
  const writes = [];
  storage.setItem = function setItem(key, value) {
    writes.push(key);
    LimitedStorage.prototype.setItem.call(this, key, value);
  };
  assert.equal(writeSecret(TOKEN, "token").ok, true);
  assert.deepEqual(writes, [KEY, TOKEN], "in full before the other tab can see the token");
  await assertOlderVersionSyncs("signing in");
  assert.deepEqual(readStorage(KEY, []), sessions);

  assert.equal(writeStorage(KEY, readStorage(KEY, [])).ok, true);
  await assertOlderVersionSyncs("a save");
  assert.equal(writeStorageBatch([{ key: KEY, value: readStorage(KEY, []) }], { reason: "sync" }).ok, true);
  await assertOlderVersionSyncs("a pull");
  assert.equal(restoreLocalBackup(createLocalBackup()).valid, true);
  await assertOlderVersionSyncs("a restore");

  clearSecret(TOKEN);
  writeStorage(KEY, readStorage(KEY, []));
  assert.ok(isShort(), "signed out: short again");

  // Signed in with no room for the full form: still saved, still complete.
  const many = makeSessions(100);
  const limit = Math.round(JSON.stringify(many).length * 0.7);
  const backup = { ...createLocalBackup(), data: { [KEY]: many } };
  for (const [name, save] of [
    ["a save", () => writeStorage(KEY, many).ok],
    ["a batch", () => writeStorageBatch([{ key: KEY, value: many }]).ok],
    ["a restore", () => restoreLocalBackup(backup).valid],
    ["signing in", () => clearSecret(TOKEN).ok && writeStorage(KEY, many).ok && writeSecret(TOKEN, "token").ok],
  ]) {
    install({ limit });
    writeSecret(TOKEN, "token");
    assert.equal(save(), true, name);
    assert.ok(isShort(), name);
    assert.deepEqual(readStorage(KEY, []), many, name);
  }
}

console.log(`Storage room verification passed (about ${saved[true]} workouts of 8 exercises fit).`);
