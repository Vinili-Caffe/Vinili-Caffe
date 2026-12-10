"use client";

/**
 * Google Analytics: nessuno script finché non c’è consenso.
 * Dopo «Accetta», `loadGtagIfConsented` inietta gtag.js (come Clarity/AdSense).
 * Se il consenso c’è già al boot, lo carica subito.
 */
import { useEffect } from "react";
import { hasAnalyticsConsent, loadGtagIfConsented } from "@/lib/cookie-consent";

export function GoogleAnalytics() {
  useEffect(() => {
    if (hasAnalyticsConsent()) loadGtagIfConsented();
  }, []);
  return null;
}
