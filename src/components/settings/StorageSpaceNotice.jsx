import { useState } from "react";
import { getStorageUsage } from "../../lib/storageHealth.js";

/** Shown only when this browser is running out of room for the app's data (finding #10). */
export default function StorageSpaceNotice({ onExportData }) {
  const [usage] = useState(getStorageUsage);

  if (usage.level === "ok") {
    return null;
  }

  const isCritical = usage.level === "critical";

  return (
    <section role="alert" className={`card border ${isCritical ? "border-bad/40" : "border-warn/40"}`}>
      <p className={`text-[15px] font-semibold ${isCritical ? "text-bad" : "text-warn"}`}>
        {isCritical ? "Almost no room left for new workouts" : "Room for new workouts is getting low"}
      </p>
      <p className="mt-1 text-sm font-medium leading-6 text-text-2">
        This browser lets the app keep a limited amount of data, and {Math.round(usage.share * 100)}% of it is used.
        Save a copy now, then delete old workouts you no longer need in History.
      </p>
      <button type="button" onClick={onExportData} className="focus-ring btn btn-primary mt-3 min-h-11">
        Save a copy
      </button>
    </section>
  );
}
