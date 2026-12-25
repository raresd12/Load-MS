import assert from "node:assert/strict";

// Storage usage, persistence and the "save a copy" reminder.

class MemoryLocalStorage {
  constructor() {
    this.store = new Map();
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
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
}
const storage = new MemoryLocalStorage();
globalThis.window = { localStorage: storage };

const health = await import("../src/lib/storageHealth.js");
console.warn = () => {};
const { createLocalBackup, DEVICE_STORAGE_KEYS, getTrackedStorageKeys, resetLocalAppData, restoreLocalBackup, STORAGE_KEYS, writeStorage } =
  await import("../src/lib/storage.js");
const { getBackupReminder, getPersistenceState, getStorageUsage, requestPersistentStorage } = health;

// ---------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------
const empty = getStorageUsage();
assert.deepEqual(empty, { available: true, characters: 0, totalCharacters: 0, limit: 5_000_000, share: 0, level: "ok" });

storage.setItem("rpe-tracker.a", "x".repeat(87));
storage.setItem("other", "y".repeat(45));
assert.equal(getStorageUsage().characters, 100, "keys and values of the app");
assert.equal(getStorageUsage().totalCharacters, 150, "everything on the address shares the limit");

const levelAt = (characters) => {
  storage.setItem("rpe-tracker.a", "x".repeat(characters - 50 - "rpe-tracker.a".length));
  return getStorageUsage();
};
assert.equal(levelAt(3_999_999).level, "ok");
assert.equal(levelAt(4_000_000).level, "high");
assert.equal(levelAt(4_499_999).level, "high");
assert.equal(levelAt(4_500_000).level, "critical");
assert.equal(levelAt(4_500_000).share, 0.9);
assert.equal(levelAt(5_200_000).share, 1, "never more than full");
storage.store.clear();

const withWindow = async (value, run) => {
  const previous = globalThis.window;
  globalThis.window = value;
  try {
    return await run();
  } finally {
    globalThis.window = previous;
  }
};
const blocked = { get localStorage() { throw new Error("blocked"); } };
for (const value of [undefined, {}, blocked]) {
  const usage = await withWindow(value, () => getStorageUsage());
  assert.deepEqual([usage.available, usage.level], [false, "ok"], "no storage: no crash, no warning");
}

// ---------------------------------------------------------------------------
// Persistence: works without the API, never throws
// ---------------------------------------------------------------------------
const setNavigator = (value) => Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
const fails = () => Promise.reject(new Error("no"));
const throws = () => {
  throw new Error("no");
};

for (const navigator of [undefined, {}, { storage: null }, { storage: {} }, { get storage() { return throws(); } },
  { storage: { persisted: fails, persist: fails } }, { storage: { persisted: throws, persist: throws } }]) {
  setNavigator(navigator);
  assert.equal(await getPersistenceState(), "unsupported");
  assert.equal(await requestPersistentStorage(), "unsupported");
}

let asked = 0;
const manager = {
  granted: false,
  answer: true,
  async persisted() {
    assert.equal(this, manager, "called as a method");
    return this.granted;
  },
  async persist() {
    asked += 1;
    this.granted = this.answer;
    return this.granted;
  },
};
setNavigator({ storage: manager });
assert.equal(await getPersistenceState(), "not-persisted");
assert.equal(asked, 0, "looking asks nothing");
assert.equal(await requestPersistentStorage(), "persisted");
assert.equal(await requestPersistentStorage(), "persisted");
assert.equal(asked, 1, "granted once: not asked again");
Object.assign(manager, { granted: false, answer: false });
assert.equal(await requestPersistentStorage(), "not-persisted");

// ---------------------------------------------------------------------------
// Reminder
// ---------------------------------------------------------------------------
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-06-30T12:00:00.000Z");
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY).toISOString();
const workouts = (...days) => days.map((day, index) => ({ id: `s${index}`, date: daysAgo(day) }));
const ask = (options) => getBackupReminder({ now: NOW, ...options });

