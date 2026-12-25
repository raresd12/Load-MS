// A workout saved without a readiness check-in stores a neutral placeholder
// (Yellow 3.0). It must read as "no check-in" and never enter an average or a
// counter, in new sessions (flag) and in older ones (no flag).
import assert from "node:assert/strict";
import { buildHistorySessionSummary, getHistoryReadiness } from "../src/lib/historyView.js";
import {
  buildProgressAnalytics,
  buildReadinessEntries,
  buildReadinessPerformanceAnalytics,
  getSessionReadinessForProgress,
} from "../src/lib/sessionAnalytics.js";
import { createNeutralReadiness, isSessionReadinessMissing } from "../src/lib/sessionNormalize.js";
import { buildPostWorkoutWatchText } from "../src/lib/workoutRecap.js";

const green = { status: "green", averageScore: 4.5, isGood: true, isPoor: false, lowMetrics: [] };
const { missing, ...oldNeutral } = createNeutralReadiness();
const base = { dayId: "d", dayName: "Day", exercises: {}, sessionRpe: 9 };
const flagged = { ...base, id: "flagged", date: "2026-03-04T12:00:00.000Z", readiness: createNeutralReadiness(), readinessMissing: true, readinessSnapshot: null, wellness: null };
const flagOnly = { ...flagged, id: "flag-only", readiness: oldNeutral };
const old = { ...base, id: "old", date: "2026-03-03T12:00:00.000Z", readiness: oldNeutral };
const real = { ...base, id: "real", date: "2026-03-02T12:00:00.000Z", sessionRpe: 7, readiness: green, readinessMissing: false, readinessSnapshot: { readiness: green } };
const realYellow = { ...base, id: "yellow", date: "2026-03-01T12:00:00.000Z", readiness: oldNeutral, wellness: { soreness: 3, fatigue: 3, sleepQuality: 3, mood: 3, stress: 3 } };

[flagged, flagOnly, old].forEach((session) => {
  assert.equal(isSessionReadinessMissing(session), true, session.id);
  assert.equal(getHistoryReadiness(session), null, session.id);
  assert.equal(getSessionReadinessForProgress(session), null, session.id);
  assert.equal(buildHistorySessionSummary(session, new Map()).readinessLabel, "No check-in", session.id);
});
assert.deepEqual(getHistoryReadiness(real), green);
assert.equal(getHistoryReadiness(realYellow).status, "yellow", "three out of five answered by the user is a check-in");
assert.equal(getSessionReadinessForProgress(realYellow).averageScore, 3);

// A check-in of the same date belongs to an old unflagged session, not to one
// that was saved without a check-in.
const linked = { "2026-03-03": { date: "2026-03-03", readiness: green }, "2026-03-04": { date: "2026-03-04", readiness: green } };
assert.deepEqual(getSessionReadinessForProgress(old, linked), green);
assert.equal(getSessionReadinessForProgress(flagged, linked), null);

const sessions = [flagged, flagOnly, old, real];
const analytics = buildProgressAnalytics({ sessions, readinessByDate: {}, programs: [], activeProgram: null, activeProgramDays: [], exerciseLibrary: [], now: Date.parse("2026-03-05T12:00:00.000Z") });
assert.equal(analytics.averageReadiness, 4.5, "the average uses real check-ins only");
assert.deepEqual(buildReadinessEntries({}, sessions).map((entry) => entry.sessionId), ["real"]);
assert.deepEqual(analytics.readinessPerformance.statusCounts, { green: 1, yellow: 0, red: 0, missing: 3 });
assert.equal(analytics.readinessPerformance.averageReadiness, 4.5);
assert.equal(analytics.readinessPerformance.highFatigueCount, 0, "no check-in is not low readiness");

const direct = buildReadinessPerformanceAnalytics([
  { readiness: createNeutralReadiness(), sessionRpe: 9 },
  { readiness: oldNeutral, readinessMissing: true, sessionRpe: 9 },
]);
assert.deepEqual(direct.statusCounts, { green: 0, yellow: 0, red: 0, missing: 2 });

const calm = { ...base, sessionRpe: 7 };
assert.doesNotMatch(buildPostWorkoutWatchText({ ...calm, readiness: createNeutralReadiness(), readinessMissing: true }, [], null), /readiness/i);
assert.match(buildPostWorkoutWatchText({ ...calm, readiness: green }, [], null), /readiness/i);

console.log("verify-readiness-missing: ok");
