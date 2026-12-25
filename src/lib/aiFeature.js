// The AI features (the import assistant, "Edit with AI" and the AI technique
// drafts) are not offered in the first public version (decision V1-G1): each
// needs the user's own Gemini key, which a beginner does not have. The code
// stays. A device that already holds a key keeps them, and an address with
// ?ai=on shows them, which is how a first key gets saved.
import { readSecret, SECRET_STORAGE_KEYS } from "./storage.js";

export function isAiOffered(search = globalThis.window?.location?.search ?? "") {
  return Boolean(readSecret(SECRET_STORAGE_KEYS.geminiApiKey)) || new URLSearchParams(search).get("ai") === "on";
}
