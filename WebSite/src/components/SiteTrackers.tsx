"use client";

import { useEffect } from "react";
import { useSitePathname } from "@/lib/locale-path";
import { hasAnalyticsConsent, loadAdSenseIfConsented, loadClarityIfConsented } from "@/lib/cookie-consent";

/**
 * Clarity + AdSense su tutte le pagine (insieme a Google Analytics / Vercel).
 * Si attivano solo con consenso cookie.
 */
export function SiteTrackers() {
  const pathname = useSitePathname();

  useEffect(() => {
    if (!hasAnalyticsConsent()) return;
    loadClarityIfConsented();
    loadAdSenseIfConsented();
  }, [pathname]);

  return null;
}
