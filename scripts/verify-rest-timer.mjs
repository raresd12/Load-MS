// Decision V1-T1: the rest is plain data with fixed times, so it goes on across
// pages and a reload.
import assert from "node:assert/strict";
import {
  REST_DONE_VISIBLE_MS,
  extendRestTimer,
  readRestProgress,
  readStoredRestTimer,
  shortenRestTimer,
  startRestTimer,
} from "../src/lib/restTimer.js";

const now = 1_800_000_000_000;
const seconds = (count) => count * 1000;

// Start: a range counts down from its long end (decision 19.4-3).
const range = startRestTimer({ rest: [90, 120], exerciseName: "Row", now });
assert.deepEqual(range, { exerciseName: "Row", startedAt: now, endsAt: now + seconds(120), restMin: 90, isRange: true });
const fixed = startRestTimer({ rest: 60, exerciseName: "", now });
assert.equal(fixed.endsAt, now + seconds(60));
assert.equal(fixed.exerciseName, "Rest", "an exercise without a name");
assert.equal(startRestTimer({ rest: 0, exerciseName: "Row", now }), null, "no rest, no timer");
assert.equal(startRestTimer({ rest: null, exerciseName: "Row", now }), null);

// Shorten and extend count from the start and the end, not from now.
const short = shortenRestTimer(range);
assert.equal(short.endsAt, now + seconds(90));
assert.equal(shortenRestTimer(short), short, "the short end is taken once");
assert.equal(shortenRestTimer(fixed), fixed, "a fixed rest has no short end");
assert.equal(extendRestTimer(fixed).endsAt, now + seconds(90));
assert.equal(extendRestTimer(null), null);

// Progress.
assert.deepEqual(readRestProgress(fixed, now), { secondsLeft: 60, isDone: false, progress: 0 });
assert.deepEqual(readRestProgress(fixed, now + seconds(30)), { secondsLeft: 30, isDone: false, progress: 0.5 });
assert.equal(readRestProgress(fixed, now + seconds(60) - 1).secondsLeft, 1, "1 until the very end");
assert.deepEqual(readRestProgress(fixed, now + seconds(75)), { secondsLeft: 0, isDone: true, progress: 1 });

// After a reload: only a timer that still matters.
assert.equal(readStoredRestTimer(fixed, now + seconds(30)), fixed);
assert.equal(readStoredRestTimer(fixed, fixed.endsAt + REST_DONE_VISIBLE_MS - 1), fixed, "Rest done is still on screen");
assert.equal(readStoredRestTimer(fixed, fixed.endsAt + REST_DONE_VISIBLE_MS), null);
assert.equal(readStoredRestTimer(fixed, now - 1), null, "a clock moved back never shows a rest of hours");
for (const broken of [null, undefined, "x", {}, { startedAt: now }, { startedAt: now, endsAt: now }, { startedAt: "1", endsAt: now }]) {
  assert.equal(readStoredRestTimer(broken, now), null, `broken value: ${JSON.stringify(broken)}`);
}

console.log("Rest timer verification passed.");
