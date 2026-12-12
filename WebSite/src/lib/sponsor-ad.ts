// Pop-up "Sito web" (prodotto Sponsor), in tutte le pagine. Arriva dal bot: la sponsor «Pop-up sul sito» attiva
// (/webhooks/site-sponsor-ad). Quando scade il bot la toglie e il banner sparisce da solo.

import { apiUrl } from "./api";

export type SponsorAdConfig = {
  enabled?: boolean;
  id?: string;
  title?: string;
  badge?: string;
  description?: string;
  buttonUrl?: string;
  buttonLabel?: string;
  imageUrl?: string;
  startAt?: string;
  until?: string;
  startMs?: number;
  untilMs?: number;
};

/** Niente sponsor fissa nel codice: si parte vuoti e si chiede al bot. */
export const SPONSOR_AD_BOOT = `window.__VC_SITE_SPONSOR_AD=null;`;

let loading: Promise<void> | null = null;

/** Chiede al bot la sponsor attiva (una volta per pagina) e avvisa il banner. */
export function loadLiveSponsorAd() {
  if (typeof window === "undefined") return Promise.resolve();
  loading ??= fetch(apiUrl("/webhooks/site-sponsor-ad"), { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      window.__VC_SITE_SPONSOR_AD = j?.ad && typeof j.ad === "object" ? (j.ad as SponsorAdConfig) : null;
      window.dispatchEvent(new Event("vc-sponsor-ad"));
    })
    .catch(() => {});
  return loading;
}

export const SPONSOR_DISMISS_KEY = "vc_site_sponsor_dismiss_v1";

function parseMs(value: unknown, endOfDay: boolean) {
  const d = String(value || "").trim();
  if (!d) return NaN;
  const cleaned = d.replace(/T(\d{2}):(\d{2}):(\d{2}):(\d{2})$/, "T$1:$2:$3");
  if (cleaned.indexOf("T") < 0 && endOfDay) return new Date(`${cleaned}T23:59:59.999`).getTime();
  if (cleaned.indexOf("T") < 0) return new Date(`${cleaned}T00:00:00`).getTime();
  return new Date(cleaned).getTime();
}

export function readSponsorAd(): SponsorAdConfig | null {
  if (typeof window !== "undefined" && window.__VC_SITE_SPONSOR_AD && typeof window.__VC_SITE_SPONSOR_AD === "object") {
    return window.__VC_SITE_SPONSOR_AD;
  }
  return null;
}

/** true solo se enabled e l'istante è dentro start/until. */
export function sponsorAdLive(cfg: SponsorAdConfig | null, now = Date.now()) {
  if (!cfg || cfg.enabled !== true) return false;
  let startMs = Number(cfg.startMs);
  let untilMs = Number(cfg.untilMs);
  if (!Number.isFinite(startMs)) startMs = parseMs(cfg.startAt, false);
  if (!Number.isFinite(untilMs)) untilMs = parseMs(cfg.until, true);
  if (Number.isFinite(startMs) && now < startMs) return false;
  if (Number.isFinite(untilMs) && now > untilMs) return false;
  return true;
}

export function sponsorHref(raw: unknown) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    return u.href;
  } catch {
    return "";
  }
}

declare global {
  interface Window {
    __VC_SITE_SPONSOR_AD?: SponsorAdConfig | null;
  }
}
