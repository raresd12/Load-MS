import { Trophy } from "lucide-react";
import Metric from "../ui/Metric.jsx";
import { formatVolume } from "../../lib/sessionAnalytics.js";
import { buildNextTimeLines } from "../../lib/simpleMode.js";

export default function SimpleRecap({ recap, day, generatedPlan, onDismiss, onGoToHistory }) {
  const bestNames = [...new Set((recap.records ?? []).filter((record) => record.status === "new").map((record) => record.exerciseName))];
  const nextLines = buildNextTimeLines(generatedPlan, day);

  return (
    <div className="space-y-4">
      <section className="card-active text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-fg">
          <Trophy aria-hidden="true" size={28} />
        </span>
        <h2 className="mt-3 text-[26px] font-semibold text-text-1">Nice work!</h2>
        <p className="mt-1 text-[15px] font-medium text-text-2">{recap.dayName} is saved.</p>
        {recap.setCount > 0 && (
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Metric label="Exercises" value={recap.exerciseCount} />
            <Metric label="Sets" value={recap.setCount} />
            <Metric label="Total lifted" value={formatVolume(recap.totalVolume)} />
          </div>
        )}
      </section>

      {bestNames.length > 0 && (
        <section className="card">
          <h3 className="text-[17px] font-semibold text-text-1">New personal best</h3>
          <p className="mt-1 text-sm font-medium leading-6 text-good">{bestNames.join(", ")}</p>
        </section>
      )}

      {nextLines.length > 0 && (
        <section className="card">
          <h3 className="text-[17px] font-semibold text-text-1">Next time</h3>
          <ul className="mt-2 space-y-3">
            {nextLines.map((line) => (
              <li key={line.key}>
                <p className="flex justify-between gap-3 text-[15px] font-semibold text-text-1">
                  <span>{line.name}</span>
                  {line.weight && <span className="shrink-0 tabular-nums text-accent-soft">{line.weight}</span>}
                </p>
                <p className="text-sm font-medium text-text-2">{line.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button type="button" onClick={onDismiss} className="focus-ring btn btn-primary min-h-14 w-full text-base">
        Done
      </button>
      <button type="button" onClick={onGoToHistory} className="focus-ring btn btn-ghost w-full">
        See all workouts
      </button>
    </div>
  );
}
