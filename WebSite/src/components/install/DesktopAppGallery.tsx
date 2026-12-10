"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BookOpen, Gamepad2, Home, StickyNote } from "lucide-react";
import { cn } from "@/lib/cn";

/** Schermate dell'app per computer (da DesktopTauri/store-immagini, ridotte in public/app/schermate). */
const SHOTS = [
  { id: "home", label: "Home", icon: Home, src: "/app/schermate/home.webp", text: "Il giradischi, la community e la musica sempre accesa nel mini lettore." },
  { id: "wiki", label: "Wiki", icon: BookOpen, src: "/app/schermate/wiki.webp", text: "Tutti i comandi dei bot: tocchi e si copiano da soli." },
  { id: "giochi", label: "Giochi", icon: Gamepad2, src: "/app/schermate/giochi.webp", text: "Music Quiz, Number Quiz e i giochi del giorno, anche senza accesso." },
  { id: "bacheca", label: "Bacheca", icon: StickyNote, src: "/app/schermate/bacheca.webp", text: "Quote, repost, clip e skull della community, appesi al muro." },
] as const;

const ROTATE_MS = 5000;

export function DesktopAppGallery() {
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (paused || reduce) return;
    const t = setTimeout(() => setIdx((i) => (i + 1) % SHOTS.length), ROTATE_MS);
    return () => clearTimeout(t);
  }, [idx, paused, reduce]);

  const shot = SHOTS[idx];

  return (
    <figure
      className="relative mt-7"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {/* bagliore dietro la finestra */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-[radial-gradient(60%_60%_at_50%_45%,rgba(226,85,255,0.35),rgba(95,230,255,0.12)_55%,transparent_75%)] blur-2xl"
      />

      {/* finestra dell'app */}
      <div className="relative overflow-hidden rounded-2xl bg-[#0b0617] shadow-[0_30px_80px_-30px_rgba(226,85,255,0.55)] ring-1 ring-sand/20">
        <div className="flex items-center gap-2 border-b border-sand/10 bg-crema/[0.04] px-3 py-2">
          <span className="size-2.5 rounded-full bg-crema/20" />
          <span className="size-2.5 rounded-full bg-crema/20" />
          <span className="size-2.5 rounded-full bg-crema/20" />
          <span className="ml-2 text-[0.7rem] font-semibold tracking-wide text-crema/55">Vinili</span>
        </div>
        <div className="relative aspect-[16/9]">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.img
              key={shot.id}
              src={shot.src}
              alt={`App Vinili per computer: ${shot.label}`}
              width={1280}
              height={720}
              loading={idx === 0 ? "eager" : "lazy"}
              decoding="async"
              className="absolute inset-0 size-full object-cover"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 1.04, filter: "blur(6px)" }}
              animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.985, filter: "blur(4px)" }}
              transition={{ duration: reduce ? 0.2 : 0.7, ease: [0.22, 1, 0.36, 1] }}
            />
          </AnimatePresence>
          {/* barra di avanzamento della rotazione */}
          {!reduce && (
            <motion.span
              key={`bar-${shot.id}-${paused ? "p" : "r"}`}
              aria-hidden
              className="absolute bottom-0 left-0 h-0.5 bg-gradient-to-r from-caramel to-ember shadow-[0_0_10px_rgba(226,85,255,0.8)]"
              initial={{ width: "0%" }}
              animate={{ width: paused ? "0%" : "100%" }}
              transition={{ duration: paused ? 0 : ROTATE_MS / 1000, ease: "linear" }}
            />
          )}
        </div>
      </div>

      {/* schede */}
      <div className="relative mt-4 flex flex-wrap justify-center gap-2" role="tablist" aria-label="Schermate dell'app">
        {SHOTS.map((s, i) => {
          const Icon = s.icon;
          const on = i === idx;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setIdx(i)}
              className={cn(
                "relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
                on ? "text-crema" : "text-crema/55 ring-1 ring-sand/15 hover:text-crema hover:ring-sand/30",
              )}
            >
              {on && (
                <motion.span
                  layoutId="app-gallery-tab"
                  className="absolute inset-0 rounded-full bg-gradient-to-r from-caramel/30 to-ember/25 ring-1 ring-caramel/50 shadow-[0_0_16px_-4px_rgba(226,85,255,0.7)]"
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                />
              )}
              <Icon className="relative size-3.5" aria-hidden />
              <span className="relative">{s.label}</span>
            </button>
          );
        })}
      </div>
      <AnimatePresence mode="wait">
        <motion.figcaption
          key={shot.id}
          className="relative mt-3 text-center text-sm text-crema/65"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.25 }}
        >
          {shot.text}
        </motion.figcaption>
      </AnimatePresence>
    </figure>
  );
}
