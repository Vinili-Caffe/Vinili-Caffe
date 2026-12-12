"use client";

import type { ReactNode } from "react";
import { NavActivityBadge, type NavActivityBadgeInfo } from "@/components/NavActivityBadge";
import { SeasonLiveNavTag } from "@/components/SeasonLiveNav";
import { useI18n } from "@/lib/i18n";
import { wrappedSeasonStartMs } from "@/lib/site-effects";
import { navLinkSeasonLive } from "@/lib/nav-season";
import {
  navLinkOpenBadge,
  type NavLink,
  type NavOpenBadgeTracks,
} from "@/lib/site";
import { PromoNavTag, isPromoHref } from "@/components/promo/Promo";

/** «In corso»: il Rewind si spegne dopo averlo aperto in questa stagione (anche da altri dispositivi). */
export function seasonLiveUnseen(l: NavLink, seenAt: (href?: string | null) => number) {
  if (!navLinkSeasonLive(l)) return false;
  if (l.gate === "wrapped") return seenAt(l.href) < wrappedSeasonStartMs();
  return true;
}

export type NavChromeBadgeKind = "live" | "open" | "fresh" | "activity" | "promo" | null;

export function resolveNavChromeBadge(opts: {
  link: NavLink;
  locked?: boolean;
  seasonReady?: boolean;
  seenAt: (href?: string | null) => number;
  hasVisited: (href?: string | null) => boolean;
  badgeFor: (href?: string | null) => NavActivityBadgeInfo;
  openBadgeTracks?: NavOpenBadgeTracks;
  /** In nav mobile il promo è un puntino a parte; in Explore/desktop può stare qui. */
  includePromo?: boolean;
}): { kind: NavChromeBadgeKind; activity: NavActivityBadgeInfo } {
  const {
    link: l,
    locked = false,
    seasonReady = true,
    seenAt,
    hasVisited,
    badgeFor,
    openBadgeTracks = null,
    includePromo = true,
  } = opts;
  if (locked) return { kind: null, activity: null };

  const live = seasonReady && seasonLiveUnseen(l, seenAt);
  if (live) return { kind: "live", activity: null };

  const openBadge = navLinkOpenBadge(l, openBadgeTracks);
  if (openBadge) return { kind: "open", activity: null };

  const fresh = Boolean(l.isNew) && !hasVisited(l.href);
  if (fresh) return { kind: "fresh", activity: null };

  const activity = badgeFor(l.href);
  if (activity) return { kind: "activity", activity };

  if (includePromo && isPromoHref(l.href)) return { kind: "promo", activity: null };

  return { kind: null, activity: null };
}

/** Stesso bollino della navbar (home Explore, menu, ecc.). */
export function NavChromeBadge({
  kind,
  activity,
  className,
  promo,
}: {
  kind: NavChromeBadgeKind;
  activity?: NavActivityBadgeInfo;
  className?: string;
  promo?: ReactNode;
}) {
  const { t } = useI18n();
  if (kind === "live") return <SeasonLiveNavTag className={className} />;
  if (kind === "open") return <SeasonLiveNavTag className={className} label={t("nav.open")} tone="live" />;
  if (kind === "fresh") return <SeasonLiveNavTag className={className} label={t("nav.new")} tone="mid" />;
  if (kind === "activity") return <NavActivityBadge badge={activity || null} className={className} />;
  if (kind === "promo") return promo ?? <PromoNavTag className={className} />;
  return null;
}
