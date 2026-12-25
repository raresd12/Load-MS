// Copy of the simple view that belongs to no single screen (decision LS-1).
const READINESS_COPY = {
  green: { title: "You're ready to go", body: "You feel good today. Enjoy the workout." },
  yellow: { title: "A normal day", body: "Follow your plan and listen to your body." },
  red: { title: "Take it easy today", body: "Stay light and skip anything that feels wrong." },
};

export function getSimpleReadinessCopy(readiness) {
  return READINESS_COPY[readiness?.status] ?? READINESS_COPY.yellow;
}

/** Every scale runs from 1 (worst) to 5 (best), as the stored wellness does. */
export const CHECK_IN_QUESTIONS = Object.freeze([
  { id: "sleep", label: "Sleep", low: "Bad", high: "Great" },
  { id: "fatigue", label: "Energy", low: "Tired", high: "Full" },
  { id: "soreness", label: "Muscles", low: "Very sore", high: "Fresh" },
  { id: "mood", label: "Mood", low: "Low", high: "Great" },
  { id: "stress", label: "Stress", low: "Stressed", high: "Relaxed" },
]);
