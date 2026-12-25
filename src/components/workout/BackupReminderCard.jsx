import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { downloadBackupFile } from "../../lib/backupFile.js";
import { readSecret, SECRET_STORAGE_KEYS } from "../../lib/storage.js";
import { dismissBackupReminder, getBackupReminder, readBackupReminderState } from "../../lib/storageHealth.js";

/**
 * "Save a copy" for someone without an account (decision V1-S1): their
 * workouts live only in this browser. The rules and the text come from
 * getBackupReminder; a device that syncs never sees this.
 */
export default function BackupReminderCard({ sessions }) {
  const [reminderState, setReminderState] = useState(readBackupReminderState);
  const [error, setError] = useState("");
  const [isSaved, setIsSaved] = useState(false);
  const reminder = useMemo(
    () =>
      getBackupReminder({
        sessions,
        ...reminderState,
        isSynced: Boolean(readSecret(SECRET_STORAGE_KEYS.syncToken)),
      }),
    [sessions, reminderState],
  );

  if (isSaved) {
    return (
      <p role="status" className="mb-5 rounded-block bg-accent-tint px-3 py-2 text-sm font-semibold text-accent-soft">
        Copy saved. Keep the file somewhere safe, for example in your email or cloud drive.
      </p>
    );
  }

  if (!reminder.due) {
    return null;
  }

  return (
    <section className="card mb-5" data-testid="backup-reminder">
      <p className="text-[15px] font-semibold text-text-1">Keep your workouts safe</p>
      <p className="mt-1 text-sm font-medium leading-6 text-text-2">{reminder.message}</p>
      {error && (
        <p role="alert" className="mt-2 rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad">
          {error}
        </p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            const result = downloadBackupFile();
            setError(result.ok ? "" : result.error);
            setIsSaved(result.ok);
          }}
          className="focus-ring btn btn-primary min-h-11"
        >
          <Download aria-hidden="true" size={16} />
          Save a copy
        </button>
        <button
          type="button"
          onClick={() => {
            dismissBackupReminder();
            setReminderState(readBackupReminderState());
          }}
          className="focus-ring btn btn-secondary min-h-11"
        >
          Not now
        </button>
      </div>
    </section>
  );
}