assert.equal(ask({ sessions: [] }).due, false);
assert.equal(ask({ sessions: workouts(1, 2) }).due, false, "two workouts: not yet");
const first = ask({ sessions: workouts(1, 2, 3) });
assert.deepEqual([first.due, first.reason, first.workoutsSinceBackup], [true, "first", 3]);
assert.equal(first.message, "Your 3 workouts are saved only on this device. Save a copy so you do not lose them.");
assert.equal(ask({ sessions: workouts(1, 2, 3), isSynced: true }).due, false, "never on a synced device");

assert.equal(ask({ sessions: workouts(1, 2, 3), dismissedAt: daysAgo(13.9) }).due, false, "quiet for two weeks");
assert.equal(ask({ sessions: workouts(1, 2, 3), dismissedAt: daysAgo(14) }).due, true, "then again");

assert.equal(ask({ sessions: workouts(1, 40), lastBackupAt: daysAgo(29.9) }).due, false);
const monthly = ask({ sessions: workouts(1, 40), lastBackupAt: daysAgo(30) });
assert.deepEqual([monthly.due, monthly.reason, monthly.workoutsSinceBackup], [true, "monthly", 1]);
assert.equal(monthly.message, "You have 1 workout since your last saved copy. Save a new one so you do not lose it.");
assert.equal(ask({ sessions: workouts(40, 50), lastBackupAt: daysAgo(35) }).due, false, "nothing new to save");
assert.equal(ask({ sessions: [{ date: daysAgo(40), updatedAt: daysAgo(2) }], lastBackupAt: daysAgo(35) }).due, true, "an edited workout is new");
assert.equal(ask({ sessions: workouts(1, 40), lastBackupAt: daysAgo(40), dismissedAt: daysAgo(3) }).due, false);

// A clock that was wrong once can never silence it.
assert.equal(ask({ sessions: workouts(1, 2, 3), dismissedAt: daysAgo(-400) }).due, true);
assert.equal(ask({ sessions: workouts(1, 2, 3), lastBackupAt: daysAgo(-400) }).due, true);
for (const odd of [{}, { sessions: null }, { sessions: [null, 5, "x"] }, { sessions: workouts(1, 2, 3), now: "nonsense" }, { lastBackupAt: "nonsense" }]) {
  assert.equal(ask(odd).due, false);
}
assert.equal(getBackupReminder().due, false);

// ---------------------------------------------------------------------------
// The stored times stay on the device
// ---------------------------------------------------------------------------
const KEY = DEVICE_STORAGE_KEYS.backupReminder;
assert.deepEqual(health.readBackupReminderState(), { lastBackupAt: null, dismissedAt: null });
assert.equal(health.dismissBackupReminder(NOW).ok, true);
assert.deepEqual(health.readBackupReminderState(), { lastBackupAt: null, dismissedAt: NOW.toISOString() });
assert.equal(health.recordBackupSaved(NOW).ok, true);
assert.deepEqual(health.readBackupReminderState(), { lastBackupAt: NOW.toISOString(), dismissedAt: null });

assert.ok(!getTrackedStorageKeys().includes(KEY));
writeStorage(STORAGE_KEYS.sessions, workouts(1));
assert.ok(!JSON.stringify(createLocalBackup()).includes(KEY), "never in a backup");
const foreign = createLocalBackup();
foreign.data[KEY] = { lastBackupAt: daysAgo(0), dismissedAt: null };
storage.removeItem(KEY);
assert.equal(restoreLocalBackup(foreign).valid, true);
assert.equal(storage.getItem(KEY), null, "and never taken from one");

health.recordBackupSaved(NOW);
storage.setItem(KEY, "{broken");
assert.deepEqual(health.readBackupReminderState(), { lastBackupAt: null, dismissedAt: null }, "unreadable: as if never saved");
health.recordBackupSaved(NOW);
resetLocalAppData();
assert.equal(storage.getItem(KEY), null, "a reset forgets it");

console.log("Storage health verification passed.");
