import { getLocalDateKey } from "./date.js";
import { createLocalBackup } from "./storage.js";
import { recordBackupSaved } from "./storageHealth.js";

/**
 * Hands a backup file to the browser and notes the time for the reminder.
 * Returns { ok: true, groupCount } or { ok: false, error }. One definition for
 * Settings, the account card and the backup reminder.
 */
export function downloadBackupFile(now = new Date()) {
  try {
    const backup = createLocalBackup();
    const url = window.URL.createObjectURL(
      new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");

    link.href = url;
    link.download = `load-ms-backup-${getLocalDateKey(now)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    recordBackupSaved(now);
    return { ok: true, groupCount: Object.keys(backup.data).length };
  } catch {
    return { ok: false, error: "Could not export local data. Try again after refreshing the app." };
  }
}
