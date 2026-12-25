// The built-in technique notes: plain English for people who never trained
// (decision V1-L1), complete for every built-in exercise, and brought to
// devices that still hold the old Romanian texts without touching anything a
// user wrote.
import assert from "node:assert/strict";

const values = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (key) => (values.has(key) ? values.get(key) : null),
  setItem: (key, value) => values.set(String(key), String(value)),
  removeItem: (key) => values.delete(key),
  key: (index) => [...values.keys()][index] ?? null,
  get length() {
    return values.size;
  },
};

const { exerciseLibraryContentBatches } = await import("../src/data/exerciseLibraryContent.js");
const { LEGACY_LIBRARY_TEXT_HASHES } = await import("../src/data/legacyLibraryTextHashes.js");
const { hashLibraryValue, isLegacyLibraryText } = await import("../src/lib/libraryDefaults.js");
const { buildDefaultSeedCollections, seedDefaultProgramIfNeeded } = await import("../src/lib/programStorage.js");
const { STORAGE_KEYS } = await import("../src/lib/storage.js");
const { classifySeedPair } = await import("../src/lib/syncSeeds.js");
const { recordKey } = await import("../src/lib/syncRecords.js");

const LIMITS = {
  setup: [2, 5],
  how_to_do_it: [3, 5],
  execution_tips: [1, 4],
  common_mistakes: [2, 5],
  what_you_should_feel: [1, 3],
  why_its_there: [1, 2],
  progression_regression: [2, 4],
  safety_notes: [1, 4],
};
// Words a beginner does not know. Exercise names in the easier / harder lines are exempt.
const JARGON =
  /\b(RPE|RIR|1RM|hypertroph\w*|compound|isolation|volume|tempo|eccentric|concentric|deload|failure|supersets?|ROM|posterior chain|activat\w*|PRs?|scapula\w*|retract\w*|protract\w*|lockout|lumbar|thoracic|delts?|lats|quads?|hamstrings?|pecs?|traps|rhomboids?|erectors?|obliques?|flexion|supinat\w*|pronat\w*|valgus|bracing|brace|hinge|spotter)\b/i;
const PROMISE = /\b(guarantee\w*|burn fat|lose weight|cure[sd]?|melt\w*|shred\w*|transform\w*|V-taper)\b/i;

// 1. Every built-in exercise has complete, plain notes.
const content = Object.assign({}, ...exerciseLibraryContentBatches);
const seed = buildDefaultSeedCollections();

assert.deepEqual(
  seed.exerciseLibrary.map((exercise) => exercise.id).filter((id) => !content[id]),
  [],
  "every built-in exercise has technique notes",
);

Object.entries(content).forEach(([id, entry]) => {
  const checkLine = (field, line) => {
    assert.ok(typeof line === "string" && line.length > 0 && line.length <= 110, `${id} ${field}: ${line}`);
    assert.ok(/^[A-Z0-9].*[.!?]$/.test(line), `${id} ${field} is a full sentence: ${line}`);
    assert.ok(/^[\x20-\x7e]+$/.test(line), `${id} ${field} is plain English text: ${line}`);
    assert.doesNotMatch(line.replace(/^(Easier|Harder|Other option):.*/, ""), JARGON, `${id} ${field}`);
    assert.doesNotMatch(line, PROMISE, `${id} ${field}`);
  };

  checkLine("main_cue", entry.main_cue);
  assert.ok(entry.main_cue.length <= 80, `${id}: the main cue is short`);

  Object.entries(LIMITS).forEach(([field, [min, max]]) => {
    assert.ok(Array.isArray(entry[field]) && entry[field].length >= min && entry[field].length <= max, `${id} ${field}: ${min}-${max} lines`);
    entry[field].forEach((line) => checkLine(field, line));
  });

  assert.ok(entry.progression_regression.some((line) => line.startsWith("Easier: ")), `${id} has an easier version`);
});

// 2. Old built-in texts are recognised; anything else is not.
const oldBench = {
  mainCue: "Control down, drive up hard.",
  setup: [
    "așază ochii aproximativ sub bară",
    "picioarele bine fixate în podea",
    "omoplații trași înapoi și în jos",
    "priza puțin mai lată decât umerii",
    "încheieturile cât mai drepte peste coate",
  ],
  whyItsThere: [
    "construiește forță mare de împins",
    "ajută la dezvoltarea pieptului și tricepsului",
    "este un reper bun pentru progresul upper body",
    "susține un fizic mai puternic și atletic",
  ],
};

