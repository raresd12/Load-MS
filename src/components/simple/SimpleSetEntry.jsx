import { useState } from "react";
import EffortPicker from "./EffortPicker.jsx";
import StepperInput from "../workout/StepperInput.jsx";
import { WeightJumpNotice } from "../workout/UnifiedSetEntry.jsx";
import { adjustInputValue, isBlank } from "../../lib/sessionNormalize.js";
import {
  getSetEntryLabels,
  getSetSlotDefaults,
  hasSetEntryValue,
  readSetEntryValues,
  toDraftSetPatch,
  validateSetEntryValues,
} from "../../lib/setEntryView.js";
import { toPlainError } from "../../lib/simpleMode.js";

const COUNT_LABELS = { reps: "Reps", time: "Seconds", distance: "Meters" };

/**
 * Decision LS-2: reps, weight, then one tap on how hard it was saves the set.
 * Mounted again (key) for every set, so its fields always belong to that set.
 */
export default function SimpleSetEntry({ exercise, planExercise, profile, sets, setIndex, lastWeight, onSave, onClear }) {
  const labels = getSetEntryLabels(profile);
  const isLogged = hasSetEntryValue(sets[setIndex]);
  const [values, setValues] = useState(() =>
    readSetEntryValues(
      sets[setIndex],
      getSetSlotDefaults({ exercise, planExercise, sets, index: setIndex, profile }),
      profile,
    ),
  );
  const [error, setError] = useState("");
  const isAddedLoad = profile.loadType === "optionalExternal" || profile.weightMode === "additional load";
  const weightLabel = isAddedLoad ? "Added kg (0 if none)" : profile.weightMode === "per dumbbell" ? "Kg, one dumbbell" : "Kg";

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    setError("");
  }

  function save(rpe) {
    const next = { ...values, rpe: String(rpe) };
    const [problem] = isBlank(next.value)
      ? [`Enter the ${labels.valueNoun} you did.`]
      : validateSetEntryValues(next, exercise, profile);

    if (problem) {
      setError(toPlainError(problem));
      return;
    }

    onSave(toDraftSetPatch(next, profile));
  }

  return (
    <div className="mt-4">
      <div className="grid gap-3 sm:max-w-sm sm:grid-cols-2">
        <StepperInput
          label={`${COUNT_LABELS[profile.measurement] ?? "Reps"}${profile.perSide ? ", each side" : ""}`}
          value={values.value}
          onChange={(value) => update("value", value)}
          onStep={(delta) => update("value", adjustInputValue(values.value, delta, { min: 0 }))}
          stepAmount={labels.valueStep}
          type="number"
          inputMode="numeric"
          enterKeyHint="done"
          placeholder="0"
        />
        {labels.showWeightInput && (
          <StepperInput
            label={weightLabel}
            value={values.weight}
            onChange={(value) => update("weight", value)}
            onStep={(delta) => update("weight", adjustInputValue(values.weight, delta, { min: 0 }))}
            stepAmount={1}
            type={labels.weightInputType}
            inputMode={labels.weightInputMode}
            enterKeyHint="done"
            placeholder="0"
          />
        )}
      </div>
      <WeightJumpNotice weight={values.weight} lastWeight={lastWeight} />
      {error && <p role="alert" className="mt-3 rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad">{error}</p>}
      <p className="mb-2 mt-4 text-[15px] font-semibold text-text-1">
        How hard was it? <span className="font-medium text-text-2">{isLogged ? "Tap to update." : "Tap to save the set."}</span>
      </p>
      <EffortPicker
        label={`How hard was set ${setIndex + 1}?`}
        value={isLogged ? values.rpe : ""}
        onPick={save}
        showRepsLeft={profile.measurement === "reps"}
      />
      {profile.measurement === "reps" && (
        <p className="mt-2 text-xs font-medium leading-5 text-text-2">&ldquo;2 left&rdquo; means you could have done 2 more reps.</p>
      )}
      {isLogged && (
        <button type="button" onClick={onClear} className="focus-ring btn btn-ghost btn-sm mt-1 min-h-11 px-0">
          Clear this set
        </button>
      )}
    </div>
  );
}
