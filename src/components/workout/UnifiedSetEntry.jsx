import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import StepperInput from "./StepperInput.jsx";
import { getActionScrollDelta } from "../../lib/scrollClearance.js";
import { adjustInputValue, getWeightJumpNotice } from "../../lib/sessionNormalize.js";
import {
  getNextSetIndex,
  getSetEntryLabels,
  getSetEntryProfile,
  getSetSlotDefaults,
  hasSetEntryValue,
  readSetEntryValues,
  toDraftSetPatch,
  validateSetEntryValues,
} from "../../lib/setEntryView.js";

// Saving moves on to the next set, so a double tap must not save that one too.
const DOUBLE_TAP_MS = 400;

/**
 * Scrolls the page so `actionBottom` ends above the fixed bottom bars (bottom
 * nav, rest timer) and the keyboard, without pushing the anchor element
 * (`fieldTop` / `fieldBottom`) out of view (decisions H4-10, HV-12).
 */
function scrollIntoClearBand({ fieldTop, fieldBottom, actionBottom }) {
  if (typeof window.scrollBy !== "function") {
    return;
  }

  const viewport = window.visualViewport;
  const delta = getActionScrollDelta({
    viewportTop: viewport?.offsetTop ?? 0,
    viewportHeight: viewport?.height ?? window.innerHeight,
    obstructionTops: [...document.querySelectorAll("[data-fixed-bottom-bar]")]
      .map((bar) => bar.getBoundingClientRect())
      .filter((rect) => rect.height > 0)
      .map((rect) => rect.top),
    fieldTop,
    fieldBottom,
    actionBottom,
  });

  if (delta !== 0) {
    window.scrollBy({ top: delta, left: 0 });
  }
}

/** A question about a probable typing slip. It never blocks saving (V1-A15). */
export function WeightJumpNotice({ weight, lastWeight }) {
  const notice = getWeightJumpNotice({ weight, lastWeight });

  return notice ? (
    <p role="status" className="mt-3 rounded-block bg-warn-tint px-3 py-2 text-sm font-medium text-warn">
      {notice}
    </p>
  ) : null;
}