Object.entries(oldBench).forEach(([field, value]) => {
  assert.equal(isLegacyLibraryText("bench-press", field, value), true, `the old ${field} is recognised`);
  assert.equal(isLegacyLibraryText("plank", field, value), false, "only for its own exercise");
});
assert.equal(isLegacyLibraryText("bench-press", "setup", [...oldBench.setup, "my own line"]), false, "an edited text is the user's");
assert.equal(isLegacyLibraryText("bench-press", "setup", ""), false);
assert.equal(isLegacyLibraryText("bench-press", "name", "Bench Press"), false, "only technique texts");
["__proto__", "constructor", "my-own-exercise"].forEach((id) => assert.equal(isLegacyLibraryText(id, "setup", oldBench.setup), false, id));
assert.equal(Object.keys(LEGACY_LIBRARY_TEXT_HASHES).length, 40);
Object.entries(LEGACY_LIBRARY_TEXT_HASHES).forEach(([id, hashes]) => {
  const current = seed.exerciseLibrary.find((exercise) => exercise.id === id);
  Object.entries(hashes).forEach(([field, hash]) => assert.notEqual(hashLibraryValue(current[field]), hash, `${id} ${field} really changed`));
});

// 3. A device with the old texts gets the English ones; the user's own words stay.
seedDefaultProgramIfNeeded();
const readLibrary = () => JSON.parse(values.get(STORAGE_KEYS.exerciseLibrary));
const fresh = readLibrary();
const freshBench = fresh.find((exercise) => exercise.id === "bench-press");
const myTips = ["ține coatele cum mi-a arătat antrenorul"];
const oldLibrary = fresh.map((exercise) => {
  if (exercise.id === "bench-press") {
    return { ...exercise, ...oldBench, executionTips: myTips };
  }

  // One of the 18 exercises that had no notes at all before.
  return exercise.id === "dumbbell-curl" ? { ...exercise, setup: "", mainCue: "", howToDoIt: "", safetyNotes: "" } : exercise;
});
const ownExercise = { id: "my-own-exercise", name: "My own exercise", setup: oldBench.setup, mainCue: "" };

values.set(STORAGE_KEYS.exerciseLibrary, JSON.stringify([...oldLibrary, ownExercise]));
seedDefaultProgramIfNeeded();
const upgraded = readLibrary();
const upgradedBench = upgraded.find((exercise) => exercise.id === "bench-press");

assert.deepEqual(upgradedBench, { ...freshBench, executionTips: myTips }, "old texts are replaced, the user's own tips stay");
assert.deepEqual(
  upgraded.find((exercise) => exercise.id === "dumbbell-curl"),
  fresh.find((exercise) => exercise.id === "dumbbell-curl"),
  "an exercise without notes gets them",
);
assert.deepEqual(upgraded.find((exercise) => exercise.id === "my-own-exercise"), ownExercise, "the user's own exercise is not touched");
assert.equal(upgraded.length, fresh.length + 1);

const stored = values.get(STORAGE_KEYS.exerciseLibrary);
seedDefaultProgramIfNeeded();
assert.equal(values.get(STORAGE_KEYS.exerciseLibrary), stored, "the second start changes nothing");

// 4. For the sync, an untouched old default is still a default.
const key = recordKey("exerciseLibrary", "bench-press");
const oldDefault = { ...freshBench, ...oldBench };
const edited = { ...freshBench, mainCue: "My own cue." };

assert.equal(classifySeedPair(key, freshBench, oldDefault), "same", "old and new default: nothing to keep aside");
assert.equal(classifySeedPair(key, oldDefault, freshBench), "same");
assert.equal(classifySeedPair(key, edited, oldDefault), "accountDefault", "the edit on this device wins over an old default");
assert.equal(classifySeedPair(key, oldDefault, edited), "deviceDefault", "the edit in the account wins over an old default");
assert.equal(classifySeedPair(key, edited, { ...freshBench, mainCue: "Another cue." }), null);

console.log("Built-in technique notes verified: plain English, complete, and upgraded without touching user text.");
