"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe";
import { ChevronLeft, ChevronRight, RotateCcw, Share2 } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { VinylRecord } from "@/components/VinylRecord";
import { fmt, wrappedPeriodLabel, type WrappedPayload } from "@/lib/wrapped";
import { moodForStoryKey } from "@/lib/wrappedMoods";
import type { StoryCard } from "@/lib/wrappedStories";

const ease = [0.22, 1, 0.36, 1] as const;

/**
 * Ultima scheda del Wrapped: il retro della copertina.
 * Scaletta lunga → due facciate da sfogliare (Lato A / Lato B), pulsanti sempre sotto.
 */
export function WrappedRecap({
  data,
  cards,
  accent,
  onShare,
  onReplay,
}: {
  data: WrappedPayload;
  cards: StoryCard[];
  accent: string;
  onShare: () => void;
  onReplay: () => void;
}) {
  const still = useReducedMotionSafe();
  const a = data.allTime;
  const role = cards.find((c) => c.key === "role");
  const pills: { label: string; strong?: boolean }[] = [
    { label: `Livello ${fmt(a.level)}` },
    { label: `#${fmt(a.allTimeRank)} in classifica` },
    ...(a.betterThanPct > 0 ? [{ label: `Top ${Math.max(1, 100 - a.betterThanPct)}% del server`, strong: true }] : []),
  ];

  const { pageA, pageB, twoPages } = useMemo(() => {
    const tracks = cards.filter((c) => c.key !== "hello" && c.key !== "share" && c.key !== "role" && c.key !== "thanks" && c.stat);
    if (tracks.length <= 5) {
      return { pageA: tracks, pageB: [] as StoryCard[], twoPages: false };
    }
    const mid = Math.ceil(tracks.length / 2);
    return {
      pageA: tracks.slice(0, mid),
      pageB: tracks.slice(mid),
      twoPages: true,
    };
  }, [cards]);

  const [page, setPage] = useState(0);
  const [flipDir, setFlipDir] = useState(1);
  const onPageA = !twoPages || page === 0;
  const visible = onPageA ? pageA : pageB;
  const startNum = onPageA ? 1 : pageA.length + 1;

  function go(next: number) {
    if (!twoPages) return;
    const clamped = next < 0 ? 0 : next > 1 ? 1 : next;
    if (clamped === page) return;
    setFlipDir(clamped > page ? 1 : -1);
    setPage(clamped);
  }

  return (
    <div
      className="mx-auto flex w-full max-w-xl cursor-default flex-col text-left"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="relative min-h-0 overflow-hidden">
        <AnimatePresence mode="wait" custom={flipDir} initial={false}>
          <motion.div
            key={onPageA ? "lato-a" : "lato-b"}
            custom={flipDir}
            initial={
              still
                ? { opacity: 0 }
                : { opacity: 0, rotateY: flipDir * -48, x: flipDir * 36, transformPerspective: 1200 }
            }
            animate={still ? { opacity: 1 } : { opacity: 1, rotateY: 0, x: 0, transformPerspective: 1200 }}
            exit={
              still
                ? { opacity: 0 }
                : { opacity: 0, rotateY: flipDir * 36, x: flipDir * -28, transformPerspective: 1200, transition: { duration: 0.28, ease } }
            }
            transition={{ duration: still ? 0.2 : 0.42, ease }}
            style={{ transformOrigin: flipDir >= 0 ? "left center" : "right center" }}
            className="w-full"
          >
            {onPageA ? (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease }}
                className="relative overflow-hidden rounded-[1.75rem] bg-[#f3ecff]/[0.06] p-5 ring-1 ring-[#b7a3e6]/25 backdrop-blur-md sm:p-6"
              >
                <motion.div
                  className="pointer-events-none absolute -right-16 -top-16 size-48 opacity-60 sm:-right-12 sm:-top-12 sm:size-56"
                  animate={still ? undefined : { rotate: 360 }}
                  transition={{ duration: 18, ease: "linear", repeat: Infinity }}
                  aria-hidden
                >
                  <VinylRecord className="size-full" />
                </motion.div>
                <div className="relative flex items-center gap-4">
                  <span className="shrink-0 rounded-full p-[3px]" style={{ background: accent }}>
                    <Avatar userId={data.user.id} src={data.user.avatarUrl || undefined} name={data.user.displayName} className="size-16 sm:size-20" noPresence />
                  </span>
                  <div className="min-w-0 pr-16 sm:pr-24">
                    <p className="text-[0.65rem] font-semibold uppercase tracking-[0.24em]" style={{ color: accent }}>
                      Vinili Rewind · {wrappedPeriodLabel(data)}
                    </p>
                    <p className="mt-1 truncate font-display text-3xl font-semibold leading-tight text-[#f3ecff] sm:text-4xl">{data.user.displayName}</p>
                    <p className="mt-0.5 truncate text-sm text-[#f3ecff]/70">{role ? role.title : data.archetype.label}</p>
                  </div>
                </div>

                <div className="relative mt-4 flex flex-wrap gap-2">
                  {pills.map((p, i) => (
                    <motion.span
                      key={p.label}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.15 + i * 0.07, duration: 0.4, ease }}
                      className={
                        p.strong
                          ? "inline-flex rounded-full px-3 py-1 text-xs font-semibold text-[#140b28]"
                          : "inline-flex rounded-full bg-black/25 px-3 py-1 text-xs font-semibold text-[#f3ecff] ring-1 ring-[#f3ecff]/15"
                      }
                      style={p.strong ? { background: accent } : undefined}
                    >
                      {p.label}
                    </motion.span>
                  ))}
                </div>
              </motion.div>
            ) : null}

            {visible.length ? (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: onPageA ? 0.12 : 0.05, duration: 0.45, ease }}
                className={`${onPageA ? "mt-3" : ""} rounded-[1.75rem] bg-black/25 p-4 ring-1 ring-[#f3ecff]/10 sm:p-5`}
              >
                <div className="flex items-end justify-between gap-3 px-1">
                  <p className="text-[0.65rem] font-semibold uppercase tracking-[0.24em] text-[#b7a3e6]/80">
                    {twoPages ? (onPageA ? "Lato A · la scaletta" : "Lato B · il resto") : "Lato B · la tua scaletta"}
                  </p>
                  {twoPages ? (
                    <p className="font-mono text-[0.65rem] tabular-nums text-[#f3ecff]/35">
                      {onPageA ? "01" : "02"} / 02
                    </p>
                  ) : null}
                </div>
                <ol className="mt-2">
                  {visible.map((t, i) => {
                    const tone = moodForStoryKey(t.key).accent;
                    const n = startNum + i;
                    return (
                      <motion.li
                        key={t.key}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.12 + i * 0.05, duration: 0.35, ease }}
                        className="flex items-center gap-3 border-b border-dashed border-[#f3ecff]/10 px-1 py-2.5 last:border-b-0"
                      >
                        <span className="w-6 shrink-0 font-mono text-xs text-[#f3ecff]/35 lining-nums">{String(n).padStart(2, "0")}</span>
                        <span className="size-2 shrink-0 rounded-full" style={{ background: tone }} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[#f3ecff]">{t.title === t.stat ? t.kicker : t.title}</span>
                          {t.title === t.stat ? null : (
                            <span className="block truncate text-[0.7rem] uppercase tracking-[0.14em] text-[#f3ecff]/40">{t.kicker}</span>
                          )}
                        </span>
                        <span className="shrink-0 text-right font-display text-lg font-semibold lining-nums" style={{ color: tone }}>
                          {t.stat}
                        </span>
                      </motion.li>
                    );
                  })}
                </ol>
              </motion.div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>

      {twoPages ? (
        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => go(page - 1)}
            disabled={onPageA}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#f3ecff]/10 px-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#f3ecff] ring-1 ring-[#f3ecff]/12 transition enabled:hover:bg-[#f3ecff]/15 disabled:opacity-30"
            aria-label="Pagina precedente"
          >
            <ChevronLeft className="size-4" aria-hidden /> Indietro
          </button>
          <div className="flex items-center gap-2" aria-hidden>
            <span className={`size-1.5 rounded-full transition ${onPageA ? "scale-125" : "opacity-35"}`} style={{ background: accent }} />
            <span className={`size-1.5 rounded-full transition ${!onPageA ? "scale-125" : "opacity-35"}`} style={{ background: accent }} />
          </div>
          <button
            type="button"
            onClick={() => go(page + 1)}
            disabled={!onPageA}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#140b28] transition enabled:hover:brightness-105 disabled:bg-[#f3ecff]/10 disabled:text-[#f3ecff] disabled:opacity-30 disabled:ring-1 disabled:ring-[#f3ecff]/12"
            style={!onPageA ? undefined : { background: accent }}
            aria-label="Pagina successiva"
          >
            Sfoglia <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      ) : null}

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.28, duration: 0.4, ease }}
        className="mt-4 flex flex-wrap items-center justify-center gap-2"
      >
        <button
          type="button"
          onClick={onShare}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold text-[#140b28] shadow-[0_12px_40px_-12px_rgba(95, 230, 255,0.55)] transition hover:brightness-105 active:scale-[0.98]"
          style={{ background: accent }}
        >
          <Share2 className="size-4" aria-hidden /> {data.period === "monthly" ? "Condividi il tuo mese" : "Condividi il tuo anno"}
        </button>
        <button
          type="button"
          onClick={onReplay}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#f3ecff]/10 px-5 text-sm font-semibold text-[#f3ecff] ring-1 ring-[#f3ecff]/15 transition hover:bg-[#f3ecff]/15"
        >
          <RotateCcw className="size-4" aria-hidden /> Rigira il disco
        </button>
      </motion.div>
    </div>
  );
}
