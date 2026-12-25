import { useState } from "react";
import { Sparkles } from "lucide-react";
import { extractProgramEditWithAi, getGeminiApiKey } from "../../lib/aiProgram.js";
import { draftFromShare } from "../../lib/programDraft.js";
import { exportProgramShare } from "../../lib/programStorage.js";

/**
 * Phase H2 "Edit with AI": one instruction -> Track B's extractProgramEditWithAi
 * on the exported share -> draftFromShare (origin "ai-edit") -> Studio review.
 * Nothing is written until the user applies the reviewed draft.
 */
export default function ProgramAiEditForm({ program, onOpenStudio, onClose }) {
  const [instruction, setInstruction] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const hasKey = Boolean(getGeminiApiKey());

  async function askAi() {
    const cleanInstruction = instruction.trim();
    setError("");

    if (!hasKey) {
      setError("Save your Gemini API key first (AI Program Import Assistant section below).");
      return;
    }

    if (!cleanInstruction) {
      setError("Describe the change you want first.");
      return;
    }

    const share = exportProgramShare(program.id);

    if (!share) {
      setError("This program could not be exported for editing.");
      return;
    }

    setIsBusy(true);

    try {
      const result = await extractProgramEditWithAi({ share, instruction: cleanInstruction });

      if (!result.valid) {
        setError(result.error);
        return;
      }

      const converted = draftFromShare(result.share, {
        origin: "ai-edit",
        sourceProgramId: program.id,
        aiInstruction: cleanInstruction,
      });

      if (!converted.ok) {
        setError(converted.error ?? "The AI result could not be opened as a draft.");
        return;
      }

      onOpenStudio({
        draft: converted.draft,
        mode: "review",
        review: {
          title: `AI edit review (${result.model})`,
          instruction: cleanInstruction,
          origin: "ai-edit",
          changes: result.preview.changes ?? [],
          removed: result.preview.removed ?? [],
          uncertainty: result.preview.uncertainty ?? [],
        },
      });
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="card-inset mt-4">
      <p className="label-accent">Edit with AI</p>
      <p className="mt-1 text-sm leading-6 text-text-2">
        Describe one change (for example "swap the second day's rows for pull-ups" or "add face pulls
        at the end of Day 3"). The AI returns a revised draft you review in the Studio before anything is applied.
        Your targets and history stay as they are until you press Apply Changes. No weights are ever
        invented.
      </p>
      <label htmlFor={`ai-edit-${program.id}`} className="label mt-3">
        Instruction
      </label>
      <textarea
        id={`ai-edit-${program.id}`}
        value={instruction}
        onChange={(event) => setInstruction(event.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Replace barbell rows with dumbbell rows and add a finisher to Day 1"
        className="focus-ring field mt-1 min-h-20 w-full resize-y py-2"
      />
      {!hasKey && (
        <p className="mt-2 text-xs font-semibold text-warn">
          A saved Gemini API key is required (see the AI Program Import Assistant section).
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-2 rounded-block bg-bad-tint px-3 py-2 text-sm font-medium text-bad"
        >
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={askAi}
          disabled={isBusy}
          className="focus-ring btn btn-primary flex min-h-11 flex-1 items-center justify-center gap-2"
        >
          <Sparkles aria-hidden="true" size={16} />
          {isBusy ? "Asking AI..." : "Ask AI"}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={isBusy}
          className="focus-ring min-h-11 btn btn-secondary"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
