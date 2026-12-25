import { useState } from "react";

/** The deload suggestion / active state in plain words; same model and actions as DeloadCard. */
export default function SimpleDeloadCard({ model, onApply, onDismiss, onEnd }) {
  const [error, setError] = useState("");

  if (model?.kind !== "suggest" && model?.kind !== "active") {
    return null;
  }

  function run(action) {
    const result = action();
    setError(result?.ok ? "" : result?.error ?? "The change could not be saved.");
  }

  const isActive = model.kind === "active";

  return (
    <section className={isActive ? "card-active" : "card"}>
      <h3 className="text-[17px] font-semibold text-text-1">
        {isActive ? "Easier workouts are on" : "Time for an easier week?"}
      </h3>
      <p className="mt-1 text-sm font-medium leading-6 text-text-2">
        {isActive
          ? "Your weights are lower for now. They go back up on their own."
          : "Your last workouts look tiring. We can make the next two lighter, then you continue where you left off."}
      </p>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-bad">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {isActive ? (
          <button type="button" onClick={() => run(onEnd)} className="focus-ring btn btn-secondary">
            Back to normal
          </button>
        ) : (
          <>
            <button type="button" onClick={() => run(() => onApply(model.sessionOptions[0]))} className="focus-ring btn btn-primary">
              Make it easier
            </button>
            <button type="button" onClick={() => run(onDismiss)} className="focus-ring btn btn-ghost">
              Not now
            </button>
          </>
        )}
      </div>
    </section>
  );
}
