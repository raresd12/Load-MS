// Built-in technique notes that changed after they were stored on a device.
// Until version 1 they were Romanian; the current ones are plain English
// (decision V1-L1). A stored field that still holds exactly an old built-in
// text was never edited, so the current text replaces it. Anything a user
// changed has another hash and is never touched. Pure: no storage.
import { LEGACY_LIBRARY_TEXT_HASHES } from "../data/legacyLibraryTextHashes.js";

export function isEmptyLibraryValue(value) {
  if (Array.isArray(value)) {
    return value.filter((item) => String(item ?? "").trim()).length === 0;
  }

  return value === null || value === undefined || String(value).trim() === "";
}

/** One comparable text for a Library field, whether it is a list or a string. */
export function normalizeLibraryValue(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item ?? "").trim().toLowerCase())
      .filter(Boolean)
      .join("|");
  }

  return String(value ?? "").trim().toLowerCase();
}

/** Short FNV-1a hash of a Library field. It only has to tell one field's old text from an edited one. */
export function hashLibraryValue(value) {
  const text = normalizeLibraryValue(value);
  let hash = 0x811c9dc5;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(36);
}

/** True when a stored field is an old built-in text nobody edited. */
export function isLegacyLibraryText(exerciseId, field, value) {
  const hashes = Object.hasOwn(LEGACY_LIBRARY_TEXT_HASHES, exerciseId) ? LEGACY_LIBRARY_TEXT_HASHES[exerciseId] : null;
  return Boolean(hashes?.[field]) && !isEmptyLibraryValue(value) && hashes[field] === hashLibraryValue(value);
}
