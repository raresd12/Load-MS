import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Save } from "lucide-react";
import { getReadinessCopy } from "../components/readiness/readinessCopy.js";
import SimpleRecap from "../components/simple/SimpleRecap.jsx";
import SimpleWorkoutLog, { SimpleSessionFeedback } from "../components/simple/SimpleWorkoutLog.jsx";
import { useViewMode } from "../components/simple/ViewModeContext.jsx";
import Metric from "../components/ui/Metric.jsx";
import SectionShell from "../components/ui/SectionShell.jsx";
import CompletedWorkoutTable from "../components/workout/CompletedWorkoutTable.jsx";
import ExerciseOverrideControls from "../components/workout/ExerciseOverrideControls.jsx";
import PostWorkoutCoachRecap from "../components/workout/PostWorkoutCoachRecap.jsx";
import RetainedExercises from "../components/workout/RetainedExercises.jsx";
import TodayReadinessSummary from "../components/workout/TodayReadinessSummary.jsx";
import { workoutProgram } from "../config/workoutProgram.js";
import { numberValue } from "../lib/sessionNormalize.js";
import { toPlainProblems } from "../lib/simpleMode.js";

const SESSION_RPE_FIELD_ID = "session-rpe";

function WorkoutLogSummary({
  day,
  activeProgram,
  plan,
  savedReadinessEntry,
  readiness,
  onGoToReadiness,
}) {
  const readinessCopy = getReadinessCopy(readiness);
  const plannedSetCount = plan.exercises.reduce(
    (total, exercisePlan) => total + numberValue(exercisePlan.sets, 0),
    0,
  );

  return (
    <section className="card hidden sm:block">
      <p className="label-accent">
        Workout Log
      </p>
      <h2 className="mt-1 text-[22px] font-semibold text-text-1">{day.name}</h2>
      <p className="mt-2 text-sm font-semibold text-text-2">
        {activeProgram?.name ?? workoutProgram.name} | {day.focus}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        <Metric label="Exercises" value={day.exercises.length} />
        <Metric label="Planned sets" value={plannedSetCount} />
        <Metric label="Focus" value={day.focus} />
        <Metric
          label="Readiness"
          value={
            savedReadinessEntry
              ? `${readinessCopy.label} (${readiness.averageScore.toFixed(1)}/5)`
              : "Not saved"
          }
        />
      </div>
      {savedReadinessEntry && (
        <p className="mt-3 text-sm font-semibold text-text-2">
          {readinessCopy.summary}
        </p>
      )}
      <p className="mt-3 text-xs font-semibold text-text-2">
        Change the day from the Training day selector above. Log only what you actually completed.
      </p>
      {!savedReadinessEntry && (
        <button
          type="button"
          onClick={onGoToReadiness}
          className="focus-ring btn btn-secondary mt-3"
        >
          Go to Readiness
        </button>
      )}
    </section>
  );
}

