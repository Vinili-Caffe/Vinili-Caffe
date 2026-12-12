import { reportSiteEvent } from "./site-report";
import { reportHardReload } from "./nav-probe";

/** Dopo un deploy i chunk vecchi 404ano: serve hard reload, NON unregister del SW (uccide le push iOS). */

export const STALE_CHUNK =
  /ChunkLoadError|Failed to load chunk|Loading chunk [\w.-]+ failed|Importing a module script failed|error loading dynamically imported module|Refused to apply style from .*MIME type|MIME type \('text\/html'\) is not a supported stylesheet|_next\/static\/chunks\/.+\.(?:css|js)/i;

const STALE_RELOAD_KEY = "vc_stale_chunk_reload_at";

/** Cache del SW da non toccare (offline + pending click notifica iOS). */
const KEEP_CACHES = new Set(["vc-offline-v4", "vc-offline-v3", "vc-notif-pending-v1"]);

export function isStaleChunkMessage(text: string) {
  return STALE_CHUNK.test(String(text || ""));
}

/** Una volta al minuto: evita loop se il problema non è un chunk stale. */
export function canAutoRecoverStaleChunk(cooldownMs = 60_000) {
  try {
    const last = Number(sessionStorage.getItem(STALE_RELOAD_KEY) || 0);
    if (Date.now() - last < cooldownMs) return false;
    sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
  } catch {
    /* senza sessionStorage si tenta comunque */
  }
  return true;
}

/**
 * Bust navigazione + pulizia cache HTML/asset.
 * Mai unregister del service worker: su iOS perde la push subscription.
 */
export async function hardReload(path?: string, reason = "sconosciuto") {
  reportHardReload(reason, { path: path ?? location.pathname });
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !KEEP_CACHES.has(k)).map((k) => caches.delete(k).catch(() => false)));
    }
  } catch {
    /* ignore */
  }
  const raw = path ?? `${location.pathname}${location.search}`;
  try {
    const u = new URL(raw, location.origin);
    u.searchParams.set("_vc", String(Date.now()));
    location.replace(`${u.pathname}${u.search}${location.hash || ""}`);
  } catch {
    location.reload();
  }
}

export function recoverFromStaleChunk(message: string) {
  if (!isStaleChunkMessage(message)) return;
  if (!canAutoRecoverStaleChunk()) return;
  /* nel log del sito: ricarica dopo un deploy (pezzi del sito vecchi non più online) */
  reportSiteEvent("stale-reload", String(message).slice(0, 200));
  void hardReload(undefined, "pezzi del sito vecchi");
}

/** link/script asset falliti (CSS 404 → HTML → MIME error in console). */
export function recoverFromAssetLoadFailure(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return;
  const tag = el.tagName.toUpperCase();
  if (tag !== "LINK" && tag !== "SCRIPT") return;
  const href =
    tag === "LINK"
      ? String((el as HTMLLinkElement).href || "")
      : String((el as HTMLScriptElement).src || "");
  if (!href.includes("/_next/static/")) return;
  if (!canAutoRecoverStaleChunk()) return;
  void hardReload(undefined, `file del sito non caricato: ${href.split("/").pop()}`);
}

/**
 * iOS PWA dopo background lungo: a volte resta il DOM senza fogli stile
 * (link.sheet null / nessun CSS Next). Soft-check, non durante il primo paint.
 */
export function isCssShellBroken() {
  try {
    if (document.readyState !== "complete") return false;
    /* le variabili del tema ci sono → la grafica è applicata. Un foglio di una pagina nuova ancora
       in caricamento (link.sheet vuoto per un attimo) non deve far ricaricare tutto. */
    const themed = String(getComputedStyle(document.documentElement).getPropertyValue("--color-espresso") || "").trim();
    if (themed) return false;
    const links = [...document.querySelectorAll('link[rel="stylesheet"]')].filter((node) => {
      const href = String((node as HTMLLinkElement).href || "");
      return href.includes("/_next/static/") || href.includes("/_next/static/css/");
    }) as HTMLLinkElement[];
    if (!links.length) {
      /* App Next di solito ha almeno un CSS; se manca dopo complete → rotto */
      return Boolean(document.getElementById("__next") || document.querySelector("main"));
    }
    return links.some((l) => !l.disabled && !l.sheet);
  } catch {
    return false;
  }
}

/** bfcache / freeze iOS: reload duro preservando stash notifica (KEEP_CACHES). */
export function recoverPwaShellIfBroken(reason: "bfcache" | "css" | "resume" = "css") {
  /* Prima il ritorno dalla cache del browser (Indietro/Avanti, app riaperta) ricaricava SEMPRE la pagina:
     era una delle ricariche «da sola». Ora si ricarica solo se la grafica è davvero persa. */
  if (!isCssShellBroken()) return false;
  if (!canAutoRecoverStaleChunk(45_000)) return false;
  void hardReload(undefined, `grafica persa (${reason})`);
  return true;
}