// Decision H5-13: the Save Set form edits ONE count in the exercise's
// measurement (reps / seconds / meters) plus kg and RPE; the helpers in
// src/lib/setEntryView.js decide labels, steps and the draft patch.
export default function UnifiedSetEntry({
  exercise,
  planExercise,
  sets,
  lastWeight = null,
  onSave,
}) {
  const profile = getSetEntryProfile(exercise);
  const labels = getSetEntryLabels(profile);
  // null follows the workout: the next set to log. Choosing a set in the list
  // goes back to it until it is saved.
  const [chosenSetIndex, setChosenSetIndex] = useState(null);
  const selectedSetIndex = chosenSetIndex ?? getNextSetIndex(sets);
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  // What was typed for the selected set and not saved yet.
  const [typedValues, setTypedValues] = useState(null);
  const values =
    typedValues ??
    readSetEntryValues(
      sets[selectedSetIndex],
      getSetSlotDefaults({ exercise, planExercise, sets, index: selectedSetIndex, profile }),
      profile,
    );
  const [errors, setErrors] = useState([]);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveCount, setSaveCount] = useState(0);
  const [isSettling, setIsSettling] = useState(false);
  const justSavedRef = useRef(false);
  const saveButtonRef = useRef(null);
  const saveMessageRef = useRef(null);

  function showSet(setIndex, message = "") {
    setChosenSetIndex(setIndex);
    setTypedValues(null);
    setErrors([]);
    setSaveMessage(message);
  }

  // Other sets than the ones just saved here: another day, or the workout was
  // saved. The form starts over.
  useEffect(() => {
    if (justSavedRef.current) {
      justSavedRef.current = false;
    } else {
      showSet(null);
    }
  }, [sets]);

  function updateValue(field, value) {
    setTypedValues({ ...values, [field]: value });
    setErrors([]);
    setSaveMessage("");
  }

  useEffect(() => {
    if (!isSettling) {
      return undefined;
    }

    const timer = window.setTimeout(() => setIsSettling(false), DOUBLE_TAP_MS);
    return () => window.clearTimeout(timer);
  }, [isSettling]);

  function saveSelectedSet() {
    if (isSettling) {
      return;
    }

    const nextErrors = validateSetEntryValues(values, exercise, profile);

    if (nextErrors.length) {
      setErrors(nextErrors);
      setSaveMessage("");
      return;
    }

    const patch = toDraftSetPatch(values, profile);
    const nextSets = sets.map((set, index) => (index === selectedSetIndex ? patch : set));
    const nextIndex = getNextSetIndex(nextSets);

    justSavedRef.current = true;
    onSave(selectedSetIndex, patch);
    showSet(
      null,
      `Set ${selectedSetIndex + 1} saved. ${hasSetEntryValue(nextSets[nextIndex]) ? "All sets are done." : `Next: set ${nextIndex + 1}.`}`,
    );
    setIsSettling(true);
    setSaveCount((count) => count + 1);
  }

  // Decision HV-12: the "Set N saved." line sits below Save Set (HV-11), and
  // the save itself mounts the rest timer bar, so after a save the page
  // scrolls just enough for the confirmation to end above the fixed bars
  // (same geometry as H4-10). Save Set is the anchor that must stay in view.
  useEffect(() => {
    if (!saveCount) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      const message = saveMessageRef.current;
      const action = saveButtonRef.current;

      if (!message?.isConnected || !action?.isConnected) {
        return;
      }

      const anchorRect = action.getBoundingClientRect();
      scrollIntoClearBand({
        fieldTop: anchorRect.top,
        fieldBottom: anchorRect.bottom,
        actionBottom: message.getBoundingClientRect().bottom,
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [saveCount]);

  function handleInputKeyDown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      saveSelectedSet();
    }
  }

  // Decisions H4-7 / H4-10: when the phone keyboard opens on a field, the
  // page scrolls so Save Set ends above the fixed bottom bars (bottom nav,
  // rest timer) and the keyboard, while the focused field stays visible.
  function handleInputFocus(event) {
    const field = event?.target;

    window.setTimeout(() => {
      const action = saveButtonRef.current;

      if (!action || !field?.isConnected || typeof window.scrollBy !== "function") {
        return;
      }

      const fieldRect = field.getBoundingClientRect();
      scrollIntoClearBand({
        fieldTop: fieldRect.top,
        fieldBottom: fieldRect.bottom,
        actionBottom: action.getBoundingClientRect().bottom,
      });
    }, 300);
  }

  const valueLabel = labels.valueHint ? `${labels.valueLabel} (${labels.valueHint})` : labels.valueLabel;
  const weightLabel = labels.weightHint ? `${labels.weightLabel} (${labels.weightHint})` : labels.weightLabel;

  return (
    <div className="max-w-[420px] rounded-block bg-surface-1 p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="label mb-0">
          Set Entry
        </span>
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsSelectorOpen((current) => !current)}
            aria-expanded={isSelectorOpen}
            aria-label={`Selected Set: Set ${selectedSetIndex + 1}`}
            className="focus-ring btn btn-secondary btn-sm min-h-11 sm:min-h-9"
          >
            <span className="hidden text-text-2 sm:inline">Selected Set:</span>
            <span>Set {selectedSetIndex + 1}</span>
            <ChevronDown
              aria-hidden="true"
              size={14}
              className={`transition ${isSelectorOpen ? "rotate-180" : ""}`}
            />
          </button>
          {isSelectorOpen && (
            <div className="card-inset absolute right-0 z-20 mt-2 w-40 overflow-hidden border border-line bg-surface-3 p-1">
              {sets.map((set, index) => {
                const isSelected = selectedSetIndex === index;
                const hasValue = hasSetEntryValue(set);

                return (
                  <button
                    key={index}
                    type="button"
                    onClick={() => {
                      showSet(index);
                      setIsSelectorOpen(false);
                    }}
                    className={`focus-ring flex min-h-11 w-full items-center justify-between rounded-control px-3 text-left text-sm font-medium ${
                      isSelected
                        ? "bg-accent text-accent-fg"
                        : hasValue
                          ? "text-accent-soft hover:bg-accent-tint"
                          : "text-text-2 hover:bg-surface-3"
                    }`}
                  >
                    Set {index + 1}
                    {hasValue && !isSelected && (
                      <span className="text-[11px] font-medium">saved</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {/* Decision HV-11: notes sit above the values and the saved line below
          Save Set, so nothing but the values separates the focused field from
          Save Set (H4-10); on a short viewport (short:) the values, gaps and
          button tighten so Save Set clears the rest timer at 375 x 420. */}
      {labels.notes.length > 0 && (
        <p className="mb-3 text-xs font-medium leading-4 text-text-2">
          {labels.notes.join(" ")}
        </p>
      )}
      <div className="grid gap-3 short:gap-2">
        <StepperInput
          label={valueLabel}
          value={values.value}
          onChange={(value) => updateValue("value", value)}
          onKeyDown={handleInputKeyDown}
          onFocus={handleInputFocus}
          enterKeyHint="done"
          onStep={(delta) => updateValue("value", adjustInputValue(values.value, delta, { min: 0 }))}
          stepAmount={labels.valueStep}
          type="number"
          inputMode="numeric"
          placeholder={labels.valuePlaceholder}
        />
        {labels.showWeightInput ? (
          <StepperInput
            label={weightLabel}
            value={values.weight}
            onChange={(value) => updateValue("weight", value)}
            onKeyDown={handleInputKeyDown}
            onFocus={handleInputFocus}
            enterKeyHint="done"
            onStep={(delta) =>
              updateValue("weight", adjustInputValue(values.weight, delta, { min: 0 }))
            }
            stepAmount={1}
            type={labels.weightInputType}
            inputMode={labels.weightInputMode}
            placeholder={labels.weightPlaceholder}
          />
        ) : (
          <p className="card-inset flex min-h-14 items-center text-[15px] font-semibold text-text-1 short:min-h-11">
            Load: BW
          </p>
        )}
        <StepperInput
          label="RPE"
          value={values.rpe}
          onChange={(value) => updateValue("rpe", value)}
          onKeyDown={handleInputKeyDown}
          onFocus={handleInputFocus}
          enterKeyHint="done"
          onStep={(delta) => updateValue("rpe", adjustInputValue(values.rpe, delta, { min: 1, max: 10 }))}
          stepAmount={0.5}
          type="text"
          inputMode="decimal"
          placeholder="8"
        />
      </div>
      <WeightJumpNotice weight={values.weight} lastWeight={lastWeight} />
      {errors.length > 0 && (
        <div className="mt-3 rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      <button
        ref={saveButtonRef}
        type="button"
        onClick={saveSelectedSet}
        aria-disabled={isSettling}
        className="focus-ring btn btn-primary mt-3 min-h-[52px] w-full text-base short:mt-2 short:min-h-11"
      >
        Save Set
      </button>
      {saveMessage && (
        <p ref={saveMessageRef} className="set-saved mt-3 rounded-block bg-surface-2 px-3 py-2 text-sm font-medium text-accent-soft">
          {saveMessage}
        </p>
      )}
    </div>
  );
}
