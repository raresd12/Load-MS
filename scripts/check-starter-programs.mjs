// Checks a folder of starter program JSON files (docs/starter-programs) the
// same way the app will: format, wording, time, technique for every exercise,
// then the app's own strict program share validator.
//   node scripts/check-starter-programs.mjs <folder>
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { buildDefaultSeedCollections, validateProgramShareStrict } from "../src/lib/programStorage.js";
import {
  collectStarterExerciseErrors,
  collectStarterProgramErrors,
  estimateDayMinutes,
  STARTER_EXERCISES_FORMAT,
  starterProgramToShare,
} from "../src/lib/starterPrograms.js";

const folder = process.argv[2];

if (!folder) {
  console.error("Usage: node scripts/check-starter-programs.mjs <folder>");
  process.exit(1);
}

const builtInIds = buildDefaultSeedCollections().exerciseLibrary.map((exercise) => exercise.id);
const programs = [];
const exercisesById = new Map();
let problems = 0;

function report(name, errors) {
  problems += errors.length;
  console.log(`${errors.length ? "PROBLEMS" : "ok      "} ${name}`);
  errors.forEach((error) => console.log(`         - ${error}`));
}

for (const name of readdirSync(folder).filter((file) => file.endsWith(".json")).sort()) {
  let content;

  try {
    content = JSON.parse(readFileSync(path.join(folder, name), "utf8"));
  } catch (error) {
    report(name, [`Not valid JSON: ${error.message}`]);
    continue;
  }

  if (content?.format === STARTER_EXERCISES_FORMAT) {
    const errors = collectStarterExerciseErrors(content);

    for (const exercise of content.exercises ?? []) {
      if (builtInIds.includes(exercise?.id)) {
        errors.push(`${exercise.id} already exists in the app.`);
      }

      if (exercisesById.has(exercise?.id)) {
        errors.push(`${exercise.id} is described twice.`);
      }

      exercisesById.set(exercise?.id, exercise);
    }

    report(name, errors);
  } else {
    programs.push([name, content]);
  }
}

const exerciseIds = new Set([...builtInIds, ...exercisesById.keys()]);

for (const [name, program] of programs) {
  const errors = collectStarterProgramErrors(program, { exerciseIds });

  if (!errors.length) {
    const checked = validateProgramShareStrict(starterProgramToShare(program, { exercisesById }));
    errors.push(...(checked.valid ? [] : checked.errors));
  }

  report(name, errors);

  if (Array.isArray(program?.days)) {
    console.log(
      `         ${program.days.length} days, ${program.days.map((day) => `${(day?.exercises ?? []).length} exercises / ${estimateDayMinutes(day)} min`).join(", ")} (limit ${program.minutesPerWorkout})`,
    );
  }
}

console.log(`\n${programs.length} programs, ${exercisesById.size} new exercises, ${problems} problems`);
process.exit(problems ? 1 : 0);
