/**
 * Pausa FX pesanti (canvas neve, cursor trail/light) quando:
 * - chrome aperto (sheet / menu / dialog)
 * - focus su input/textarea (digitazione)
 * - app desktop nascosta / a riposo (`data-vc-app-rest` da __vcAppRest)
 */

const TYPING_ATTR = "data-vc-typing";
const APP_REST_ATTR = "data-vc-app-rest";
const PAUSE_ATTR = "data-vc-perf-pause";
const EVENT = "vc:perf-pause";

function chromeOpen(): boolean {
  try {
    return document.documentElement.hasAttribute("data-vc-chrome-open");
  } catch {
    return false;
  }
}

function appRest(): boolean {
  try {
    return document.documentElement.hasAttribute(APP_REST_ATTR);
  } catch {
    return false;
  }
}

export function syncPerfPause() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const typing = root.hasAttribute(TYPING_ATTR);
  /* data-vc-fx-sleep: scheda nascosta o finestra non in primo piano (fx-sleep.ts) */
  const pause = chromeOpen() || typing || appRest() || root.hasAttribute("data-vc-fx-sleep");
  const was = root.hasAttribute(PAUSE_ATTR);
  root.toggleAttribute(PAUSE_ATTR, pause);
  if (was === pause) return;
  try {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { pause } }));
  } catch {
    /* ignore */
  }
}

export function setTypingActive(on: boolean) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (on) root.setAttribute(TYPING_ATTR, "1");
  else root.removeAttribute(TYPING_ATTR);
  syncPerfPause();
}

export function isPerfPaused(): boolean {
  try {
    return document.documentElement.hasAttribute(PAUSE_ATTR);
  } catch {
    return false;
  }
}

export function usePerfPauseListener(onChange: (pause: boolean) => void) {
  if (typeof window === "undefined") return () => {};
  const sync = () => onChange(isPerfPaused());
  sync();
  window.addEventListener(EVENT, sync);
  return () => window.removeEventListener(EVENT, sync);
}

/** Stessa cosa di usePerfPauseListener ma con un nome che non sembra un hook (si chiama dentro useEffect). */
export const listenPerfPause = usePerfPauseListener;
