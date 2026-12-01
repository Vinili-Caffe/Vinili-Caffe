"use client";

import { SeasonLiveNavDot, SeasonLiveNavTag, type SeasonNavTone } from "@/components/SeasonLiveNav";
import { cn } from "@/lib/cn";

export type NavActivityBadgeInfo = {
  tone: SeasonNavTone;
  /** Se presente → tag testuale (es. «Nuova settimana»), altrimenti solo «!». */
  label?: string;
} | null;

/** Badge attività nav: tag con testo oppure puntino «!». */
export function NavActivityBadge({
  badge,
  className,
}: {
  badge: NavActivityBadgeInfo;
  className?: string;
}) {
  if (!badge) return null;
  if (badge.label) {
    return <SeasonLiveNavTag className={cn("ml-auto shrink-0", className)} label={badge.label} tone={badge.tone} />;
  }
  return <SeasonLiveNavDot className={cn("ml-auto shrink-0", className)} tone={badge.tone} />;
}
