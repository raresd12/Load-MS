import { useState } from "react";
import { getWeeklyGoal } from "../../lib/simpleMode.js";

/** The Program page of the simple view: the current plan, a change button and the person's other plans. */
export default function SimplePlans({ programs, activeProgram, activeProgramDays, onSetActiveProgram, onChangePlan, onUseDetailedView }) {
  const [error, setError] = useState("");
  const others = programs.filter((program) => !program.isArchived && !program.isDefault && program.id !== activeProgram?.id);

  function usePlan(programId) {
    const result = onSetActiveProgram(programId);
    setError(result?.ok ? "" : result?.error ?? "The plan could not be changed.");
  }

  return (
    <div className="space-y-4">
      <h2 className="text-[22px] font-semibold text-text-1">My plan</h2>
      <section className="card-active">
        <h3 className="text-[20px] font-semibold text-text-1">{activeProgram?.nickname || activeProgram?.name}</h3>
        <p className="mt-1 text-sm font-medium text-text-2">{getWeeklyGoal(activeProgram, activeProgramDays)} workouts a week</p>
        <button type="button" onClick={onChangePlan} className="focus-ring btn btn-primary mt-4 w-full">
          Find another plan
        </button>
        <p className="mt-3 text-sm font-medium leading-6 text-text-2">Your saved workouts stay when you change plans.</p>
      </section>

      {others.length > 0 && (
        <section className="card">
          <h3 className="text-[17px] font-semibold text-text-1">Your own plans</h3>
          <ul className="mt-2 divide-y divide-line">
            {others.map((program) => (
              <li key={program.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-words text-[15px] font-medium text-text-1">{program.nickname || program.name}</span>
                <button type="button" onClick={() => usePlan(program.id)} className="focus-ring btn btn-secondary btn-sm min-h-11 shrink-0">
                  Use
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert" className="rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad">{error}</p>}

      <section className="card">
        <h3 className="text-[17px] font-semibold text-text-1">Want to build your own?</h3>
        <p className="mt-1 text-sm font-medium leading-6 text-text-2">
          The detailed view lets you create, edit and import plans. You can switch back in Settings.
        </p>
        <button type="button" onClick={onUseDetailedView} className="focus-ring btn btn-secondary mt-3">
          Turn on detailed view
        </button>
      </section>
    </div>
  );
}
