// How full the browser storage is, whether the browser may clear it, and when
// to remind someone without an account to save a copy of their data. The
// getters never throw; the reminder is pure and takes `now`.
import {
  DEVICE_STORAGE_KEYS,
  measureStorageCharacters,
  readDeviceValue,
  writeDeviceValue,
} from "./storage.js";

// Browsers give one web address 5,242,880 characters (measured in Chromium,
// Firefox and WebKit). Safari halves that for a text with characters outside
// Latin-1; storage.js avoids such texts and counts the ones that are left
// double. The round number leaves a small margin.
export const STORAGE_LIMIT_CHARACTERS = 5_000_000;

// A stored workout is about 9,000 characters. At 80 % about 1,000,000
// are left, more than 100 workouts: months of training, so there is time to
// save a copy calmly. At 90 % about 55 are left: enough for the next weeks,
// but one unreadable-data copy or a big import could already fail.
export const STORAGE_HIGH_SHARE = 0.8;
export const STORAGE_CRITICAL_SHARE = 0.9;

/**
 * { available, characters, totalCharacters, limit, share, level }.
 * `characters` is what the app uses; `share` (0-1) counts everything stored
 * under the same address, because that shares the limit. level: "ok" |
 * "high" | "critical". Without readable storage: available false, level "ok".
 * Data the app would store shorter before space runs out counts at that
 * shorter size, so nobody is warned about room that is still there. That can
 * take a moment with a long history: call it once per visit, not per render.
 */
export function getStorageUsage() {
  const getShare = (measured) => Math.min(1, (measured?.total ?? 0) / STORAGE_LIMIT_CHARACTERS);
  let measured = measureStorageCharacters();

  if (getShare(measured) >= STORAGE_HIGH_SHARE) {
    measured = measureStorageCharacters({ shortest: true });
  }

  const totalCharacters = measured?.total ?? 0;
  const share = getShare(measured);

  return {
    available: measured !== null,
    characters: measured?.app ?? 0,
    totalCharacters,
    limit: STORAGE_LIMIT_CHARACTERS,
    share,
    level: share >= STORAGE_CRITICAL_SHARE ? "critical" : share >= STORAGE_HIGH_SHARE ? "high" : "ok",
  };
}

export const PERSISTENCE_STATES = Object.freeze({
  // The browser keeps the data until the user removes it.
  persisted: "persisted",
  // The browser may clear it when the device runs out of space.
  notPersisted: "not-persisted",
  // The browser does not say.
  unsupported: "unsupported",
});

function getStorageManager() {
  try {
    return globalThis.navigator?.storage ?? null;
  } catch {
    return null;
  }
}

async function askStorageManager(method) {
  try {
    const manager = getStorageManager();

    if (typeof manager?.[method] !== "function") {
      return PERSISTENCE_STATES.unsupported;
    }

    return (await manager[method]()) ? PERSISTENCE_STATES.persisted : PERSISTENCE_STATES.notPersisted;
  } catch {
    return PERSISTENCE_STATES.unsupported;
  }
}

/** Resolves to one of PERSISTENCE_STATES; asks nothing, never rejects. */
export function getPersistenceState() {
  return askStorageManager("persisted");
}

/**
 * Asks the browser to keep the data and resolves to the PERSISTENCE_STATES
 * value afterwards; never rejects. Some browsers show a question, so call it
 * from something the user did (a saved workout), not at start.
 */
export async function requestPersistentStorage() {
  const current = await getPersistenceState();

  return current === PERSISTENCE_STATES.persisted ? current : askStorageManager("persist");
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const FIRST_BACKUP_AFTER_WORKOUTS = 3;
export const BACKUP_REMINDER_DAYS = 30;
export const BACKUP_DISMISS_DAYS = 14;

function toTime(value) {
  const time = value === null || value === undefined || value === "" ? NaN : new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

const NO_REMINDER = Object.freeze({ due: false, reason: null, workoutsSinceBackup: 0, message: "" });

/**
 * getBackupReminder({ sessions, lastBackupAt, dismissedAt, isSynced, now })
 * -> { due, reason: "first" | "monthly" | null, workoutsSinceBackup, message }.
 *
 * "first": 3 saved workouts and no copy yet. "monthly": 30 days since the
 * last copy and at least one workout after it. Quiet for 14 days after a
 * dismissal and always on a synced device. A time in the future (the device
 * clock was changed) counts as unknown, so it can never silence the reminder
 * for good.
 */
export function getBackupReminder({
  sessions = [],
  lastBackupAt = null,
  dismissedAt = null,
  isSynced = false,
  now = new Date(),
} = {}) {
  const reference = toTime(now);
  const list = (Array.isArray(sessions) ? sessions : []).filter((session) => session && typeof session === "object");

  if (isSynced || reference === null) {
    return NO_REMINDER;
  }

  const pastTime = (value) => {
    const time = toTime(value);
    return time !== null && time <= reference ? time : null;
  };
  const backupTime = pastTime(lastBackupAt);
  const dismissedTime = pastTime(dismissedAt);
  // A workout edited after the copy is not in the copy as it is now.
  const workoutsSinceBackup =
    backupTime === null
      ? list.length
      : list.filter((session) => Math.max(toTime(session.date) ?? 0, toTime(session.updatedAt) ?? 0) > backupTime).length;
  const isDue =
    backupTime === null
      ? list.length >= FIRST_BACKUP_AFTER_WORKOUTS
      : workoutsSinceBackup > 0 && reference - backupTime >= BACKUP_REMINDER_DAYS * DAY_MS;
  const isQuiet = dismissedTime !== null && reference - dismissedTime < BACKUP_DISMISS_DAYS * DAY_MS;

  if (!isDue || isQuiet) {
    return { ...NO_REMINDER, workoutsSinceBackup };
  }

  const workouts = `${workoutsSinceBackup} ${workoutsSinceBackup === 1 ? "workout" : "workouts"}`;

  return {
    due: true,
    reason: backupTime === null ? "first" : "monthly",
    workoutsSinceBackup,
    message:
      backupTime === null
        ? `Your ${workouts} are saved only on this device. Save a copy so you do not lose them.`
        : `You have ${workouts} since your last saved copy. Save a new one so you do not lose ${workoutsSinceBackup === 1 ? "it" : "them"}.`,
  };
}

/** { lastBackupAt, dismissedAt } of this device (ISO text or null). */
export function readBackupReminderState() {
  const stored = readDeviceValue(DEVICE_STORAGE_KEYS.backupReminder, null);
  const text = (value) => (typeof value === "string" && value ? value : null);

  return { lastBackupAt: text(stored?.lastBackupAt), dismissedAt: text(stored?.dismissedAt) };
}

function writeBackupReminderState(patch) {
  return writeDeviceValue(DEVICE_STORAGE_KEYS.backupReminder, { ...readBackupReminderState(), ...patch });
}

/** Call after a copy was saved (or restored). Returns writeDeviceValue's result. */
export function recordBackupSaved(now = new Date()) {
  return writeBackupReminderState({ lastBackupAt: new Date(now).toISOString(), dismissedAt: null });
}

/** Call when the reminder is closed. Returns writeDeviceValue's result. */
export function dismissBackupReminder(now = new Date()) {
  return writeBackupReminderState({ dismissedAt: new Date(now).toISOString() });
}
