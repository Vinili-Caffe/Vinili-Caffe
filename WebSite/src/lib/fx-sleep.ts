/**
 * Effetti «a dormire» quando nessuno guarda la pagina:
 * - scheda nascosta (o app per computer ridotta/nascosta);
 * - finestra non in primo piano (dopo un attimo, così un clic veloce altrove non spegne niente);
 * - nessuno usa la pagina da 45 secondi (mouse, tastiera, rotella, dito).
 *
 * Mentre dorme:
 * - `data-vc-fx-sleep` sull'html → perf-pause → neve/canvas e scie del cursore si fermano;
 * - le animazioni infinite (CSS e Motion) vengono messe in pausa e ripartono da dove erano;
 * - anche da sveglia, le animazioni infinite fuori dallo schermo restano ferme finché non tornano visibili.
 * Al ritorno (focus, pagina visibile, mouse o tasto) tutto riparte da dove era.
 * Le animazioni finite (aperture, passaggi) non si toccano.
 */
import { syncPerfPause } from "./perf-pause";

const ATTR = "data-vc-fx-sleep";
/* finestra non in primo piano: si aspetta un po' prima di spegnere (Alt+Tab veloci, clic sul lettore YouTube) */
const BLUR_DELAY_MS = 4_000;
/* nessun movimento di mouse/tastiera/rotella per questo tempo → effetti fermi finché non torni */
const IDLE_MS = 45_000;

let started = false;
let sleeping = false;
let blurTimer = 0;

/*
 * Animazioni infinite in pausa quando dorme la pagina OPPURE quando il loro elemento è fuori dallo schermo
 * (scritta nel piè di pagina, striscia recensioni, decorazioni dell'hero dopo aver scorso giù).
 * - animazioni CSS: attributo data-vc-fx-hold sull'elemento (regola in globals.css), così il CSS resta padrone
 *   (es. la pausa al passaggio del mouse continua a funzionare);
 * - animazioni da script (Motion): pause()/play() solo su quelle fermate da qui.
 */
const HOLD = "data-vc-fx-hold";
const offscreen = new WeakSet<Element>();
const observed = new WeakSet<Element>();
const jsPaused = new Set<Animation>();
let held = new Set<Element>();
let io: IntersectionObserver | null = null;

function isInfinite(a: Animation) {
  try {
    const t = a.effect?.getTiming();
    return t?.iterations === Infinity;
  } catch {
    return false;
  }
}

function targetOf(a: Animation): Element | null {
  try {
    return ((a.effect as KeyframeEffect | null)?.target as Element | null) ?? null;
  } catch {
    return null;
  }
}

function applyLoops() {
  if (typeof document === "undefined" || typeof document.getAnimations !== "function") return;
  const wantHold = new Set<Element>();
  try {
    for (const a of document.getAnimations()) {
      if (!isInfinite(a)) continue;
      const t = targetOf(a);
      if (!t) continue;
      if (io && !observed.has(t)) {
        observed.add(t);
        io.observe(t);
      }
      const hold = sleeping || offscreen.has(t);
      if (typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) {
        if (hold) wantHold.add(t);
        continue;
      }
      if (hold && a.playState === "running") {
        a.pause();
        jsPaused.add(a);
      } else if (!hold && jsPaused.has(a)) {
        if (a.playState === "paused") a.play();
        jsPaused.delete(a);
      }
    }
  } catch {
    /* browser vecchio: restano le pause di perf-pause */
  }
  for (const a of jsPaused) {
    const t = targetOf(a);
    if (!t || !t.isConnected) jsPaused.delete(a);
  }
  for (const t of held) if (!wantHold.has(t)) t.removeAttribute(HOLD);
  for (const t of wantHold) if (!held.has(t)) t.setAttribute(HOLD, "");
  held = wantHold;
}

function setSleep(on: boolean) {
  if (on === sleeping) return;
  sleeping = on;
  const root = document.documentElement;
  root.toggleAttribute(ATTR, on);
  applyLoops();
  syncPerfPause();
}

function clearBlurTimer() {
  if (blurTimer) window.clearTimeout(blurTimer);
  blurTimer = 0;
}

export function isFxSleeping() {
  return sleeping;
}

export function startFxSleep() {
  if (started || typeof window === "undefined") return;
  started = true;

  let blurred = false;
  let idle = false;
  let lastInput = Date.now();

  const sync = () => setSleep(document.hidden || blurred || idle);
  const onVis = () => {
    if (!document.hidden) {
      idle = false;
      lastInput = Date.now();
      if (!document.hasFocus()) onBlur();
    }
    sync();
  };
  const onBlur = () => {
    clearBlurTimer();
    blurTimer = window.setTimeout(() => {
      blurTimer = 0;
      /* il focus può essere dentro un iframe della pagina (lettore musica): la pagina è comunque davanti */
      const inFrame = document.activeElement instanceof HTMLIFrameElement;
      if (!document.hasFocus() && !inFrame) {
        blurred = true;
        sync();
      }
    }, BLUR_DELAY_MS);
  };
  /* finestra di nuovo davanti / pagina ripresa: conta come «qualcuno è tornato» */
  const onFocus = () => {
    clearBlurTimer();
    blurred = false;
    idle = false;
    lastInput = Date.now();
    sync();
  };
  /* mouse, tastiera, rotella, dito: qualcuno sta usando la pagina (anche con la finestra dietro) */
  const onInput = () => {
    lastInput = Date.now();
    if (idle || blurred || blurTimer) {
      clearBlurTimer();
      idle = false;
      blurred = false;
      sync();
    }
  };
  /* nessuno tocca niente da un po': le animazioni decorative infinite si fermano dove sono.
     Con un IntersectionObserver attivo (link, numeri, riflessi) Chromium ricalcola la pagina 60 volte
     al secondo finché c'è anche una sola animazione di movimento: lasciata aperta, la pagina consumava sempre. */
  const idleTick = window.setInterval(() => {
    if (document.hidden) return;
    if (!idle && Date.now() - lastInput >= IDLE_MS) {
      idle = true;
      sync();
    }
  }, 5_000);
  void idleTick;

  /* animazioni nuove (cambio pagina, dati arrivati) e elementi entrati/usciti dallo schermo */
  try {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) offscreen.delete(e.target);
          else offscreen.add(e.target);
        }
        applyLoops();
      },
      { rootMargin: "120px 0px" },
    );
  } catch {
    io = null;
  }
  const scan = window.setInterval(() => {
    if (!document.hidden) applyLoops();
  }, 2_500);
  void scan;

  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);
  window.addEventListener("pageshow", onFocus);
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"]) {
    window.addEventListener(type, onInput, { passive: true, capture: true });
  }
  if (!document.hidden && !document.hasFocus()) onBlur();
  sync();
}
