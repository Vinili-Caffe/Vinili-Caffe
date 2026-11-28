import type { MetadataRoute } from "next";
import { REACT_PAGES, SITE_ORIGIN } from "@/lib/site";

export const dynamic = "force-static";

/* pagine con noindex o senza contenuto proprio: fuori dalla sitemap (Google le segnalava come
   «inviate ma escluse dal noindex»). seoAutopilot 2026-11-28 */
const NOINDEX = new Set([
  "/user/",
  "/profilo/",
  "/wrapped/",
  "/albero/",
  "/propositi/",
  "/music-quiz/",
  "/music-quiz/crea/",
  "/music-quiz/pack/",
  "/music-quiz/party/",
  "/quiz/numeri/gioca/",
  "/puzzle/",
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
]);

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [...REACT_PAGES]
    .filter((p) => !NOINDEX.has(p) && !p.includes("accesso-richiesto") && !p.startsWith("/dashboard") && !p.startsWith("/staff") && !p.startsWith("/evento"))
    .map((path) => ({
      url: `${SITE_ORIGIN}${path}`,
      lastModified: now,
      changeFrequency: path === "/" ? "daily" : "weekly",
      priority: path === "/" ? 1 : 0.7,
    }));
}
