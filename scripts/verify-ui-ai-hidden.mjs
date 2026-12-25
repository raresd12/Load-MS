// The AI features are not offered in the first public version (decision
// V1-G1): no key, no address switch, no trace of them on screen, and their
// code is loaded only where they are shown.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const values = new Map();
const location = { search: "" };
globalThis.window = globalThis;
globalThis.location = location;
globalThis.localStorage = {
  getItem: (key) => (values.has(key) ? values.get(key) : null),
  setItem: (key, value) => values.set(String(key), String(value)),
  removeItem: (key) => values.delete(key),
  key: (index) => [...values.keys()][index] ?? null,
  get length() {
    return values.size;
  },
};

const { isAiOffered } = await import("../src/lib/aiFeature.js");
const { SECRET_STORAGE_KEYS, writeSecret } = await import("../src/lib/storage.js");

// 1. Hidden for everyone new.
assert.equal(isAiOffered(), false);
["?ai=off", "?ai=", "?plan=ai", "?ai=ON", "?AI=on"].forEach((search) => assert.equal(isAiOffered(search), false, search));

// 2. Shown with the address switch, and where a key is already saved.
location.search = "?ai=on";
assert.equal(isAiOffered(), true);
location.search = "";
assert.equal(isAiOffered("?plan=first-steps&ai=on"), true);
assert.equal(writeSecret(SECRET_STORAGE_KEYS.geminiApiKey, "test-key").ok, true);
assert.equal(isAiOffered(), true, "a device with a key keeps what it had");
writeSecret(SECRET_STORAGE_KEYS.geminiApiKey, "");
assert.equal(isAiOffered(), false, "removing the key hides them again");

// 3. Every screen that shows an AI feature asks first.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = read("src/pages/ProgramPage.jsx");
const card = read("src/components/program/ProgramCard.jsx");
const notes = read("src/components/import/TechniqueNotesSection.jsx");

assert.match(page, /const \[showAiAssistant\] = useState\(\(\) => isAiOffered\(\)\);/);
assert.match(page, /\{showAiAssistant && \(\n\s+<Suspense fallback=\{null\}>\n\s+<AiProgramImportAssistant/);
assert.match(page, /getProgramFileRejection\(file\.name, file\.type, \{ offerAssistant: showAiAssistant \}\)/);
assert.match(card, /\{showAiEdit && !isDefaultProgram && onOpenStudio && \(/);
assert.match(notes, /\{showAi && \(\n\s+<button/);
assert.match(notes, /\{showAi && \(\n\s+<p className/);

// 4. Their code comes in only through a dynamic import.
assert.match(page, /lazy\(\(\) => import\("\.\.\/components\/AiProgramImportAssistant\.jsx"\)\)/);
assert.match(card, /lazy\(\(\) => import\("\.\/ProgramAiEditForm\.jsx"\)\)/);
[page, card].forEach((source) => assert.doesNotMatch(source, /import [^;]*from "[^"]*(aiProgram|AiProgramImportAssistant|ProgramAiEditForm)/));

// 5. No other visible text sends people to them.
const allowed = new Set(["ProgramAiEditForm.jsx", "TechniqueNotesSection.jsx", "AiProgramImportAssistant.jsx"]);
const walk = (dir) =>
  readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".jsx") ? [`${dir}/${entry.name}`] : [],
  );

walk("src")
  .filter((path) => !path.startsWith("src/components/import/") && !allowed.has(path.split("/").at(-1)))
  .forEach((path) => {
    const visible = read(path)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(visible, /Gemini API key|AI Program Import Assistant|Import Assistant section/, path);
  });

console.log("AI features verified: hidden by default, shown only with a saved key or ?ai=on, code loaded on demand.");
