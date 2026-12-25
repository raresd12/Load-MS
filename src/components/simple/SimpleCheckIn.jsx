import { CHECK_IN_QUESTIONS, getSimpleReadinessCopy } from "./simpleCopy.js";
import { readinessSaveMessageClass, wellnessIcons } from "../readiness/readinessCopy.js";
import { READINESS_SAVED_MESSAGE } from "../../lib/readinessSave.js";
import { numberValue } from "../../lib/sessionNormalize.js";

export default function SimpleCheckIn({ savedEntry, wellness, readiness, saveMessage, onSave, onUpdateWellness, onDone }) {
  const copy = getSimpleReadinessCopy(readiness);
  const isSaved = saveMessage === READINESS_SAVED_MESSAGE;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[22px] font-semibold text-text-1">How do you feel today?</h2>
        <p className="mt-1 text-sm font-medium text-text-2">Tap a number on each line.</p>
      </div>
      <section className="card space-y-5">
        {CHECK_IN_QUESTIONS.map((question) => {
          const Icon = wellnessIcons[question.id];
          const value = numberValue(wellness[question.id], 3);

          return (
            <div key={question.id} role="group" aria-label={question.label}>
              <p className="flex items-center gap-2 text-[15px] font-semibold text-text-1">
                <Icon aria-hidden="true" size={18} className="text-accent-soft" />
                {question.label}
              </p>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((score) => (
                  <button
                    key={score}
                    type="button"
                    onClick={() => onUpdateWellness(question.id, score)}
                    aria-pressed={score === value}
                    aria-label={`${question.label} ${score} of 5`}
                    className={`focus-ring min-h-11 rounded-control border text-sm font-semibold transition active:scale-95 ${
                      score === value ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface-2 text-text-2"
                    }`}
                  >
                    {score}
                  </button>
                ))}
              </div>
              <p className="mt-1 flex justify-between text-xs font-medium text-text-2">
                <span>{question.low}</span>
                <span>{question.high}</span>
              </p>
            </div>
          );
        })}
      </section>

      {saveMessage && (
        <section role="status" className="card">
          <p className={`text-[15px] font-semibold ${readinessSaveMessageClass(saveMessage)}`}>{isSaved ? copy.title : saveMessage}</p>
          {isSaved && <p className="mt-1 text-sm font-medium text-text-2">{copy.body}</p>}
        </section>
      )}

      <button type="button" onClick={isSaved ? onDone : onSave} className="focus-ring btn btn-primary min-h-14 w-full text-base">
        {isSaved ? "Done" : savedEntry ? "Update check-in" : "Save check-in"}
      </button>
    </div>
  );
}
