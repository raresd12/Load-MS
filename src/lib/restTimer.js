// The rest between two sets, as plain data: { exerciseName, startedAt, endsAt,
// restMin, isRange }. It is kept with the screen settings, so it goes on while
// the user looks at another page or the phone reloads the app (decision
// V1-T1). Pure: every function takes the time.
import { resolveRestSeconds } from "./rest.js";

// "Rest done" stays on screen this long; a timer older than that is over.
export const REST_DONE_VISIBLE_MS = 8000;
export const REST_EXTENSION_SECONDS = 30;

/** Decision 19.4-3: a [min, max] rest starts at max. Null when there is no rest. */
export function startRestTimer({ rest, exerciseName, now }) {
  const resolved = resolveRestSeconds(rest);

  return resolved.seconds > 0
    ? {
        exerciseName: exerciseName || "Rest",
        startedAt: now,
        endsAt: now + resolved.seconds * 1000,
        restMin: resolved.min,
        isRange: resolved.isRange,
      }
    : null;
}

/** The short end of a rest range. */
export function shortenRestTimer(timer) {
  return timer?.isRange && timer.restMin > 0
    ? { ...timer, isRange: false, endsAt: timer.startedAt + timer.restMin * 1000 }
    : timer;
}

export function extendRestTimer(timer, seconds = REST_EXTENSION_SECONDS) {
  return timer ? { ...timer, endsAt: timer.endsAt + seconds * 1000 } : timer;
}

/** { secondsLeft, isDone, progress (0-1) } at `now`. */
export function readRestProgress(timer, now) {
  const secondsLeft = Math.max(0, Math.ceil((timer.endsAt - now) / 1000));

  return {
    secondsLeft,
    isDone: now >= timer.endsAt,
    progress: Math.min(1, Math.max(0, (now - timer.startedAt) / (timer.endsAt - timer.startedAt))),
  };
}

/** The stored timer while it still matters at `now`, else null. */
export function readStoredRestTimer(value, now) {
  const isTimer =
    value &&
    Number.isFinite(value.startedAt) &&
    Number.isFinite(value.endsAt) &&
    value.endsAt > value.startedAt &&
    value.startedAt <= now;

  return isTimer && now < value.endsAt + REST_DONE_VISIBLE_MS ? value : null;
}
