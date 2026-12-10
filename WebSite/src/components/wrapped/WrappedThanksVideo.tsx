"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type SyntheticEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Pause, Play } from "lucide-react";
import { cdnUrl } from "@/lib/site";
import { setWrappedMusicSuspended } from "@/lib/wrappedAudio";
import { thanksCueAt, type ThanksCue } from "@/lib/wrappedThanksSubs";

const STORAGE_KEY = "vc_wrapped_thanks_seen_v1";
/** Path CDN (e copia locale in public/images per il dev). */
const VIDEO_PATH = "/images/wrapped-ringraziamento.mp4";
/** Nuova versione senza sottotitoli bruciati nel frame. */
const VIDEO_V = "thanks-overlay2";

function videoSrc() {
  if (typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
    return `${VIDEO_PATH}?v=${VIDEO_V}`;
  }
  return cdnUrl(`${VIDEO_PATH}?v=${VIDEO_V}`);
}

export function hasSeenWrappedThanks() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWrappedThanksSeen() {
  try {
    window.localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    /* ignore */
  }
}

/**
 * Video di ringraziamento prima del resoconto.
 * Prima visione: non skippabile (né avanti né indietro) finché non finisce.
 * Dal secondo passaggio: si può saltare. PC = pulsante pausa; telefono = tieni premuto.
 * Sottotitoli: overlay in basso (non bruciati sul video).
 */
