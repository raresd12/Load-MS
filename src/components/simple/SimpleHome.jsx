import { Check, ChevronRight, Smile } from "lucide-react";
import SimpleDeloadCard from "./SimpleDeloadCard.jsx";
import { getSimpleReadinessCopy } from "./simpleCopy.js";
import { formatDateKey, getLocalDateKey } from "../../lib/date.js";
import { getPlanForDay } from "../../lib/progression.js";
import { countWorkoutsThisWeek, estimateWorkoutMinutes, getWeeklyGoal } from "../../lib/simpleMode.js";

function WeekGoal({ done, goal }) {
  const message = done === 0 ? "Your first one is waiting." : done < goal ? "Nice, keep it going." : "Week complete. Great job!";

  return (
    <section className="card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[17px] font-semibold text-text-1">This week</h2>
        <p className="text-sm font-medium tabular-nums text-text-2">{done} of {goal} workouts</p>
      </div>
      <div aria-hidden="true" className="mt-3 flex gap-2">
        {Array.from({ length: goal }, (_, index) => (
          <span
            key={index}
            className={`flex h-10 flex-1 items-center justify-center rounded-control ${index < done ? "bg-accent text-accent-fg" : "bg-surface-2"}`}
          >
            {index < done && <Check size={20} />}
          </span>
        ))}
      </div>
      <p className="mt-3 text-sm font-medium text-text-2">{message}</p>
    </section>
  );
}

export default function SimpleHome({
  selectedDay,
  activeProgram,
  activeProgramDays,
  nextRecommendedDay,
  nextPlans,
  sessions,
  todayReadinessEntry,
  todayReadinessSummary,
  deloadModel,
  onApplyDeload,
  onDismissDeload,
  onEndDeload,
  onGoToReadiness,
  onStartWorkout,
  onGoToWorkoutLog,
}) {
  const day = nextRecommendedDay ?? selectedDay;
  const plan = day ? getPlanForDay(day, nextPlans[day.id]) : null;
  const minutes = estimateWorkoutMinutes(plan);
  const isRecovery = day?.type === "recovery";
  const readiness = todayReadinessEntry ? getSimpleReadinessCopy(todayReadinessSummary) : null;

  return (
    <div className="space-y-4">
      <p className="text-sm font-medium text-text-2">{formatDateKey(getLocalDateKey())}</p>

      {day && (
        <section className="card-active">
          <p className="label-accent">Next workout</p>
          <h2 className="text-[26px] font-semibold leading-tight text-text-1">{day.name}</h2>
          <p className="mt-1 text-[15px] font-medium text-text-2">
            {isRecovery ? "Move a little, rest, recover." : `${day.exercises.length} exercises, about ${minutes} min`}
          </p>
          {!isRecovery && (
            <p className="mt-3 text-sm font-medium leading-6 text-text-1">
              {day.exercises.slice(0, 3).map((exercise) => exercise.name).join(", ")}
              {day.exercises.length > 3 ? ` and ${day.exercises.length - 3} more` : ""}
            </p>
          )}
          <button type="button" onClick={() => onGoToWorkoutLog(day.id)} className="focus-ring btn btn-primary mt-4 min-h-14 w-full text-base">
            {isRecovery ? "Open rest day" : "Start workout"}
          </button>
          {!isRecovery && (
            <button type="button" onClick={() => onStartWorkout(day.id)} className="focus-ring btn btn-ghost mt-1 w-full">
              See the exercises first
            </button>
          )}
        </section>
      )}

      <WeekGoal done={countWorkoutsThisWeek(sessions)} goal={getWeeklyGoal(activeProgram, activeProgramDays)} />

      <SimpleDeloadCard model={deloadModel} onApply={onApplyDeload} onDismiss={onDismissDeload} onEnd={onEndDeload} />

      <button type="button" onClick={onGoToReadiness} className="focus-ring card flex w-full items-center gap-3 text-left transition hover:bg-surface-2">
        <Smile aria-hidden="true" size={24} className="shrink-0 text-accent-soft" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-text-1">{readiness ? readiness.title : "How do you feel today?"}</span>
          <span className="mt-0.5 block text-sm font-medium text-text-2">{readiness ? readiness.body : "A quick check-in, so your plan can adjust."}</span>
        </span>
        <ChevronRight aria-hidden="true" size={20} className="shrink-0 text-text-3" />
      </button>
    </div>
  );
}
