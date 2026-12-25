import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { useViewMode } from "../components/simple/ViewModeContext.jsx";
import ExerciseInfoPanel, { AiTechniqueBadge } from "../components/workout/ExerciseInfoPanel.jsx";
import {
  getVisibleGoalTags,
  isAiTechniqueDraftEntry,
  markLibraryTechniqueReviewed,
  TECHNIQUE_REVIEW_HINT,
} from "../lib/libraryReview.js";
import { formatTechnicalValue } from "../lib/prescriptionView.js";
import { getStoredSetupCue } from "../lib/sessionNormalize.js";

export default function LibraryPage({ exercises, setupCues, onLibraryChange }) {
  const { isSimple } = useViewMode();
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState({
    category: "",
    muscle: "",
    equipment: "",
    difficulty: "",
    goalTag: "",
  });
  const [openExerciseId, setOpenExerciseId] = useState(null);
  const [reviewError, setReviewError] = useState(null);

  const filterOptions = useMemo(() => buildLibraryFilterOptions(exercises), [exercises]);
  const filteredExercises = useMemo(
    () => filterLibraryExercises(exercises, searchQuery, filters),
    [exercises, searchQuery, filters],
  );

  function updateFilter(filterId, value) {
    setFilters((currentFilters) => ({ ...currentFilters, [filterId]: value }));
  }

  // The owner's review of AI technique notes (H3-9). The badge goes only
  // after the write succeeded: it is read from the stored entry.
  function handleMarkReviewed(exerciseId) {
    const result = markLibraryTechniqueReviewed(exerciseId);

    if (!result.ok) {
      setReviewError({ exerciseId, message: result.error });
      return;
    }

    setReviewError(null);
    onLibraryChange?.();
  }

  function clearFilters() {
    setSearchQuery("");
    setFilters({
      category: "",
      muscle: "",
      equipment: "",
      difficulty: "",
      goalTag: "",
    });
  }

  return (
    <div className="space-y-4">
      <section className="card p-3 min-[430px]:p-4">
        {!isSimple && <p className="label-accent">
          Exercise Library
        </p>}
        <h2 className="mt-1 text-[22px] font-semibold text-text-1">{isSimple ? "Exercises" : "Library"}</h2>
        <p className="mt-2 text-sm font-semibold leading-6 text-text-2">
          {isSimple ? "Look up any exercise: how to do it, tips and a video." : <>
          Technique reference only. Program sets, reps, kg, RPE and rest stay in ProgramExercise records.
          </>}
        </p>

        <label className="mt-4 block">
          <span className="label mb-2">
            Search exercises
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="focus-ring min-h-12 field w-full"
            placeholder="Search by name, muscle, equipment, cue"
            {...(isSimple ? { placeholder: "Name or muscle" } : {})}
          />
        </label>

        {!isSimple && <div className="relative -mx-3 mt-3 overflow-x-auto px-3 pb-1 min-[430px]:-mx-4 min-[430px]:px-4">
          <div className="flex min-w-max gap-2">
            <LibraryFilterSelect
              label="Category"
              value={filters.category}
              options={filterOptions.categories}
              onChange={(value) => updateFilter("category", value)}
            />
            <LibraryFilterSelect
              label="Muscle"
              value={filters.muscle}
              options={filterOptions.muscles}
              onChange={(value) => updateFilter("muscle", value)}
            />
            <LibraryFilterSelect
              label="Equipment"
              value={filters.equipment}
              options={filterOptions.equipment}
              onChange={(value) => updateFilter("equipment", value)}
            />
            <LibraryFilterSelect
              label="Difficulty"
              value={filters.difficulty}
              options={filterOptions.difficulties}
              onChange={(value) => updateFilter("difficulty", value)}
            />
            <LibraryFilterSelect
              label="Goal"
              value={filters.goalTag}
              options={filterOptions.goalTags}
              onChange={(value) => updateFilter("goalTag", value)}
            />
            <button
              type="button"
              onClick={clearFilters}
              className="focus-ring min-h-11 btn btn-secondary px-3"
            >
              Clear
            </button>
          </div>
        </div>}
      </section>

      <div className="flex items-center justify-between gap-3">
        <p className="label-accent">
          {filteredExercises.length} exercises
        </p>
      </div>

      {filteredExercises.length ? (
        <section className="grid gap-3 md:grid-cols-2">
          {filteredExercises.map((exercise) => {
            const setupCue = getStoredSetupCue(setupCues, exercise);
            const isOpen = openExerciseId === exercise.id;

            return (
              <article
                key={exercise.id}
                className={`card p-3 min-[430px]:p-4 ${
                  isOpen ? "md:col-span-2" : ""
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-[17px] font-semibold text-text-1">{exercise.name}</h3>
                    {isAiTechniqueDraftEntry(exercise) && <AiTechniqueBadge className="mt-1" />}
                    <p className="mt-1 text-sm font-semibold text-text-2">
                      {formatLibraryList(exercise.mainMuscles, "No main muscle")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!isSimple && <span className="pill">
                      {exercise.category || "category"}
                    </span>}
                    <span className="pill">
                      {exercise.equipment || "equipment"}
                    </span>
                    <span className="pill">
                      {exercise.difficulty || "difficulty"}
                    </span>
                  </div>
                </div>

                {formatTechnicalValue(exercise.mainCue) && (
                  <p className="mt-3 rounded-block bg-accent-tint px-3 py-2 text-sm font-semibold text-accent-soft">
                    {!isSimple && <>Main cue: </>}{exercise.mainCue}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => setOpenExerciseId(isOpen ? null : exercise.id)}
                  className="focus-ring btn btn-ghost mt-3 flex min-h-11 w-full items-center justify-center gap-2 px-3"
                >
                  <Info aria-hidden="true" size={16} />
                  {isSimple ? (isOpen ? "Close" : "How to do it") : isOpen ? "Close Details" : "View Details"}
                </button>

                {isOpen && isAiTechniqueDraftEntry(exercise) && (
                  <div
                    data-testid="ai-technique-review"
                    className="mt-3 rounded-block bg-warn-tint px-3 py-2"
                  >
                    <p className="text-sm font-semibold leading-5 text-warn">{TECHNIQUE_REVIEW_HINT}</p>
                    <button
                      type="button"
                      onClick={() => handleMarkReviewed(exercise.id)}
                      className="focus-ring btn btn-secondary mt-2 min-h-11"
                    >
                      Mark notes as reviewed
                    </button>
                    {reviewError?.exerciseId === exercise.id && (
                      <p role="alert" className="mt-2 break-words text-sm font-medium text-bad">
                        {reviewError.message}
                      </p>
                    )}
                  </div>
                )}

                {isOpen && (
                  <ExerciseInfoPanel
                    exercise={exercise}
                    setupCue={setupCue}
                    isSimple={isSimple}
                    className="mt-3"
                    onClose={() => setOpenExerciseId(null)}
                  />
                )}
              </article>
            );
          })}
        </section>
      ) : (
        <section className="card">
          <p className="font-semibold text-text-1">{isSimple ? "Nothing found." : <>No exercises match those filters.</>}</p>
          <p className="mt-1 text-sm font-semibold text-text-2">
            {isSimple ? "Try a shorter word." : <>Clear filters or search a broader term.</>}
          </p>
        </section>
      )}
    </div>
  );
}

function LibraryFilterSelect({ label, value, options, onChange }) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="focus-ring min-h-11 field min-w-[150px]"
      >
        <option value="">{label}: All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function buildLibraryFilterOptions(exercises) {
  return {
    categories: uniqueSorted(exercises.map((exercise) => exercise.category)),
    muscles: uniqueSorted(
      exercises.flatMap((exercise) => [
        ...(exercise.mainMuscles ?? []),
        ...(exercise.secondaryMuscles ?? []),
      ]),
    ),
    equipment: uniqueSorted(exercises.map((exercise) => exercise.equipment)),
    difficulties: uniqueSorted(exercises.map((exercise) => exercise.difficulty)),
    goalTags: uniqueSorted(exercises.flatMap((exercise) => getVisibleGoalTags(exercise.goalTags))),
  };
}

function uniqueSorted(values) {
  return [...new Set(values.map((value) => formatTechnicalValue(value)).filter(Boolean))].sort(
    (left, right) => left.localeCompare(right),
  );
}

function formatLibraryList(value, fallback = "Not added yet.") {
  const text = formatTechnicalValue(value);
  return text || fallback;
}

function filterLibraryExercises(exercises, searchQuery, filters) {
  const cleanQuery = searchQuery.trim().toLowerCase();

  return exercises.filter((exercise) => {
    const searchableText = [
      exercise.name,
      exercise.category,
      exercise.equipment,
      exercise.difficulty,
      exercise.mainCue,
      exercise.setup,
      exercise.howToDoIt,
      exercise.whatYouShouldFeel,
      ...(exercise.mainMuscles ?? []),
      ...(exercise.secondaryMuscles ?? []),
      ...(exercise.goalTags ?? []),
    ]
      .map((value) => formatTechnicalValue(value).toLowerCase())
      .join(" ");

    if (cleanQuery && !searchableText.includes(cleanQuery)) {
      return false;
    }

    if (filters.category && exercise.category !== filters.category) {
      return false;
    }

    const muscles = [...(exercise.mainMuscles ?? []), ...(exercise.secondaryMuscles ?? [])];
    if (filters.muscle && !muscles.includes(filters.muscle)) {
      return false;
    }

    if (filters.equipment && exercise.equipment !== filters.equipment) {
      return false;
    }

    if (filters.difficulty && exercise.difficulty !== filters.difficulty) {
      return false;
    }

    if (filters.goalTag && !(exercise.goalTags ?? []).includes(filters.goalTag)) {
      return false;
    }

    return true;
  });
}
