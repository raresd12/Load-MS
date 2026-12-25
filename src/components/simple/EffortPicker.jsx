import { findEffort, SET_EFFORTS } from "../../lib/simpleMode.js";

/** Decision LS-2: effort as five words. `onPick(rpe)` gets the value to store. */
export default function EffortPicker({ label, value = "", onPick, efforts = SET_EFFORTS, showRepsLeft = false }) {
  const selected = findEffort(value, efforts);

  return (
    <div role="group" aria-label={label} className="grid grid-cols-5 gap-1.5">
      {efforts.map((effort) => {
        const isSelected = selected === effort;

        return (
          <button
            key={effort.rpe}
            type="button"
            onClick={() => onPick(effort.rpe)}
            aria-pressed={isSelected}
            className={`focus-ring flex min-h-14 min-w-0 flex-col items-center justify-center rounded-control border px-0.5 py-1.5 text-center text-xs font-semibold leading-4 transition active:scale-95 ${
              isSelected ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface-2 text-text-1 hover:bg-surface-3"
            }`}
          >
            <span>{effort.label}</span>
            {showRepsLeft && effort.left && (
              <span className={`text-[11px] font-medium ${isSelected ? "" : "text-text-2"}`}>{effort.left}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
