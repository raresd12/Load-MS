// Two short, soft notes when the rest is over (decision V1-T1). Browsers allow
// sound only after a tap, so the tap that saves a set prepares it. Every call
// is best effort: no sound is never an error.
let audioContext = null;

/** Call from a tap. */
export function prepareRestSound() {
  try {
    const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;

    if (!AudioContextClass) {
      return;
    }

    // iPhone: play next to the user's music instead of stopping it.
    if (navigator.audioSession) {
      navigator.audioSession.type = "ambient";
    }

    audioContext ??= new AudioContextClass();

    if (audioContext.state === "suspended") {
      audioContext.resume().catch(() => {});
    }
  } catch {
    audioContext = null;
  }
}

export function playRestSound() {
  if (audioContext?.state !== "running") {
    return;
  }

  [
    [0, 660],
    [0.2, 880],
  ].forEach(([delay, frequency]) => {
    const start = audioContext.currentTime + delay;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.4);
  });
}
