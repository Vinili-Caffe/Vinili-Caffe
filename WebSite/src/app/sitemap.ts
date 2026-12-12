import type { MetadataRoute } from "next";
import { isNoindexPath } from "@/lib/noindex-paths";
import { REACT_PAGES, SITE_ORIGIN } from "@/lib/site";
import slugsJson from "@/lib/i18n/slugs.json";

export const dynamic = "force-static";

/* stesse lingue e stessi nomi tradotti di lib/locale-path.ts (che è solo lato browser, qui non si può importare) */
const LINGUE = ["it", "en", "es", "fr", "de", "pt", "ru", "zh", "ja", "ko", "ar", "nl", "pl", "tr", "hi", "id", "uk", "vi", "ro", "sv"] as const;
const SLUGS = (slugsJson as { segmenti: Record<string, Record<string, string>> }).segmenti;

/** /chi-siamo/ in inglese → /en/who-we-are/ (come i link del sito) */
function inLingua(path: string, lang: string): string {
  if (lang === "it") return path;
  const segs = path.split("/").filter(Boolean).map((s) => SLUGS[s]?.[lang] || s);
  const loc = segs.length ? `/${segs.join("/")}/` : "/";
  /* nome tradotto uguale a un'altra pagina italiana: il sito tiene quello italiano */
  const finale = loc !== path && REACT_PAGES.has(loc) ? path : loc;
  return `/${lang}${finale === "/" ? "/" : finale}`;
}

/**
 * Ogni pagina pubblica in italiano (indirizzo senza lingua) e nelle altre 19 lingue, con l'elenco delle versioni
 * tradotte: così Google trova anche /en/…, /de/… e sa che sono la stessa pagina in un'altra lingua.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const out: MetadataRoute.Sitemap = [];
  for (const path of REACT_PAGES) {
    if (isNoindexPath(path)) continue;
    const languages: Record<string, string> = { "x-default": `${SITE_ORIGIN}${path}` };
    for (const l of LINGUE) languages[l] = `${SITE_ORIGIN}${l === "it" ? path : inLingua(path, l)}`;
    const base = {
      lastModified: now,
      changeFrequency: (path === "/" ? "daily" : "weekly") as "daily" | "weekly",
      alternates: { languages },
    };
    out.push({ url: `${SITE_ORIGIN}${path}`, priority: path === "/" ? 1 : 0.7, ...base });
    for (const l of LINGUE) {
      if (l === "it") continue;
      out.push({ url: languages[l], priority: path === "/" ? 0.8 : 0.5, ...base });
    }
  }
  return out;
}