export function WrappedThanksVideo({
  locked,
  muted = false,
  onEnded,
  onUnlock,
  onSkip,
}: {
  locked: boolean;
  muted?: boolean;
  onEnded: () => void;
  onUnlock: () => void;
  onSkip?: () => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [failed, setFailed] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const [cue, setCue] = useState<ThanksCue | null>(null);
  const endedRef = useRef(false);
  const holdTimer = useRef<number | null>(null);
  const didHold = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const sync = () => setCoarse(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    setWrappedMusicSuspended(true);
    return () => {
      setWrappedMusicSuspended(false);
      if (holdTimer.current != null) window.clearTimeout(holdTimer.current);
    };
  }, []);

  const tryPlay = useCallback(async () => {
    const el = ref.current;
    if (!el || failed) return;
    try {
      await el.play();
      setPaused(false);
    } catch {
      setPaused(true);
    }
  }, [failed]);

  useEffect(() => {
    if (!ready || failed) return;
    void tryPlay();
  }, [ready, failed, tryPlay]);

  useEffect(() => {
    const el = ref.current;
    if (!el || failed) return;
    const tick = () => setCue(thanksCueAt(el.currentTime || 0));
    tick();
    el.addEventListener("timeupdate", tick);
    return () => el.removeEventListener("timeupdate", tick);
  }, [ready, failed]);

  const finish = useCallback(() => {
    if (endedRef.current) return;
    endedRef.current = true;
    markWrappedThanksSeen();
    onUnlock();
    onEnded();
  }, [onEnded, onUnlock]);

  const togglePause = useCallback(
    (e?: SyntheticEvent) => {
      e?.stopPropagation();
      e?.preventDefault();
      const el = ref.current;
      if (!el || failed) return;
      if (el.paused) {
        void el.play().then(() => setPaused(false)).catch(() => setPaused(true));
      } else {
        el.pause();
        setPaused(true);
      }
    },
    [failed],
  );

  const clearHoldTimer = useCallback(() => {
    if (holdTimer.current != null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  }, []);

  const onHoldStart = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!coarse) return;
      e.stopPropagation();
      const el = ref.current;
      if (!el || failed) return;
      didHold.current = false;
      clearHoldTimer();
      holdTimer.current = window.setTimeout(() => {
        holdTimer.current = null;
        didHold.current = true;
        setHolding(true);
        el.pause();
        setPaused(true);
      }, 180);
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
    },
    [coarse, failed, clearHoldTimer],
  );

  const onHoldEnd = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!coarse) return;
      e.stopPropagation();
      clearHoldTimer();
      if (didHold.current) {
        setHolding(false);
        void tryPlay();
      }
    },
    [coarse, tryPlay, clearHoldTimer],
  );

  useEffect(() => {
    if (ref.current) ref.current.muted = muted;
  }, [muted, ready]);

  return (
    <div
      className="relative mx-auto flex w-full max-w-md flex-col items-center justify-center"
      onClick={(e) => {
        e.stopPropagation();
        if (didHold.current) {
          didHold.current = false;
          return;
        }
        if (!locked && !failed) onSkip?.();
      }}
      onPointerDown={onHoldStart}
      onPointerUp={onHoldEnd}
      onPointerCancel={onHoldEnd}
      onPointerLeave={(e) => {
        if (holding) onHoldEnd(e);
      }}
    >
      <motion.div
        className="relative mx-auto aspect-[9/16] h-[min(72vh,calc(100dvh-9rem))] max-w-full overflow-hidden rounded-[1.25rem] bg-black shadow-[0_30px_80px_-24px_rgba(0,0,0,0.85)] ring-1 ring-[#f3ecff]/12"
        initial={{ opacity: 0 }}
        animate={{ opacity: ready || failed ? 1 : 0.35 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      >
        {!failed ? (
          <video
            ref={ref}
            className="absolute inset-0 h-full w-full object-contain bg-black"
            src={videoSrc()}
            playsInline
            preload="auto"
            controls={false}
            disablePictureInPicture
            controlsList="nodownload noplaybackrate noremoteplayback"
            onLoadedData={() => setReady(true)}
            onCanPlay={() => setReady(true)}
            onPlay={() => setPaused(false)}
            onPause={() => setPaused(true)}
            onEnded={finish}
            onError={() => {
              setFailed(true);
              markWrappedThanksSeen();
              onUnlock();
            }}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-[#f3ecff]">
            <p className="font-display text-3xl font-semibold">Grazie di essere qui</p>
            <p className="text-sm text-[#f3ecff]/70">Il video non si è caricato. Tocca per continuare.</p>
            <button
              type="button"
              className="mt-2 rounded-full bg-[#5fe6ff] px-5 py-2 text-xs font-bold uppercase tracking-[0.16em] text-[#10091f]"
              onClick={(e) => {
                e.stopPropagation();
                finish();
              }}
            >
              Continua
            </button>
          </div>
        )}

        {/* sottotitoli: fascia in basso, fuori dal volto */}
        <AnimatePresence mode="wait">
          {cue && !failed ? (
            <motion.div
              key={cue.start}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center bg-gradient-to-t from-black/80 via-black/45 to-transparent px-4 pb-5 pt-16 sm:pb-6"
              aria-live="polite"
            >
              <p className="max-w-[22rem] text-center text-[0.95rem] font-semibold leading-snug text-[#f3ecff] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] sm:text-base">
                {cue.lines.map((ln) => (
                  <span key={ln} className="block">
                    {ln}
                  </span>
                ))}
              </p>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {paused && !holding && ready && !failed ? (
          <button
            type="button"
            onClick={togglePause}
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/35"
            aria-label="Avvia o riprendi il video"
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-[#5fe6ff] px-5 py-3 text-sm font-bold uppercase tracking-[0.16em] text-[#10091f] shadow-lg">
              <Play className="size-5" aria-hidden /> Guarda
            </span>
          </button>
        ) : null}

        {coarse && !failed && !paused ? (
          <p className="pointer-events-none absolute inset-x-0 top-4 z-10 text-center text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-[#f3ecff]/55">
            Tieni premuto per mettere in pausa
          </p>
        ) : null}
        {coarse && holding ? (
          <p className="pointer-events-none absolute inset-x-0 top-4 z-10 text-center text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-[#f3ecff]/80">
            In pausa
          </p>
        ) : null}

        {!coarse && !failed && !paused ? (
          <button
            type="button"
            onClick={togglePause}
            className="absolute right-3 top-3 z-30 inline-flex min-h-10 items-center gap-2 rounded-full bg-[#f3ecff]/12 px-3.5 text-xs font-bold uppercase tracking-[0.16em] text-[#f3ecff] ring-1 ring-[#f3ecff]/20 backdrop-blur-md transition hover:bg-[#f3ecff]/18"
            aria-label="Metti in pausa"
          >
            <Pause className="size-4" aria-hidden />
            Pausa
          </button>
        ) : null}
      </motion.div>

      {locked && !failed ? (
        <p className="mt-4 text-center text-[0.65rem] font-semibold uppercase tracking-[0.22em] text-[#f3ecff]/45">
          Guarda fino alla fine
        </p>
      ) : null}
    </div>
  );
}
