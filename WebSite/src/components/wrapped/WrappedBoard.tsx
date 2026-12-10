"use client";

/**
 * Vinili Wrapped — pagina d'ingresso (WrappedLanding) → poi la storia a tutta pagina.
 * Non apre lo slideshow all’arrivo: serve “Gira il vinile”.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe";
import { Camera, Share2, Volume2, VolumeX, X } from "lucide-react";
import { VinylRecord } from "@/components/VinylRecord";
import { WrappedSlideDecor } from "@/components/wrapped/WrappedSlideDecor";
import { WrappedShareSheet } from "@/components/wrapped/WrappedShareSheet";
import { WrappedRecap } from "@/components/wrapped/WrappedRecap";
import { WrappedStorySlide } from "@/components/wrapped/WrappedStorySlide";
import { WrappedLanding } from "@/components/wrapped/WrappedLanding";
import { WrappedThanksVideo, hasSeenWrappedThanks, markWrappedThanksSeen } from "@/components/wrapped/WrappedThanksVideo";
import { useFxCap } from "@/components/effects/DeviceFxProvider";
import { useAuth } from "@/lib/auth";
import { celebrate } from "@/lib/confetti";
import { cn } from "@/lib/cn";
import { page } from "@/lib/site";
import { getVinylMusicApi } from "@/lib/vinyl-music-bus";
import {
  isWrappedAudioMuted,
  nudgeWrappedMusic,
  playWrappedMotif,
  playWrappedWhoosh,
  setWrappedAudioMuted,
  startWrappedMusic,
  stopWrappedMusic,
  unlockWrappedAudio,
} from "@/lib/wrappedAudio";
import { moodForStoryKey, type WrappedMood } from "@/lib/wrappedMoods";
import { entranceFor } from "@/lib/wrappedEntrances";
import { isWrappedSeason, isWrappedYearlySeason } from "@/lib/site-effects";
import { loadStaffAccess } from "@/lib/staff";
import {
  completeWrapped,
  loadWrapped,
  wrappedPeriodLabel,
  type LoadWrappedOpts,
  type WrappedPayload,
} from "@/lib/wrapped";
import { prefetchWrappedShareCards } from "@/lib/wrappedShareCard";
import { buildStoryCards, type StoryCard } from "@/lib/wrappedStories";

const ease = [0.22, 1, 0.36, 1] as const;

type Field = { key: string; mood: WrappedMood; card: StoryCard; celebrate?: boolean };

function buildFields(stories: StoryCard[]): Field[] {
  return stories.map((s) => ({ key: s.key, mood: moodForStoryKey(s.key), card: s, celebrate: s.celebrate }));
}

export function WrappedBoard() {
  const { ready, token, login } = useAuth();
  const router = useRouter();
  const reduce = useReducedMotionSafe();
  const confettiRich = useFxCap("confettiRich");
  const [data, setData] = useState<WrappedPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState(1);
  const [shareOpen, setShareOpen] = useState(false);
  /* null = riepilogo finale; altrimenti la schermata da salvare come immagine */
  const [shareSlide, setShareSlide] = useState<{ card: StoryCard; index: number } | null>(null);
  const [immersive, setImmersive] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [soundOn, setSoundOn] = useState(() => !isWrappedAudioMuted());
  /* Default sempre annuale (come prima). Mensile solo dal toggle Anno/Mese. */
  const [periodOpts, setPeriodOpts] = useState<LoadWrappedOpts>({ period: "yearly" });
  /* video ringraziamento: bloccato solo alla prima visione completa */
  const [thanksUnlocked, setThanksUnlocked] = useState(() => (typeof window !== "undefined" ? hasSeenWrappedThanks() : false));
  const siteMusicWasOn = useRef(false);
  const completeSent = useRef(false);

  useEffect(() => {
    if (!ready) return;
    let alive = true;

    const kickHome = () => {
      if (!alive) return;
      setData(null);
      setLoading(false);
      setDisabled(true);
      setImmersive(false);
      setLaunching(false);
      router.replace(page("/"));
    };

    const run = async () => {
      /* Fuori stagione (né annuale né mensile): solo high staff. Override: vc_wrapped_force=1 */
      const inSeason = isWrappedSeason();
      if (!inSeason) {
        if (!token) {
          kickHome();
          return;
        }
        setLoading(true);
        const staff = await loadStaffAccess(token);
        if (!alive) return;
        if (!staff.ok || !staff.data.isHighStaff) {
          kickHome();
          return;
        }
      }

      if (!token) {
        setDisabled(false);
        setData(null);
        setLoading(false);
        setImmersive(false);
        setLaunching(false);
        return;
      }

      setDisabled(false);
      setLoading(true);
      setError(null);
      setImmersive(false);
      setLaunching(false);
      completeSent.current = false;
      const res = await loadWrapped(token, periodOpts);
      if (!alive) return;
      setLoading(false);
      if (res.status === "ok") {
        setData(res.data);
        setIndex(0);
        /* landing hero — lo slideshow parte solo con “Gira il vinile” */
        return;
      }
      if (res.status === "disabled") {
        kickHome();
        return;
      }
      if (res.status === "auth") return setError("Sessione scaduta: accedi di nuovo.");
      if (res.status === "forbidden") return setError("Devi essere nel server Discord Vinili.");
      setError(res.message || "Errore caricamento.");
    };

    void run();
    return () => {
      alive = false;
    };
  }, [ready, token, router, periodOpts]);

  const stories = useMemo(() => (data ? buildStoryCards(data) : []), [data]);
  const fields = useMemo(() => buildFields(stories), [stories]);
  const field = fields[index] || null;
  const last = Math.max(0, fields.length - 1);
  const onThanks = field?.key === "thanks";
  const thanksLocked = onThanks && !thanksUnlocked;

  const go = useCallback(
    (d: -1 | 1) => {
      setIndex((i) => {
        const cur = fields[i];
        /* prima visione del video: niente avanti né indietro */
        if (cur?.key === "thanks" && !thanksUnlocked) return i;
        const next = Math.min(last, Math.max(0, i + d));
        if (next === i) return i;
        setDir(d);
        return next;
      });
    },
    [last, fields, thanksUnlocked],
  );

  useEffect(() => {
    if (!immersive && !launching) return;
    const root = document.documentElement;
    const body = document.body;
    const prevRoot = root.style.overflow;
    const prevBody = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      root.style.overflow = prevRoot;
      body.style.overflow = prevBody;
    };
  }, [immersive, launching]);

  useEffect(() => {
    if (!immersive || !fields.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (thanksLocked) return;
        go(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (thanksLocked) return;
        go(-1);
      } else if (e.key === "Escape") {
        setImmersive(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, fields.length, immersive, thanksLocked]);

  useEffect(() => {
    if (immersive && field?.celebrate) celebrate(confettiRich);
  }, [field?.key, field?.celebrate, confettiRich, immersive]);

  /* Duck musica sito all’ingresso; motif a ogni slide. */
  useEffect(() => {
    if (!immersive) return;
    const api = getVinylMusicApi();
    siteMusicWasOn.current = Boolean(api?.on);
    if (api?.on) api.setPlaying(false);
    void unlockWrappedAudio().then(() => playWrappedWhoosh());
    /* la base in sottofondo (di solito è già partita al clic su «Gira il vinile») */
    startWrappedMusic();
    return () => {
      stopWrappedMusic();
      if (siteMusicWasOn.current) getVinylMusicApi()?.setPlaying(true);
    };
  }, [immersive]);

  useEffect(() => {
    if (!immersive || !field || !soundOn) return;
    /* sul video di ringraziamento niente motif: ha già l'audio suo */
    if (field.key === "thanks") return;
    void unlockWrappedAudio().then(() => playWrappedMotif(field.mood));
  }, [immersive, field?.key, soundOn, field]);

  /* se si rientra nel Rewind e il video è già stato visto, resta sbloccato */
  useEffect(() => {
    if (!immersive) return;
    if (hasSeenWrappedThanks()) setThanksUnlocked(true);
  }, [immersive]);

  /* prefetch del video di ringraziamento verso la fine della storia */
  useEffect(() => {
    if (!immersive || !fields.length) return;
    const thanksIdx = fields.findIndex((f) => f.key === "thanks");
    if (thanksIdx < 0 || index < thanksIdx - 2) return;
    const local = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.as = "video";
    link.href = local ? "/images/wrapped-ringraziamento.mp4?v=thanks-overlay2" : "https://cdn.viniliecaffe.it/images/wrapped-ringraziamento.mp4?v=thanks-overlay2";
    document.head.appendChild(link);
    return () => {
      link.remove();
    };
  }, [immersive, fields, index]);

  useEffect(() => {
    if (!data) return;
    prefetchWrappedShareCards(data);
  }, [data]);

  /* Ultima slide (share) = Wrapped finito → ruolo Discord solo sull’annuale. */
  useEffect(() => {
    if (!immersive || !token || !field || field.key !== "share") return;
    if (completeSent.current) return;
    completeSent.current = true;
    void completeWrapped(token, periodOpts);
  }, [immersive, field, token, periodOpts]);

  const openShare = useCallback(() => {
    if (!data) return;
    setShareSlide(null);
    setShareOpen(true);
  }, [data]);

  /* tasto in alto: sulla schermata finale il riepilogo, altrove la schermata che stai guardando */
  const openShareHere = useCallback(() => {
    if (!data || !field) return;
    if (field.key === "thanks") return;
    setShareSlide(field.key === "share" ? null : { card: field.card, index });
    setShareOpen(true);
  }, [data, field, index]);

  const onStagePointer = (e: MouseEvent<HTMLDivElement>) => {
    if (thanksLocked || shareOpen) return;
    nudgeWrappedMusic();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (x < rect.width * 0.28) go(-1);
    else go(1);
  };

  const onThanksEnded = useCallback(() => {
    setThanksUnlocked(true);
    setDir(1);
    setIndex((i) => Math.min(last, i + 1));
  }, [last]);

  const finishLaunch = useCallback(() => {
    setIndex(0);
    setDir(1);
    void unlockWrappedAudio();
    setImmersive(true);
    setLaunching(false);
  }, []);

  const toggleSound = useCallback((e: MouseEvent) => {
    e.stopPropagation();
    setSoundOn((prev) => {
      const next = !prev;
      setWrappedAudioMuted(!next);
      if (next) void unlockWrappedAudio().then(() => field && playWrappedMotif(field.mood));
      return next;
    });
  }, [field]);

  useEffect(() => {
    if (!launching || reduce) return;
    const t = window.setTimeout(finishLaunch, 1400);
    return () => window.clearTimeout(t);
  }, [launching, reduce, finishLaunch]);

  const startWrapped = () => {
    if (launching || immersive) return;
    /* dentro al clic: il browser lascia partire l'audio solo dopo un gesto */
    void unlockWrappedAudio();
    startWrappedMusic();
    if (reduce) {
      finishLaunch();
      return;
    }
    setLaunching(true);
  };

  if (disabled) {
    return null;
  }

  /* pagina d'ingresso: una sola, con titolo enorme, la tua busta e le copertine delle schede a ventaglio */
  if (!ready || (token && loading)) return <WrappedLanding mode="loading" />;
  if (!token) return <WrappedLanding mode="login" onAction={login} />;
  if (error || !data) return <WrappedLanding mode="error" message={error || undefined} onAction={() => window.location.reload()} />;

  if (!immersive) {
    const periodLabel = wrappedPeriodLabel(data);
    const monthly = data.period === "monthly";
    const canYearly = Boolean(data.available?.yearly) || isWrappedYearlySeason();
    const canMonthly = data.available?.monthly !== false;
    return (
      <>
        <WrappedLanding
          mode="ready"
          name={data.user.displayName}
          userId={data.user.id}
          avatarUrl={data.user.avatarUrl}
          periodLabel={periodLabel}
          monthly={monthly}
          launching={launching}
          onAction={startWrapped}
          periodSwitch={
            canYearly && canMonthly ? (
              <div className="inline-flex rounded-full bg-[#f3ecff]/10 p-1 ring-1 ring-[#f3ecff]/15" role="group" aria-label="Periodo Rewind">
                {([
                  ["yearly", "Anno"],
                  ["monthly", "Mese"],
                ] as const).map(([p, label]) => {
                  const on = (p === "monthly") === monthly;
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={launching || on}
                      onClick={() => setPeriodOpts({ period: p })}
                      className={on ? "rounded-full bg-[#f3ecff] px-4 py-1.5 text-xs font-bold text-[#10091f]" : "rounded-full px-4 py-1.5 text-xs font-semibold text-[#f3ecff]/70 transition hover:text-[#f3ecff]"}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : null
          }
        />

        <AnimatePresence>
          {launching ? (
            <motion.div
              key="wrapped-zoom"
              className="fixed inset-0 z-[95] flex items-center justify-center"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              aria-hidden
            >
              <motion.div
                className="absolute inset-0 bg-[#0b0617]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.45, delay: 0.2, ease }}
              />
              <motion.div
                className="relative size-36 sm:size-44 will-change-transform"
                initial={{ scale: 1, rotate: 0 }}
                animate={{ scale: 28, rotate: 720 }}
                transition={{ duration: 1.15, ease: [0.33, 0.1, 0.25, 1], delay: 0.12 }}
                style={{ transformOrigin: "50% 50%" }}
              >
                <VinylRecord className="size-full" />
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </>
    );
  }

  if (!field) return null;

  const ink = field.mood.ink;
  const iconBtn = "inline-flex size-10 items-center justify-center rounded-full backdrop-blur-sm transition hover:scale-105";
  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col"
      style={{ background: field.mood.paper, color: ink }}
      role="dialog"
      aria-modal="true"
      aria-label="Vinili Rewind"
    >
      <AnimatePresence mode="sync">
        <motion.div
          key={`bg-${field.key}`}
          className="absolute inset-0"
          initial={reduce ? { opacity: 0 } : { clipPath: dir > 0 ? "circle(0% at 100% 50%)" : "circle(0% at 0% 50%)" }}
          animate={reduce ? { opacity: 1 } : { clipPath: dir > 0 ? "circle(150% at 100% 50%)" : "circle(150% at 0% 50%)" }}
          exit={{ opacity: 1 }}
          transition={{ duration: reduce ? 0.15 : 0.7, ease }}
        >
          <WrappedSlideDecor mood={field.mood} celebrate={field.celebrate} />
        </motion.div>
      </AnimatePresence>

      {/* tacche in alto: una per scheda */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex gap-1 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        {fields.map((f, i) => (
          <div key={f.key} className="h-1 flex-1 overflow-hidden rounded-full" style={{ background: `${ink}26` }}>
            <motion.div
              className="h-full rounded-full"
              style={{ background: ink }}
              initial={false}
              animate={{ width: i <= index ? "100%" : "0%" }}
              transition={{ duration: reduce ? 0 : 0.45, ease }}
            />
          </div>
        ))}
      </div>

      <div className="absolute inset-x-3 top-[max(1.4rem,env(safe-area-inset-top))] z-30 flex items-center justify-between gap-2">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.25em]" style={{ opacity: 0.7 }}>
          Vinili Rewind · {wrappedPeriodLabel(data)}
        </p>
        <div className="flex gap-1.5">
          <button type="button" onClick={toggleSound} className={iconBtn} style={{ background: `${ink}1a` }} aria-label={soundOn ? "Disattiva suoni" : "Attiva suoni"}>
            {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
          {field.key !== "thanks" ? (
            <button type="button" onClick={openShareHere} className={iconBtn} style={{ background: `${ink}1a` }} aria-label={field.key === "share" ? "Condividi" : "Salva questa schermata come immagine"}>
              <Share2 className="size-4" />
            </button>
          ) : null}
          <button type="button" onClick={() => setImmersive(false)} className={iconBtn} style={{ background: `${ink}1a` }} aria-label="Chiudi">
            <X className="size-4" />
          </button>
        </div>
      </div>

      <div
        className={cn("relative z-10 flex min-h-0 flex-1 select-none flex-col", thanksLocked ? "cursor-default" : "cursor-pointer")}
        onClick={onStagePointer}
      >
        <div
          className={cn(
            "flex flex-1 flex-col px-6 sm:px-14",
            field.key === "share" ? "overflow-y-auto pb-14 pt-24" : field.key === "thanks" ? "justify-center px-4 pb-6 pt-16 sm:px-10" : "justify-end pb-14 pt-24 sm:justify-center",
          )}
        >
          <AnimatePresence mode="wait" custom={dir}>
            <motion.div
              key={field.key}
              custom={dir}
              /* ogni schermata entra a modo suo (wrappedEntrances) */
              initial={entranceFor(field.key, reduce).initial}
              animate={entranceFor(field.key, reduce).animate}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: dir * -30, transition: { duration: 0.25, ease } }}
              transition={entranceFor(field.key, reduce).transition}
              style={{ transformPerspective: 1100 }}
              className={cn(
                "mx-auto w-full",
                field.key === "share" && "my-auto max-w-4xl text-center",
                field.key === "thanks" ? "max-w-5xl" : field.key !== "share" && "max-w-4xl",
              )}
            >
              {field.key === "share" ? (
                <WrappedRecap
                  data={data}
                  cards={stories}
                  accent={field.mood.accent}
                  onShare={openShare}
                  onReplay={() => {
                    setDir(-1);
                    setIndex(0);
                  }}
                />
              ) : field.key === "thanks" ? (
                <WrappedThanksVideo
                  locked={thanksLocked}
                  muted={!soundOn}
                  onUnlock={() => {
                    markWrappedThanksSeen();
                    setThanksUnlocked(true);
                  }}
                  onEnded={onThanksEnded}
                  onSkip={() => go(1)}
                />
              ) : (
                <WrappedStorySlide card={field.card} mood={field.mood} data={data} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        {index === 0 ? (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.6 }}
            transition={{ delay: 1.6 }}
            className="pointer-events-none absolute bottom-[max(1.6rem,calc(env(safe-area-inset-bottom)+0.6rem))] left-5 text-left text-xs font-semibold uppercase tracking-[0.2em] sm:inset-x-0 sm:bottom-5 sm:text-center"
          >
            Tocca per andare avanti →
          </motion.p>
        ) : null}
        {field.key !== "share" && field.key !== "thanks" ? (
          <motion.button
            key={`snap-${field.key}`}
            type="button"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduce ? 0 : 0.9, duration: 0.4, ease }}
            onClick={(e) => {
              e.stopPropagation();
              openShareHere();
            }}
            className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-30 inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-xs font-bold uppercase tracking-[0.14em] backdrop-blur-md transition hover:scale-105 active:scale-[0.97] sm:right-6"
            style={{ background: ink, color: field.mood.paper, boxShadow: `0 10px 34px -10px ${field.mood.accent}, 0 0 0 1px ${ink}33` }}
            aria-label="Salva questa schermata come immagine"
          >
            <Camera className="size-4" aria-hidden />
            {/* da telefono la parola corta, per non coprire «Tocca per andare avanti» */}
            <span className="sm:hidden">Salva</span>
            <span className="hidden sm:inline">Salva schermata</span>
          </motion.button>
        ) : null}
      </div>

      {data ? <WrappedShareSheet
          /* una finestra nuova per ogni schermata: niente immagini della scheda prima mentre prepara la nuova */
          key={shareSlide ? `slide-${shareSlide.index}` : "recap"}
          open={shareOpen}
          data={data}
          slide={shareSlide}
          onClose={() => setShareOpen(false)}
        /> : null}
    </div>
  );
}
