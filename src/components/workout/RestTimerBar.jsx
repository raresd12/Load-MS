import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { formatRestClock } from "../../lib/rest.js";
import { playRestSound } from "../../lib/restSound.js";
import { readRestProgress, REST_DONE_VISIBLE_MS } from "../../lib/restTimer.js";

// A rest that ended while the app was closed or in the background is shown,
// not announced late.
const ANNOUNCE_WITHIN_MS = 3000;

export default function RestTimerBar({
  timer,
  isSoundOn = true,
  onDismiss,
  onExtend,
  onUseMin,
  onToggleSound,
}) {
  const [now, setNow] = useState(() => Date.now());
  const announcedEndRef = useRef(null);

  useEffect(() => {
    if (!timer) {
      return undefined;
    }

    setNow(Date.now());
    const intervalId = window.setInterval(() => setNow(Date.now()), 500);

    return () => window.clearInterval(intervalId);
  }, [timer?.startedAt, timer?.endsAt]);

  const { secondsLeft, isDone, progress } = timer
    ? readRestProgress(timer, now)
    : { secondsLeft: 0, isDone: false, progress: 0 };

  useEffect(() => {
    if (!timer || !isDone) {
      return undefined;
    }

    if (announcedEndRef.current !== timer.endsAt) {
      announcedEndRef.current = timer.endsAt;

      if (Date.now() - timer.endsAt < ANNOUNCE_WITHIN_MS) {
        try {
          navigator.vibrate?.([200, 100, 200]);
        } catch {
          // Vibration is best-effort only.
        }

        if (isSoundOn) {
          playRestSound();
        }
      }
    }

    const timeoutId = window.setTimeout(
      onDismiss,
      Math.max(0, timer.endsAt + REST_DONE_VISIBLE_MS - Date.now()),
    );
    return () => window.clearTimeout(timeoutId);
  }, [timer, isDone, isSoundOn, onDismiss]);

  if (!timer) {
    return null;
  }

  const SoundIcon = isSoundOn ? Volume2 : VolumeX;

  return (
    <div data-fixed-bottom-bar="rest-timer" className="rest-timer-safe fixed inset-x-0 z-30 px-3 [--rest-timer-bottom:84px] sm:px-6 sm:[--rest-timer-bottom:76px]">
      <div
        className={`mx-auto max-w-md rounded-card border p-3 ${
          isDone ? "border-line-accent bg-accent text-accent-fg" : "border-line bg-bg-bar text-text-1"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0" role="status">
            <p className={`truncate text-xs font-medium ${isDone ? "text-accent-fg" : "text-text-3"}`}>
              {isDone ? "Rest done" : "Resting"} | {timer.exerciseName}
            </p>
            {/* The clock is not read out every second; "Rest done" is. */}
            <p
              aria-hidden={!isDone}
              className={`text-[22px] font-semibold tabular-nums ${isDone ? "" : "text-accent"}`}
            >
              {isDone ? "Go!" : formatRestClock(secondsLeft)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 max-[389px]:gap-1.5">
            {!isDone && (
              <button
                type="button"
                onClick={onToggleSound}
                aria-pressed={isSoundOn}
                aria-label="Sound when the rest is over"
                className="focus-ring btn btn-ghost min-w-11 px-0"
              >
                <SoundIcon aria-hidden="true" size={18} />
              </button>
            )}
            {!isDone && timer.isRange && timer.restMin > 0 && (
              <button type="button" onClick={onUseMin} className="btn btn-ghost px-3 text-[13px] max-[389px]:px-2">
                Use {formatRestClock(timer.restMin)}
              </button>
            )}
            {!isDone && (
              <button type="button" onClick={onExtend} className="btn btn-secondary px-3 text-[13px] max-[389px]:px-2">
                +30s
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className={`btn px-3 text-[13px] ${isDone ? "focus-on-accent bg-accent-fg text-accent-soft" : "btn-secondary"}`}
            >
              {isDone ? "OK" : "Skip"}
            </button>
          </div>
        </div>
        {!isDone && (
          <div className="bar mt-2">
            <div className="bar-fill duration-500 ease-linear" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}
