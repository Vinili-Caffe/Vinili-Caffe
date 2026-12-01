"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useI18n } from "@/lib/i18n";
import { enableSeasonForces, subscribeSeasonForces } from "@/lib/site-effects";

/** rosso = max (in corso), arancione = medio (novità), verde = ok (attività) */
const TONES = { live: "#e24a3b", mid: "#e59a3c", new: "#3fbf7f" } as const;
export type SeasonNavTone = keyof typeof TONES;

/**
 * Dopo hydration: abilita override localStorage stagione e ricalcola badge.
 * (Primo paint deve restare uguale all’SSR — niente #418.)
 */
export function useNavSeasonTick() {
  const [tick, setTick] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    enableSeasonForces();
    setReady(true);
    const bump = () => setTick((n) => n + 1);
    const unsub = subscribeSeasonForces(bump);
    bump();
    const id = window.setInterval(bump, 60_000);
    return () => {
      unsub();
      window.clearInterval(id);
    };
  }, []);

  return { tick, ready };
}

/** Un solo tono: live > mid > new. */
export function pickSeasonNavTone(flags: { live?: boolean; mid?: boolean; activity?: boolean }): SeasonNavTone | null {
  if (flags.live) return "live";
  if (flags.mid) return "mid";
  if (flags.activity) return "new";
  return null;
}

/** Bollino «in corso» / novità accanto ai link. */
export function SeasonLiveNavTag({
  className,
  label,
  tone = "live",
}: {
  className?: string;
  label?: string;
  tone?: SeasonNavTone;
}) {
  const { t } = useI18n();
  const text = label || (tone === "mid" || tone === "new" ? t("nav.new") : t("nav.inProgress"));
  const ACCENT = TONES[tone];
  return (
    <span
      title={text}
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[0.55rem] font-bold uppercase leading-4 tracking-[0.14em] ring-1",
        className,
      )}
      style={{
        color: ACCENT,
        backgroundColor: `${ACCENT}22`,
        boxShadow: `inset 0 0 0 1px ${ACCENT}66`,
      }}
    >
      {text}
    </span>
  );
}

/** Punto esclamativo (un tono alla volta sul trigger). */
export function SeasonLiveNavDot({ className, tone = "live" }: { className?: string; tone?: SeasonNavTone }) {
  const { t } = useI18n();
  const ACCENT = TONES[tone];
  const title = tone === "live" ? t("nav.inProgress") : t("nav.new");
  return (
    <span
      aria-hidden
      title={title}
      className={cn(
        "relative inline-flex size-3.5 shrink-0 items-center justify-center rounded-full text-[0.65rem] font-black leading-none",
        className,
      )}
      style={{
        color: ACCENT,
        backgroundColor: `${ACCENT}22`,
        boxShadow: `inset 0 0 0 1px ${ACCENT}66`,
      }}
    >
      <span className="absolute inset-0 rounded-full opacity-50 motion-safe:animate-ping [animation-iteration-count:4]" style={{ backgroundColor: `${ACCENT}55` }} />
      <span className="relative" aria-hidden>
        !
      </span>
    </span>
  );
}
