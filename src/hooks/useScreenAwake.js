import { useEffect } from "react";

/**
 * Keeps the phone screen on while `isActive` (decision V1-T1: only during a
 * rest). The browser drops the lock when the app goes to the background, so it
 * is asked again on return. Not supported or refused (low battery): the screen
 * just follows the phone's own setting.
 */
export function useScreenAwake(isActive) {
  useEffect(() => {
    if (!isActive || !navigator.wakeLock) {
      return undefined;
    }

    let lock = null;
    let isStopped = false;

    async function keepAwake() {
      if (isStopped || document.visibilityState !== "visible") {
        return;
      }

      try {
        const nextLock = await navigator.wakeLock.request("screen");

        if (isStopped) {
          nextLock.release().catch(() => {});
        } else {
          lock = nextLock;
        }
      } catch {
        // Refused: nothing to do.
      }
    }

    keepAwake();
    document.addEventListener("visibilitychange", keepAwake);

    return () => {
      isStopped = true;
      document.removeEventListener("visibilitychange", keepAwake);
      lock?.release().catch(() => {});
    };
  }, [isActive]);
}
