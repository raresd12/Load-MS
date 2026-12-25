import { formatHistorySetCount } from "../../lib/coachControlsView.js";
import { formatHistoryWeight } from "../../lib/historyView.js";
import { describeEffort } from "../../lib/simpleMode.js";
import { useViewMode } from "../simple/ViewModeContext.jsx";

/**
 * Exercises that left the program after they were logged (finding #49): shown,
 * never editable, and never lost. `exercises` comes from
 * getRetainedSessionExercises / getRetainedDraftExercises.
 */
export default function RetainedExercises({ title, exercises }) {
  const { isSimple } = useViewMode();

  if (!exercises.length) {
    return null;
  }

  return (
    <section className="card-inset" data-testid="retained-exercises">
      <p className="label">{title}</p>
      <div className="mt-2 space-y-3">
        {exercises.map((exercise) => (
          <div key={exercise.key}>
            <p className="break-words text-sm font-semibold text-text-1">{exercise.name}</p>
            <ul className="mt-1 space-y-0.5 text-xs font-medium leading-5 tabular-nums text-text-2">
              {exercise.sets.map((set, index) => (
                <li key={`${set.setNumber ?? index}-${index}`}>
                  Set {set.setNumber ?? index + 1}: {formatHistorySetCount(set)}
                  {set.weight === null || set.weight === undefined ? "" : ` x ${formatHistoryWeight(set.weight)}`}
                  {Number.isFinite(set.rpe) ? ` | ${isSimple ? describeEffort(set.rpe) : `RPE ${set.rpe}`}` : ""}
                </li>
              ))}
            </ul>
            {exercise.notes && <p className="mt-1 text-xs font-medium leading-5 text-text-2">{exercise.notes}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
