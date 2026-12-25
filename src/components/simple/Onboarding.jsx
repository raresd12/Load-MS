import { useState } from "react";
import { ArrowLeft, Check, Dumbbell } from "lucide-react";
import { getStarterProgram } from "../../config/starterPrograms.js";
import { workoutProgram } from "../../config/workoutProgram.js";
import { EXPERIENCE_LEVELS, pickPlan } from "../../lib/simpleMode.js";

function Choice({ title, detail, onClick }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring card w-full border border-line text-left transition hover:bg-surface-2 active:scale-[0.99]">
      <span className="block text-[17px] font-semibold text-text-1">{title}</span>
      {detail && <span className="mt-1 block text-sm font-medium text-text-2">{detail}</span>}
    </button>
  );
}

function describeDays(daysPerWeek) {
  return { 2: "Light and easy to keep up", 3: "The sweet spot for most people", 4: "Shorter, more focused workouts", 5: "The full program" }[daysPerWeek];
}

/**
 * Decision LS-3: two questions, then the plan. `onFinish(choice)` installs and
 * activates the plan through App's checked writer and answers { ok, error? };
 * the screen only moves on when it reported ok. `onCancel` is there when the
 * questions were reopened to change the plan.
 */
export default function Onboarding({ onFinish, onSkip, onCancel = null }) {
  const [level, setLevel] = useState(null);
  const [daysPerWeek, setDaysPerWeek] = useState(null);
  const [error, setError] = useState("");
  const choice = level && daysPerWeek ? pickPlan(level.id, daysPerWeek) : null;
  const starter = choice ? getStarterProgram(choice.programId) : null;
  const plan = starter ?? workoutProgram;
  const step = choice ? 3 : level ? 2 : 1;

  function goBack() {
    setError("");
    if (daysPerWeek) {
      setDaysPerWeek(null);
    } else if (level) {
      setLevel(null);
    } else {
      onCancel?.();
    }
  }

  function finish() {
    const result = onFinish({ ...choice, level: level.id, daysPerWeek });
    setError(result?.ok ? "" : result?.error ?? "Your plan could not be saved. Please try again.");
  }

  return (
    <main className="safe-top safe-bottom mx-auto flex min-h-screen w-full max-w-md flex-col px-4 [--safe-bottom-pad:1.5rem] [--safe-top-pad:1.25rem]">
      <div className="flex min-h-11 items-center gap-3">
        {(level || onCancel) && (
          <button type="button" onClick={goBack} aria-label="Back" className="focus-ring btn btn-ghost -ml-3 px-3">
            <ArrowLeft aria-hidden="true" size={20} />
          </button>
        )}
        <span className="flex items-center gap-2 text-[17px] font-semibold text-text-1">
          <Dumbbell aria-hidden="true" size={20} className="text-accent-soft" />
          Load MS
        </span>
        <span className="ml-auto text-sm font-medium text-text-2">{step} of 3</span>
      </div>
      <div className="bar mt-3">
        <div className="bar-fill" style={{ width: `${(step / 3) * 100}%` }} />
      </div>

      <div key={step} className="page-enter flex flex-1 flex-col pt-8">
        {step === 1 && (
          <>
            <h1 className="text-[28px] font-semibold leading-tight text-text-1">
              {onCancel ? "Let's find your new plan" : "Get stronger, one simple workout at a time"}
            </h1>
            <p className="mt-2 text-base font-medium text-text-2">Two quick questions and your plan is ready.</p>
            <h2 className="mt-8 text-[17px] font-semibold text-text-1">Where are you now?</h2>
            <div className="mt-3 space-y-3">
              {EXPERIENCE_LEVELS.map((option) => (
                <Choice key={option.id} title={option.label} detail={option.detail} onClick={() => setLevel(option)} />
              ))}
            </div>
            {onSkip && (
              <button type="button" onClick={onSkip} className="focus-ring btn btn-ghost mt-auto w-full pt-2">
                I already have an account or a backup
              </button>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="text-[28px] font-semibold leading-tight text-text-1">How many days a week can you train?</h1>
            <p className="mt-2 text-base font-medium text-text-2">Pick what fits a normal week. You can change it later.</p>
            <div className="mt-6 space-y-3">
              {level.days.map((days) => (
                <Choice key={days} title={`${days} days`} detail={describeDays(days)} onClick={() => setDaysPerWeek(days)} />
              ))}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h1 className="text-[28px] font-semibold leading-tight text-text-1">Your plan is ready</h1>
            <section className="card-active mt-5">
              <h2 className="text-[20px] font-semibold text-text-1">{plan.name}</h2>
              {starter && <p className="mt-1 text-sm font-medium leading-6 text-text-2">{starter.description}</p>}
              <ul className="mt-4 divide-y divide-line border-t border-line">
                {plan.days.map((day) => (
                  <li key={day.id} className="flex items-baseline justify-between gap-3 py-3">
                    <span className="text-[15px] font-semibold text-text-1">{day.name}</span>
                    <span className="shrink-0 text-sm font-medium text-text-2">
                      {day.exercises?.length ? `${day.exercises.length} exercises` : "Rest day"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <ul className="mt-5 space-y-3 text-[15px] font-medium leading-6 text-text-1">
              {[
                "Every exercise comes with a video",
                "After each set, tap how hard it was",
                "The app tells you when to add weight",
              ].map((line) => (
                <li key={line} className="flex items-start gap-3">
                  <Check aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-good" />
                  {line}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-8">
              <p className="mb-3 text-xs font-medium leading-5 text-text-2">
                These plans use gym equipment. If you have an injury or a health condition, talk to a doctor first.
              </p>
              {error && <p role="alert" className="mb-3 rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad">{error}</p>}
              <button type="button" onClick={finish} className="focus-ring btn btn-primary min-h-14 w-full text-base">
                {onCancel ? "Use this plan" : "Let's go"}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
