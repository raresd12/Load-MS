import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import Metric from "../ui/Metric.jsx";
import { buildProgressAnalytics, formatProgressDate, formatVolume } from "../../lib/sessionAnalytics.js";
import { buildWeightGains, countWorkoutsThisWeek, describeEffort, getWeeklyGoal, SESSION_EFFORTS } from "../../lib/simpleMode.js";
import { isBlank } from "../../lib/sessionNormalize.js";

export default function SimpleProgress({ sessions, readinessByDate, programs, activeProgram, activeProgramDays, exerciseLibrary, onGoToHistory, onStart }) {
  const analytics = useMemo(
    () => buildProgressAnalytics({ sessions, readinessByDate, programs, activeProgram, activeProgramDays, exerciseLibrary }),
    [sessions, readinessByDate, programs, activeProgram, activeProgramDays, exerciseLibrary],
  );
  const gains = useMemo(() => buildWeightGains(analytics.setRecords), [analytics]);

  if (!sessions.length) {
    return (
      <section className="card py-8 text-center">
        <h2 className="text-[22px] font-semibold text-text-1">Your progress starts here</h2>
        <p className="mx-auto mt-2 max-w-xs text-[15px] font-medium leading-6 text-text-2">
          Finish your first workout and you will see how your weights grow.
        </p>
        <button type="button" onClick={onStart} className="focus-ring btn btn-primary mt-5">
          Start a workout
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-[22px] font-semibold text-text-1">Your progress</h2>
      <div className="grid grid-cols-3 gap-2">
        <Metric label="Workouts" value={analytics.totalWorkouts} />
        <Metric label="This week" value={`${countWorkoutsThisWeek(sessions)} of ${getWeeklyGoal(activeProgram, activeProgramDays)}`} />
        <Metric label="Total lifted" value={formatVolume(analytics.totalVolume)} />
      </div>

      {gains.length > 0 && (
        <section className="card">
          <h3 className="text-[17px] font-semibold text-text-1">Your best weights</h3>
          <ul className="mt-2 divide-y divide-line">
            {gains.map((gain) => (
              <li key={gain.key} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0 text-[15px] font-medium text-text-1">{gain.name}</span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className="block text-[15px] font-semibold text-text-1">{gain.best} kg</span>
                  {gain.gain > 0 && <span className="block text-xs font-medium text-good">+{gain.gain} kg since you started</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h3 className="text-[17px] font-semibold text-text-1">Last workouts</h3>
        <ul className="mt-2 divide-y divide-line">
          {analytics.sortedSessions.slice(0, 5).map((session, index) => (
            <li key={session.id ?? index} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-medium text-text-1">{session.dayName ?? "Workout"}</span>
                <span className="block text-xs font-medium text-text-2">{formatProgressDate(session.date)}</span>
              </span>
              {!isBlank(session.sessionRpe) && <span className="pill shrink-0">{describeEffort(session.sessionRpe, SESSION_EFFORTS)}</span>}
            </li>
          ))}
        </ul>
        <button type="button" onClick={onGoToHistory} className="focus-ring btn btn-ghost -mb-2 w-full">
          See all workouts
          <ChevronRight aria-hidden="true" size={18} />
        </button>
      </section>
    </div>
  );
}
