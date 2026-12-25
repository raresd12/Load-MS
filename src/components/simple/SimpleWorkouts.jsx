import { useMemo, useState } from "react";
import { ChevronDown, Play } from "lucide-react";
import SimpleDeloadCard from "./SimpleDeloadCard.jsx";
import ExerciseInfoPanel from "../workout/ExerciseInfoPanel.jsx";
import {
  getExerciseVideoUrl,
  getWarmupItems,
  getWorkoutExerciseRecommendation,
} from "../../lib/prescriptionView.js";
import { getPlanExercise, getStoredSetupCue } from "../../lib/sessionNormalize.js";
import { getSafeWebUrl } from "../../lib/safeUrl.js";
import { describeRecommendation, formatSimplePlan, formatSimpleWeight } from "../../lib/simpleMode.js";

export function WatchVideoLink({ exercise }) {
  const url = getExerciseVideoUrl(exercise);

  return url ? (
    <a href={getSafeWebUrl(url)} target="_blank" rel="noreferrer" className="focus-ring btn btn-ghost btn-sm min-h-11 px-3">
      <Play aria-hidden="true" size={16} />
      Watch how
    </a>
  ) : null;
}

export function SimpleWarmup({ day }) {
  const items = getWarmupItems(day);

  return items.length ? (
    <details className="card py-2">
      <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-text-1">
        Warm up first
        <ChevronDown aria-hidden="true" size={18} className="disclosure-chevron text-text-2" />
      </summary>
      <ul className="space-y-3 pb-2 pt-1">
        {items.map((item) => (
          <li key={item.id}>
            <p className="text-sm font-semibold text-text-1">
              {item.name}
              {item.prescription && <span className="text-text-2">, {item.prescription}</span>}
            </p>
            {item.notes && <p className="text-sm font-medium leading-6 text-text-2">{item.notes}</p>}
          </li>
        ))}
      </ul>
    </details>
  ) : null;
}

function SimpleExerciseCard({ programId, exercise, plan, todayDateKey, setupCues }) {
  const [isOpen, setIsOpen] = useState(false);
  const planExercise = getPlanExercise(plan, exercise.id);
  const prescription = useMemo(
    () => getWorkoutExerciseRecommendation(programId, exercise, planExercise, plan.status),
    [programId, exercise, planExercise, plan.status, todayDateKey],
  );
  const weight = formatSimpleWeight(prescription.recommendedWeight, exercise);
  const note = describeRecommendation(prescription, exercise);

  return (
    <article className="card">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words text-[17px] font-semibold leading-snug text-text-1">{exercise.name}</h3>
        {weight && <span className="shrink-0 text-[15px] font-semibold tabular-nums text-accent-soft">{weight}</span>}
      </div>
      <p className="mt-1 text-sm font-medium tabular-nums text-text-2">{formatSimplePlan(prescription, exercise)}</p>
      {note && <p className="mt-2 text-sm font-medium leading-6 text-text-1">{note}</p>}
      <div className="-mb-2 -ml-3 mt-1 flex flex-wrap">
        <WatchVideoLink exercise={exercise} />
        <button type="button" onClick={() => setIsOpen((current) => !current)} aria-expanded={isOpen} className="focus-ring btn btn-ghost btn-sm min-h-11 px-3">
          {isOpen ? "Hide tips" : "Tips"}
        </button>
      </div>
      {isOpen && (
        <ExerciseInfoPanel
          isSimple
          exercise={exercise}
          setupCue={getStoredSetupCue(setupCues, exercise)}
          className="mt-3"
          onClose={() => setIsOpen(false)}
        />
      )}
    </article>
  );
}

export default function SimpleWorkouts({
  day,
  days,
  selectedDayId,
  activeProgram,
  nextRecommendedDay,
  plan,
  todayDateKey,
  setupCues,
  deloadModel,
  onApplyDeload,
  onDismissDeload,
  onEndDeload,
  onSelectDay,
  onOpenWorkoutLog,
  onChangePlan,
}) {
  const isRecovery = day.type === "recovery";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 text-[22px] font-semibold leading-tight text-text-1">{activeProgram?.nickname || activeProgram?.name || "My plan"}</h2>
        <button type="button" onClick={onChangePlan} className="focus-ring btn btn-ghost btn-sm min-h-11 shrink-0 px-3">
          Change
        </button>
      </div>

      <div role="group" aria-label="Choose a workout" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {days.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onSelectDay(option.id)}
            aria-pressed={option.id === selectedDayId}
            className={`focus-ring p-3 text-left ${option.id === selectedDayId ? "card-active" : "card border border-transparent"}`}
          >
            <span className="block text-sm font-semibold text-text-1">{option.name}</span>
            <span className={`mt-0.5 block text-xs font-medium ${option.id === nextRecommendedDay?.id ? "text-accent-soft" : "text-text-2"}`}>
              {option.id === nextRecommendedDay?.id ? "Up next" : option.isOptional ? "Optional" : option.type === "recovery" ? "Rest day" : `${option.exercises.length} exercises`}
            </span>
          </button>
        ))}
      </div>

      <SimpleDeloadCard model={deloadModel} onApply={onApplyDeload} onDismiss={onDismissDeload} onEnd={onEndDeload} />

      <button type="button" onClick={() => onOpenWorkoutLog(day.id)} className="focus-ring btn btn-primary min-h-14 w-full text-base">
        {isRecovery ? "Open rest day" : "Start this workout"}
      </button>

      {isRecovery ? (
        <section className="card">
          <h3 className="text-[17px] font-semibold text-text-1">Ideas for today</h3>
          <ul className="mt-2 space-y-2 text-sm font-medium text-text-2">
            {(day.activities ?? []).map((activity) => (
              <li key={activity}>{activity}</li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <SimpleWarmup day={day} />
          {day.exercises.map((exercise) => (
            <SimpleExerciseCard key={exercise.id} programId={activeProgram?.id} exercise={exercise} plan={plan} todayDateKey={todayDateKey} setupCues={setupCues} />
          ))}
        </>
      )}
    </div>
  );
}
