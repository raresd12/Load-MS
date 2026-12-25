import assert from "node:assert/strict";

// A backup is checked in full before anything on the device is touched: a
// file from a newer version and a key that holds the wrong kind of data are
// refused. Everything the app exported so far still restores.

class MemoryLocalStorage {
  constructor() {
    this.store = new Map();
    this.changes = 0;
  }
  getItem(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }
  setItem(key, value) {
    this.changes += 1;
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.changes += 1;
    this.store.delete(key);
  }
}
let storage;
const install = () => {
  storage = new MemoryLocalStorage();
  globalThis.window = { localStorage: storage };
};
install();
console.warn = () => {};

const { createLocalBackup, getStorageKeyKind, readStorage, readStorageResult, restoreLocalBackup, STORAGE_KEYS, validateLocalBackup, writeStorage } =
  await import("../src/lib/storage.js");
const { COLLECTIONS } = await import("../src/lib/repository.js");
const { seedDefaultProgramIfNeeded } = await import("../src/lib/programStorage.js");

const file = (data, fields = {}) => ({ app: createLocalBackup().app, schemaVersion: 1, exportedAt: "2026-01-01T00:00:00.000Z", data, ...fields });

/** Refused with a clear message, and the device is exactly as it was. */
function assertRefused(backup, pattern, message) {
  install();
  writeStorage(STORAGE_KEYS.sessions, [{ id: "mine", date: "2026-01-01T00:00:00.000Z" }]);
  writeStorage(STORAGE_KEYS.programs, [{ id: "p1", name: "Mine" }]);
  const before = [...storage.store];
  storage.changes = 0;

  const checked = validateLocalBackup(backup);
  assert.equal(checked.valid, false, message);
  assert.match(checked.error, pattern, message);
  assert.match(checked.error, /Nothing on this device was changed\./, message);
  assert.equal(restoreLocalBackup(backup).valid, false, message);
  assert.equal(storage.changes, 0, `${message}: storage was not touched`);
  assert.deepEqual([...storage.store], before);
}

// ---------------------------------------------------------------------------
// One kind per key, the same as the repository's
// ---------------------------------------------------------------------------
const names = Object.keys(STORAGE_KEYS);
names.forEach((name) => assert.ok(["list", "map", "value"].includes(getStorageKeyKind(name)), `${name} has a kind`));
const collections = Array.isArray(COLLECTIONS) ? COLLECTIONS : Object.values(COLLECTIONS);
assert.ok(collections.length > 10);
collections.forEach((collection) => assert.equal(collection.kind, getStorageKeyKind(collection.name), collection.name));
assert.equal(getStorageKeyKind("toString"), null);

// ---------------------------------------------------------------------------
// Refused
// ---------------------------------------------------------------------------
for (const version of [2, 99, "99", 1.5, Infinity]) {
  assertRefused(file({ [STORAGE_KEYS.sessions]: [] }, { schemaVersion: version }), /newer version of the app/, `version ${version}`);
}
for (const version of [0, -1, "abc", {}, true]) {
  assertRefused(file({ [STORAGE_KEYS.sessions]: [] }, { schemaVersion: version }), /damaged/, `version ${JSON.stringify(version)}`);
}
assertRefused(file({ [STORAGE_KEYS.sessions]: {} }), /cannot be read: workouts\./, "sessions = {}");

const WRONG = { list: [{}, "text", 5, true, "[]", ""], map: [[], [{}], "text", 5, true, "{}", ""], value: [[], [1]] };
names.forEach((name) => {
  WRONG[getStorageKeyKind(name)].forEach((value) => {
    // Text that is not JSON is what a key held when it was unreadable: see below.
    if (typeof value === "string" && getStorageKeyKind(name) !== "value" && !["[]", "{}"].includes(value)) {
      return;
    }
    assertRefused(file({ [STORAGE_KEYS[name]]: value }), /damaged/, `${name} = ${JSON.stringify(value)}`);
  });
});
assertRefused(
  file({ [STORAGE_KEYS.programs]: {}, [STORAGE_KEYS.sessions]: [], [STORAGE_KEYS.readinessByDate]: [] }),
  /daily check-ins, programs|programs, daily check-ins/,
  "every wrong part is named",
);

// Workouts that were unreadable when the file was made never replace the
// readable ones of this device, named in corruptKeys or not.
for (const text of ["hello", "", "{broken"]) {
  assertRefused(file({ [STORAGE_KEYS.sessions]: text }), /workouts in this backup file cannot be read/, `unreadable workouts ${JSON.stringify(text)}`);
  assertRefused(file({ [STORAGE_KEYS.sessions]: text }, { corruptKeys: [STORAGE_KEYS.sessions] }), /would remove the workouts/, "named as unreadable");
}
// Without readable workouts there is nothing to protect: the rest of the file comes back.
for (const held of [null, "[]", "{also broken"]) {
  install();
  if (held !== null) {
    storage.setItem(STORAGE_KEYS.sessions, held);
  }
  assert.equal(restoreLocalBackup(file({ [STORAGE_KEYS.sessions]: "{broken", [STORAGE_KEYS.programs]: [{ id: "p" }] })).valid, true);
  assert.equal(readStorageResult(STORAGE_KEYS.sessions, []).corrupt, true, "still flagged as unreadable");
  assert.deepEqual(readStorage(STORAGE_KEYS.programs, []), [{ id: "p" }]);
}

// ---------------------------------------------------------------------------
// Still restored
// ---------------------------------------------------------------------------
install();
seedDefaultProgramIfNeeded();
writeStorage(STORAGE_KEYS.sessions, [{ id: "s1", date: "2026-01-01T00:00:00.000Z", exercises: {} }]);
writeStorage(STORAGE_KEYS.appUiState, { page: "home" });
storage.setItem(STORAGE_KEYS.setupCues, "{unreadable");
const real = JSON.parse(JSON.stringify(createLocalBackup()));
const original = new Map(storage.store);
install();
assert.equal(restoreLocalBackup(real).valid, true);
names
  .map((name) => STORAGE_KEYS[name])
  .filter((key) => original.has(key))
  .forEach((key) => assert.equal(storage.getItem(key), original.get(key), `${key} comes back as it was`));

const { schemaVersion, ...unversioned } = real;
install();
assert.equal(restoreLocalBackup(unversioned).valid, true, "a file from before the version field");

const { corruptKeys, ...unnamed } = real;
install();
assert.equal(restoreLocalBackup(unnamed).valid, true, "a file from before corruptKeys");
assert.equal(readStorageResult(STORAGE_KEYS.setupCues, {}).corrupt, true, "the unreadable text is still flagged as such");
assert.equal(storage.getItem(STORAGE_KEYS.setupCues), "{unreadable");

install();
assert.equal(restoreLocalBackup(file({ [STORAGE_KEYS.sessions]: null, [STORAGE_KEYS.activeProgramId]: null, [STORAGE_KEYS.programs]: [{ id: "p" }] })).valid, true);
assert.equal(storage.getItem(STORAGE_KEYS.sessions), null, "null means nothing was stored");
assert.deepEqual(readStorage(STORAGE_KEYS.sessions, []), []);
assert.deepEqual(readStorage(STORAGE_KEYS.programs, []), [{ id: "p" }]);

install();
const mixed = file({ [STORAGE_KEYS.sessions]: [], "rpe-tracker.something-else.v9": { a: 1 } });
assert.deepEqual(restoreLocalBackup(mixed).ignoredKeys, ["rpe-tracker.something-else.v9"], "unknown keys are named, not refused");

console.log("Storage backup shape verification passed.");
