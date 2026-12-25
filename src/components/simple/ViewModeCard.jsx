import { useViewMode } from "./ViewModeContext.jsx";
import { VIEW_MODES } from "../../lib/simpleMode.js";

const OPTIONS = [
  { mode: VIEW_MODES.simple, label: "Simple", detail: "Plain words, only what you need" },
  { mode: VIEW_MODES.detailed, label: "Detailed", detail: "RPE, volume and all coach settings" },
];

export default function ViewModeCard() {
  const { isSimple, setMode } = useViewMode();
  const current = isSimple ? VIEW_MODES.simple : VIEW_MODES.detailed;

  return (
    <section className="card p-3 min-[430px]:p-4">
      <p className="text-sm font-semibold text-text-1">View</p>
      <div role="group" aria-label="View" className="mt-3 grid grid-cols-2 gap-2">
        {OPTIONS.map((option) => (
          <button
            key={option.mode}
            type="button"
            aria-pressed={current === option.mode}
            onClick={() => setMode(option.mode)}
            className={`focus-ring p-3 text-left ${current === option.mode ? "card-active" : "card-inset border border-transparent"}`}
          >
            <span className="block text-sm font-semibold text-text-1">{option.label}</span>
            <span className="mt-1 block text-xs font-medium leading-5 text-text-2">{option.detail}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs font-medium text-text-2">Switching never changes your workouts or your plan.</p>
    </section>
  );
}
