/**
 * Vibrazione del telefono per i momenti importanti (risposta giusta/sbagliata, vittoria, notifica).
 * Solo dove il browser la supporta (Android); su iPhone e computer non fa niente.
 */
type HapticKind = "tap" | "ok" | "ko" | "win" | "notify";

const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 12,
  ok: [18, 40, 18],
  ko: 90,
  win: [30, 60, 30, 60, 80],
  notify: [25, 70, 25],
};

let last = 0;

export function haptic(kind: HapticKind = "tap") {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  /* chi ha chiesto meno movimento non vuole nemmeno le vibrazioni */
  try {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  } catch {
    /* ignore */
  }
  const now = Date.now();
  if (now - last < 120) return; /* niente raffiche */
  last = now;
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    /* ignore */
  }
}
