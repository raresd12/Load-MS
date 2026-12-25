import { formatDecimal } from "./weightFormat.js";

// Vite replaces the three globalThis names at build time (see `define` in
// vite.config.js). In plain Node they do not exist, so the fallbacks apply.
export const APP_VERSION = globalThis.__LOAD_MS_VERSION__ ?? "0.0.0";
export const APP_BUILD = globalThis.__LOAD_MS_BUILD__ ?? "local";

// The public contact address, from the build variable LOAD_MS_CONTACT_EMAIL.
// The live build fails without it. Elsewhere it may be "", and the mail then
// opens without a recipient.
export const CONTACT_EMAIL = globalThis.__LOAD_MS_CONTACT_EMAIL__ ?? "";

export const PROBLEM_REPORT_PRIVACY_LINE =
  "This report does not contain your workouts, notes, passwords or keys.";

const MAX_USER_AGENT_LENGTH = 300;

function describeScreen(screen) {
  const width = Number(screen?.width);
  const height = Number(screen?.height);

  return width > 0 && height > 0 ? `${Math.round(width)} x ${Math.round(height)}` : "unknown";
}

function describeStorage(storageUsage) {
  const bytes = typeof storageUsage === "number" ? storageUsage : storageUsage?.usage;

  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "unknown";
  }

  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${formatDecimal(bytes / (1024 * 1024))} MB`;
}

/**
 * The email a person can send when something goes wrong. It holds only the four
 * values below, never anything read from storage.
 *
 * userAgent: navigator.userAgent; screen: any { width, height };
 * isStandalone: true when opened from the home screen; storageUsage: bytes, or
 * the { usage } object of navigator.storage.estimate().
 * Returns { subject, body, mailto }.
 */
export function buildProblemReport({ userAgent, screen, isStandalone, storageUsage } = {}) {
  const browser = String(userAgent ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_USER_AGENT_LENGTH);
  const subject = `Load MS problem report (${APP_VERSION})`;
  const body = [
    "What went wrong? What were you doing just before?",
    "",
    "",
    "",
    "--- Please keep the lines below ---",
    `App version: ${APP_VERSION} (${APP_BUILD})`,
    `Browser: ${browser || "unknown"}`,
    `Screen: ${describeScreen(screen)}`,
    `Opened from: ${isStandalone ? "home screen" : "browser"}`,
    `Storage used: ${describeStorage(storageUsage)}`,
    PROBLEM_REPORT_PRIVACY_LINE,
  ].join("\n");
  // Mail apps expect CRLF line breaks in a mailto body (RFC 6068).
  const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}`;

  return { subject, body, mailto: `mailto:${CONTACT_EMAIL}?${query}` };
}
