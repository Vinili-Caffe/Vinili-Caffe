/** Percorsi esclusi da sitemap e con robots noindex (thin / gated / app session). */
export const NOINDEX_PATHS = new Set([
  "/user/",
  "/dashboard/",
  "/staff/",
  "/confessionale/",
  "/notifications/",
  "/personalizza/",
  "/dati/",
  "/seratafilm/",
  "/seratafilm/grazie/",
  "/seratafilm/accesso-richiesto/",
  "/vetrina/mod/",
  "/vetrina/invia/",
  "/vetrina/le-mie/",
  "/vetrina/vota/",
  "/tickets/",
  "/appelli/",
  "/candidature/",
  "/profilo/",
  "/feedback/",
  "/propositi/",
  "/albero/",
  "/rewind/",
  "/music-quiz/crea/",
  "/music-quiz/pack/",
  "/music-quiz/party/",
  "/quiz/numeri/gioca/",
  "/vetrina/scheda/",
  "/puzzle/",
  "/evento/accademia/",
  "/evento/gara/",
  "/evento/miniera/",
]);

export function isNoindexPath(path: string): boolean {
  let p = String(path || "/").trim() || "/";
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1 && !p.endsWith("/")) p = `${p}/`;
  if (NOINDEX_PATHS.has(p)) return true;
  if (p.startsWith("/dashboard/") || p.startsWith("/staff/")) return true;
  if (p.includes("accesso-richiesto")) return true;
  return false;
}
