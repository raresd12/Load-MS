import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import EffortPicker from "./EffortPicker.jsx";
import SimpleSetEntry from "./SimpleSetEntry.jsx";
import { SimpleWarmup, WatchVideoLink } from "./SimpleWorkouts.jsx";
import { getPlanExercise } from "../../lib/sessionNormalize.js";
import { DOUBLE_TAP_MS, formatSetValueText, getSetEntryProfile, hasSetEntryValue } from "../../lib/setEntryView.js";
import { describeRecommendation, formatSimplePlan, formatSimpleWeight, SESSION_EFFORTS } from "../../lib/simpleMode.js";

const EMPTY_SET = Object.freeze({ reps: "", seconds: "", meters: "", weight: "", rpe: "" });

function firstEmptySet(sets) {
  return sets.findIndex((set) => !hasSetEntryValue(set));
}

/** Decision LS-5: one exercise open at a time; the rest are single rows. */
export default function SimpleWorkoutLog({ day, plan, draft, exerciseRefs, openRequest, lastWeights, onSaveSet, onClearSet, onTogglePainFlag }) {
  const getSets = (exerciseId) => draft.exercises[exerciseId]?.sets ?? [];
  const findNext = (exceptId = null) =>
    day.exercises.find((exercise) => exercise.id !== exceptId && firstEmptySet(getSets(exercise.id)) >= 0)?.id ?? null;
  const findRequested = () =>
    openRequest ? day.exercises.find((exercise) => (exercise.programExerciseId ?? exercise.id) === openRequest.programExerciseId)?.id ?? null : null;
  const [openId, setOpenId] = useState(() => findRequested() ?? findNext());
  const [editedSet, setEditedSet] = useState(null);
  const scrollToRef = useRef(null);
  const lastSaveRef = useRef(-DOUBLE_TAP_MS);
  const loggedSets = day.exercises.reduce((total, exercise) => total + getSets(exercise.id).filter(hasSetEntryValue).length, 0);
  const totalSets = day.exercises.reduce((total, exercise) => total + getSets(exercise.id).length, 0);

  // Another page, or a line of what is still missing, asks for an exercise.
  useEffect(() => {
    const requestedId = findRequested();

    if (requestedId) {
      scrollToRef.current = requestedId;
      setOpenId(requestedId);
      setEditedSet(openRequest.setIndex ?? null);
    }
  }, [openRequest]);

  // After each set the open exercise moves to the top, clear of the rest timer.
  useEffect(() => {
    if (scrollToRef.current) {
      const target = day.exercises.find((exercise) => exercise.id === scrollToRef.current);
      exerciseRefs.current[target?.programExerciseId ?? scrollToRef.current]?.scrollIntoView({ block: "start", behavior: "smooth" });
      scrollToRef.current = null;
    }
  }, [openId, loggedSets, openRequest, day, exerciseRefs]);

  function saveSet(exercise, setIndex, patch) {
    if (performance.now() - lastSaveRef.current < DOUBLE_TAP_MS) {
      return;
    }

    lastSaveRef.current = performance.now();
    const sets = getSets(exercise.id);
    const isLastOpenSet = sets.every((set, index) => index === setIndex || hasSetEntryValue(set));
    const wasLogged = hasSetEntryValue(sets[setIndex]);
    onSaveSet(exercise.id, setIndex, patch);
    setEditedSet(null);

    if (!wasLogged) {
      const nextId = isLastOpenSet ? findNext(exercise.id) : exercise.id;
      scrollToRef.current = nextId;
      setOpenId(nextId);
    }
  }

  return (
    <div className="space-y-3">
      <section className="card">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="min-w-0 text-[22px] font-semibold leading-tight text-text-1">{day.name}</h2>
          <p className="shrink-0 text-sm font-medium tabular-nums text-text-2">{loggedSets} of {totalSets} sets</p>
        </div>
        <div className="bar mt-3">
          <div className="bar-fill" style={{ width: `${totalSets ? (loggedSets / totalSets) * 100 : 0}%` }} />
        </div>
      </section>

      {loggedSets === 0 && <SimpleWarmup day={day} />}

      {day.exercises.map((exercise) => {
        const planExercise = getPlanExercise(plan, exercise.id);
        const profile = getSetEntryProfile(exercise);
        const sets = getSets(exercise.id);
        const doneCount = sets.filter(hasSetEntryValue).length;
        const isDone = doneCount === sets.length;
        const isOpen = openId === exercise.id;
        const emptyIndex = firstEmptySet(sets);
        const setIndex = editedSet ?? (emptyIndex >= 0 ? emptyIndex : null);
        const weight = formatSimpleWeight(planExercise.recommendedWeight, exercise);
        const note = describeRecommendation(planExercise, exercise);
        const painFlag = Boolean(draft.exercises[exercise.id]?.painFlag);

        return (
          <article
            key={exercise.id}
            ref={(node) => {
              if (node) {
                exerciseRefs.current[exercise.programExerciseId ?? exercise.id] = node;
              } else {
                delete exerciseRefs.current[exercise.programExerciseId ?? exercise.id];
              }
            }}
            className={`scroll-mt-4 ${isOpen ? "card-active" : "card py-2"}`}
          >
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpenId(isOpen ? null : exercise.id);
                  setEditedSet(null);
                }}
                className="focus-ring flex min-h-12 w-full items-center gap-3 rounded-control text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[17px] font-semibold leading-snug text-text-1">{exercise.name}</span>
                  <span className="mt-0.5 block text-sm font-medium tabular-nums text-text-2">
                    {formatSimplePlan(planExercise, exercise)}
                    {weight ? `, ${weight}` : ""}
                  </span>
                </span>
                {isDone ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-good-tint text-good">
                    <Check aria-hidden="true" size={18} />
                    <span className="sr-only">Done</span>
                  </span>
                ) : doneCount > 0 ? (
                  <span className="pill pill-accent shrink-0 tabular-nums">{doneCount} of {sets.length}</span>
                ) : (
                  <ChevronDown aria-hidden="true" size={18} className={`shrink-0 text-text-2 transition ${isOpen ? "rotate-180" : ""}`} />
                )}
              </button>
            </h3>

            {isOpen && (
              <div className="mt-2">
                {note && <p className="text-sm font-medium leading-6 text-text-1">{note}</p>}
                <div className="mt-3 flex gap-2">
                  {sets.map((set, index) => {
                    const isLogged = hasSetEntryValue(set);
                    const isCurrent = index === setIndex;
                    return (
                      <button
                        key={index}
                        type="button"
                        aria-pressed={isCurrent}
                        aria-label={`Set ${index + 1}${isLogged ? ", saved" : ""}`}
                        onClick={() => setEditedSet(index)}
                        className={`focus-ring min-h-12 min-w-0 flex-1 rounded-control border px-1 text-center ${
                          isCurrent ? "border-accent bg-accent-tint-strong" : isLogged ? "border-transparent bg-good-tint" : "border-line bg-surface-2"
                        }`}
                      >
                        <span className="block text-xs font-semibold text-text-1">Set {index + 1}</span>
                        <span className={`block truncate text-xs font-medium tabular-nums ${isLogged ? "text-good" : "text-text-2"}`}>
                          {isLogged ? `${profile.loadType === "bodyweight" ? "" : `${set.weight === "BW" ? "BW" : `${set.weight} kg`} x `}${formatSetValueText(set, profile).replace("/side", "")}` : "To do"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {setIndex !== null && (
                  <SimpleSetEntry
                    key={`${setIndex}-${hasSetEntryValue(sets[setIndex])}`}
                    exercise={exercise}
                    planExercise={planExercise}
                    profile={profile}
                    sets={sets}
                    setIndex={setIndex}
                    lastWeight={lastWeights[exercise.id] ?? null}
                    onSave={(patch) => saveSet(exercise, setIndex, patch)}
                    onClear={() => {
                      onClearSet(exercise.id, setIndex, EMPTY_SET);
                      setEditedSet(null);
                    }}
                  />
                )}

                <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                  <WatchVideoLink exercise={exercise} />
                  <button
                    type="button"
                    onClick={() => onTogglePainFlag(exercise.id, !painFlag)}
                    aria-pressed={painFlag}
                    className={`focus-ring btn btn-sm ml-auto min-h-11 px-3 ${painFlag ? "btn-danger" : "btn-ghost"}`}
                  >
                    {painFlag ? "Pain noted" : "It hurts"}
                  </button>
                </div>
                {painFlag && (
                  <p className="mt-1 text-sm font-medium leading-6 text-bad">
                    Stop this exercise if it still hurts. We will not add weight here next time.
                  </p>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

export function SimpleSessionFeedback({ id, draft, onUpdateSessionField }) {
  return (
    <section id={id} tabIndex={-1} aria-labelledby={`${id}-title`} className="card scroll-mt-4 outline-none">
      <h2 id={`${id}-title`} className="text-[17px] font-semibold text-text-1">How did the whole workout feel?</h2>
      <div className="mt-3">
        <EffortPicker
          label="How did the whole workout feel?"
          value={draft.sessionRpe}
          efforts={SESSION_EFFORTS}
          onPick={(rpe) => onUpdateSessionField("sessionRpe", String(rpe))}
        />
      </div>
      <label className="mt-4 block">
        <span className="label">Notes (optional)</span>
        <textarea
          value={draft.sessionNotes}
          onChange={(event) => onUpdateSessionField("sessionNotes", event.target.value)}
          rows={2}
          className="field w-full resize-y"
          placeholder="Anything you want to remember"
        />
      </label>
    </section>
  );
}