export default function WorkoutLogPage({
  day,
  activeProgram,
  plan,
  draft,
  todayReadinessEntry,
  todayReadinessSummary,
  validationProblems,
  retainedExercises = [],
  lastWeights = {},
  saveError,
  scrollTarget,
  recap,
  recapPlan = null,
  onUpdateRecoveryActivity,
  onUpdateSessionField,
  onSaveSet,
  onClearSet,
  onTogglePainFlag,
  onSetOverride,
  onClearOverride,
  onGoToReadiness,
  onGoToWorkouts,
  onGoToHistory,
  onDismissRecap,
  onGoHome,
  onScrollTargetHandled,
  onSave,
}) {
  const { isSimple } = useViewMode();
  const exerciseRefs = useRef({});
  const [highlightedExerciseId, setHighlightedExerciseId] = useState(null);
  // Simple view: the exercise that another page or a problem line asks to open.
  const [openRequest, setOpenRequest] = useState(null);

  // A refused save names what is missing; tapping a line goes there.
  function showProblem(problem) {
    const exercise = day.exercises?.find((candidate) => candidate.id === problem.exerciseId);

    if (!exercise) {
      document.getElementById(SESSION_RPE_FIELD_ID)?.focus();
      return;
    }

    const programExerciseId = exercise.programExerciseId ?? exercise.id;

    if (isSimple) {
      setOpenRequest({ programExerciseId, setIndex: problem.setIndex });
      return;
    }

    exerciseRefs.current[programExerciseId]?.scrollIntoView({ behavior: "auto", block: "center" });
    setHighlightedExerciseId(programExerciseId);
  }

  useEffect(() => {
    const targetExerciseId = scrollTarget?.programExerciseId;

    if (!targetExerciseId || day.type === "recovery") {
      return undefined;
    }

    let timeoutId;
    const frameId = window.requestAnimationFrame(() => {
      const targetElement = exerciseRefs.current[targetExerciseId];

      if (!targetElement) {
        return;
      }

      targetElement.scrollIntoView({ behavior: "auto", block: "center" });
      setHighlightedExerciseId(targetExerciseId);
      timeoutId = window.setTimeout(() => {
        setHighlightedExerciseId((currentExerciseId) =>
          currentExerciseId === targetExerciseId ? null : currentExerciseId,
        );
        onScrollTargetHandled?.();
      }, 2600);
    });

    return () => {
      window.cancelAnimationFrame(frameId);
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [
    day.id,
    day.type,
    scrollTarget?.programExerciseId,
    scrollTarget?.requestedAt,
    onScrollTargetHandled,
  ]);

  const plainProblems = useMemo(() => toPlainProblems(validationProblems), [validationProblems]);

  if (isSimple && recap) {
    return (
      <SimpleRecap
        recap={recap}
        day={day}
        generatedPlan={recapPlan}
        onDismiss={() => {
          onDismissRecap();
          onGoHome();
        }}
        onGoToHistory={onGoToHistory}
      />
    );
  }

  if (isSimple) {
    return (
      <form onSubmit={(event) => event.preventDefault()} noValidate className="space-y-4">
        {day.type === "recovery" ? (
          <RecoveryDay
            day={day}
            draft={draft}
            onUpdateRecoveryActivity={onUpdateRecoveryActivity}
            onUpdateSessionField={onUpdateSessionField}
          />
        ) : (
          <SimpleWorkoutLog
            key={day.id}
            day={day}
            plan={plan}
            draft={draft}
            exerciseRefs={exerciseRefs}
            openRequest={openRequest ?? scrollTarget}
            lastWeights={lastWeights}
            onSaveSet={onSaveSet}
            onClearSet={onClearSet}
            onTogglePainFlag={onTogglePainFlag}
          />
        )}
        <RetainedExercises title="No longer in your plan, saved with this workout" exercises={retainedExercises} />
        <SimpleSessionFeedback id={SESSION_RPE_FIELD_ID} draft={draft} onUpdateSessionField={onUpdateSessionField} />
        <ValidationSummary problems={plainProblems} title="Almost there" onShowProblem={showProblem} />
        <WorkoutSaveErrorNotice saveError={saveError} />
        <button type="button" onClick={onSave} className="focus-ring btn btn-primary min-h-14 w-full text-base">
          Finish workout
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={(event) => event.preventDefault()} noValidate className="space-y-5">
      <WorkoutLogSummary
        day={day}
        activeProgram={activeProgram}
        plan={plan}
        savedReadinessEntry={todayReadinessEntry}
        readiness={todayReadinessSummary}
        onGoToReadiness={onGoToReadiness}
      />

      {!todayReadinessEntry && (
        <div className="hidden sm:block">
        <TodayReadinessSummary
          savedEntry={todayReadinessEntry}
          readiness={todayReadinessSummary}
          onGoToReadiness={onGoToReadiness}
        />
        </div>
      )}

      {day.type === "recovery" ? (
        <RecoveryDay
          day={day}
          draft={draft}
          onUpdateRecoveryActivity={onUpdateRecoveryActivity}
          onUpdateSessionField={onUpdateSessionField}
        />
      ) : (
        <>
          <CompletedWorkoutTable
            day={day}
            plan={plan}
            draft={draft}
            exerciseRefs={exerciseRefs}
            highlightedExerciseId={highlightedExerciseId}
            lastWeights={lastWeights}
            onSaveSet={onSaveSet}
            onTogglePainFlag={onTogglePainFlag}
            renderExerciseExtras={(exercise, planExercise) => (
              <ExerciseOverrideControls
                programId={activeProgram?.id ?? null}
                exercise={exercise}
                prescription={planExercise}
                onSetOverride={onSetOverride}
                onClearOverride={onClearOverride}
              />
            )}
          />
        </>
      )}

      <RetainedExercises
        title="No longer in your program - saved with this workout"
        exercises={retainedExercises}
      />

      <SessionFeedback draft={draft} onUpdateSessionField={onUpdateSessionField} />

      <PostWorkoutCoachRecap
        recap={recap}
        onDismiss={onDismissRecap}
        onGoToWorkouts={onGoToWorkouts}
        onGoToHistory={onGoToHistory}
      />

      <ValidationSummary problems={validationProblems} onShowProblem={showProblem} />

      <WorkoutSaveErrorNotice saveError={saveError} />

      <button
        type="button"
        onClick={onSave}
        className="focus-ring btn btn-primary min-h-14 w-full px-5 text-base"
      >
        <Save aria-hidden="true" size={20} />
        Save workout / Generate next recommendation
      </button>
    </form>
  );
}

/**
 * Inline failure notice next to Save Workout (review finding F2): shown only
 * when the batch write failed. The draft is kept, no recap is shown.
 */
function WorkoutSaveErrorNotice({ saveError }) {
  if (!saveError) {
    return null;
  }

  return (
    <section
      role="alert"
      className="card border border-bad/40"
    >
      <p className="font-semibold text-bad">{saveError.title}</p>
      <p className="mt-1 text-sm font-medium leading-6 text-text-1">{saveError.message}</p>
      {saveError.detail && saveError.code === "quota" && (
        <p className="mt-1 break-words text-xs font-medium text-text-2">{saveError.detail}</p>
      )}
    </section>
  );
}

/**
 * Why the workout was not saved, right above the button that was tapped
 * (finding #0). It takes the focus, so a screen reader reads it and the fixed
 * bars never hide it.
 */
function ValidationSummary({ problems, title = "Not saved yet. Finish this first:", onShowProblem }) {
  const summaryRef = useRef(null);
  // Coming back to the page with an old refusal must not move it.
  const handledProblemsRef = useRef(problems);

  useEffect(() => {
    if (handledProblemsRef.current === problems) {
      return;
    }

    handledProblemsRef.current = problems;

    if (problems.length) {
      summaryRef.current?.scrollIntoView({ behavior: "auto", block: "center" });
      summaryRef.current?.focus({ preventScroll: true });
    }
  }, [problems]);

  if (!problems.length) {
    return null;
  }

  return (
    <section ref={summaryRef} tabIndex={-1} role="alert" className="card border border-bad/40 outline-none">
      <p className="font-semibold text-bad">{title}</p>
      <ul className="mt-2 divide-y divide-line">
        {problems.slice(0, 6).map((problem) => (
          <li key={problem.message}>
            <button
              type="button"
              onClick={() => onShowProblem(problem)}
              className="focus-ring flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm font-medium text-text-1"
            >
              {problem.message}
              <span className="shrink-0 text-xs font-semibold text-accent-soft">Show</span>
            </button>
          </li>
        ))}
      </ul>
      {problems.length > 6 && (
        <p className="mt-2 text-sm font-semibold text-bad">
          {problems.length - 6} more {problems.length === 7 ? "field needs" : "fields need"} attention.
        </p>
      )}
    </section>
  );
}

function RecoveryDay({ day, draft, onUpdateRecoveryActivity, onUpdateSessionField }) {
  return (
    <SectionShell title={day.name}>
      <div className="grid gap-2 sm:grid-cols-2">
        {day.activities.map((activity) => (
          <label
            key={activity}
            className="card-inset flex min-h-12 items-center gap-3 px-3"
          >
            <input
              type="checkbox"
              checked={Boolean(draft.recoveryActivities[activity])}
              onChange={(event) => onUpdateRecoveryActivity(activity, event.target.checked)}
              className="h-5 w-5 accent-accent"
            />
            <span className="font-medium text-text-1">{activity}</span>
          </label>
        ))}
      </div>
      <label className="mt-4 block">
        <span className="label mb-2">
          Recovery notes
        </span>
          <textarea
            value={draft.recoveryNotes}
            onChange={(event) => onUpdateSessionField("recoveryNotes", event.target.value)}
            rows={3}
            className="field min-h-16 w-full resize-y sm:min-h-24"
            placeholder="Light hoops, mobility quality, aches, what helped"
          />
      </label>
    </SectionShell>
  );
}

function SessionFeedback({ draft, onUpdateSessionField }) {
  return (
    <SectionShell title="Session RPE">
      <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
        <label className="card-inset">
          <span className="label mb-2 flex items-center gap-2">
            <Activity aria-hidden="true" size={15} />
            1-10 score
          </span>
          <input
            id={SESSION_RPE_FIELD_ID}
            required
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            value={draft.sessionRpe}
            onChange={(event) => onUpdateSessionField("sessionRpe", event.target.value)}
            className="field field-lg w-full"
          />
        </label>
        <label className="card-inset">
          <span className="label mb-2">
            Optional session notes
          </span>
          <textarea
            value={draft.sessionNotes}
            onChange={(event) => onUpdateSessionField("sessionNotes", event.target.value)}
            rows={3}
            className="field min-h-16 w-full resize-y sm:min-h-24"
            placeholder="Anything that affected the session"
          />
        </label>
      </div>
    </SectionShell>
  );
}
