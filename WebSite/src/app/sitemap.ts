import type { MetadataRoute } from "next";
import { REACT_PAGES, SITE_ORIGIN } from "@/lib/site";

export const dynamic = "force-static";

/* /user/ senza ?id= è vuota (il profilo vero è /user/?id=…): fuori dalla sitemap. seoAutopilot 2026-11-29 */
const NOINDEX = new Set([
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
  /* AdSense: niente pagine che chi non ha fatto l'accesso (o fuori stagione) vede vuote o «in arrivo»:
     il revisore le apre e le conta come «contenuti di scarso valore» */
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

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [...REACT_PAGES]
    .filter((p) => !NOINDEX.has(p) && !p.includes("accesso-richiesto") && !p.startsWith("/dashboard") && !p.startsWith("/staff"))
    .map((path) => ({
      url: `${SITE_ORIGIN}${path}`,
      lastModified: now,
      changeFrequency: path === "/" ? "daily" : "weekly",
      priority: path === "/" ? 1 : 0.7,
    }));
}
