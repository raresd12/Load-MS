import { useState } from "react";
import { formatDateKey } from "../../lib/date.js";

function formatSetCount(count) {
  return `${count} ${count === 1 ? "set" : "sets"} logged`;
}

function getRemovedLine(count) {
  return count === 1
    ? "One exercise is no longer in the program. It is saved with this workout."
    : `${count} exercises are no longer in the program. They are saved with this workout.`;
}

/**
 * Workouts with something logged that were never saved (finding #51,
 * listUnfinishedWorkouts). Open continues the workout; Discard asks first.
 */
export default function UnfinishedWorkoutsCard({ workouts, activeProgramId, onOpen, onDiscard }) {
  const [discardKey, setDiscardKey] = useState(null);
  const [error, setError] = useState("");

  if (!workouts.length) {
    return null;
  }

  return (
    <section className="card mb-5" data-testid="unfinished-workouts">
      <p className="text-[15px] font-semibold text-text-1">
        {workouts.length === 1 ? "You have an unfinished workout" : "You have unfinished workouts"}
      </p>
      <ul className="mt-2 divide-y divide-line">
        {workouts.map((workout) => {
          const isOtherProgram = workout.programId !== activeProgramId;

          return (
            <li key={workout.key} className="py-3 last:pb-0">
              <p className="break-words text-sm font-semibold text-text-1">
                {workout.dayName ?? "A day that is no longer in the program"}
              </p>
              <p className="mt-0.5 text-xs font-medium leading-5 text-text-2">
                {[
                  workout.dateKey ? formatDateKey(workout.dateKey) : null,
                  formatSetCount(workout.loggedSetCount),
                  isOtherProgram ? workout.programName : null,
                ]
                  .filter(Boolean)
                  .join(" | ")}
              </p>
              {workout.removedExerciseCount > 0 && (
                <p className="mt-1 text-xs font-medium leading-5 text-text-2">
                  {getRemovedLine(workout.removedExerciseCount)}
                </p>
              )}
              {discardKey === workout.key ? (
                <div className="mt-2 rounded-block bg-bad-tint p-3" role="alert">
                  <p className="text-sm font-medium text-bad">
                    Discard this workout? Its {formatSetCount(workout.loggedSetCount)} cannot be brought back.
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDiscardKey(null);
                        onDiscard(workout.key);
                      }}
                      className="focus-ring btn btn-danger min-h-11"
                    >
                      Discard it
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscardKey(null)}
                      className="focus-ring btn btn-secondary min-h-11"
                    >
                      Keep it
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {workout.canOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        const result = onOpen(workout);
                        setError(result?.ok === false ? result.error ?? "This workout could not be opened." : "");
                      }}
                      className="focus-ring btn btn-primary btn-sm min-h-11"
                    >
                      {isOtherProgram ? "Switch to this program and continue" : "Continue"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDiscardKey(workout.key)}
                    className="focus-ring btn btn-secondary btn-sm min-h-11"
                  >
                    Discard
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad">
          {error}
        </p>
      )}
    </section>
  );
}
