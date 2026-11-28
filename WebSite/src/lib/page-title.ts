/** Titoli browser / OG come sul sito vecchio. */

/** Nome server normale (og:title / <title>) — il wordmark UI resta in maiuscolo via CSS. */
export const SITE_TITLE_BRAND = "Vinili & Caffè • Italia • Social • Gaming";

/** Separatore storico (U+01C0 LATIN LETTER DENTAL CLICK), non la pipe ASCII. */
export const SITE_TITLE_SEP = " ǀ ";

/** Nome corto in coda ai titoli delle pagine (seoAutopilot 2026-11-29: prima la pagina, poi il marchio,
 *  così su Google il nome della pagina non resta tagliato). */
export const SITE_TITLE_SHORT = "Vinili & Caffè";

/** Home: marchio e cosa trova chi cerca. */
export const SITE_TITLE_HOME = `${SITE_TITLE_SHORT}${SITE_TITLE_SEP}Server Discord italiano: musica, giochi ed eventi`;

/** Template Next.js metadata: `Pagina ǀ Vinili & Caffè` */
export const SITE_TITLE_TEMPLATE = `%s${SITE_TITLE_SEP}${SITE_TITLE_SHORT}`;

export function pageTitle(page: string): string {
  const p = String(page || "").trim();
  if (!p) return SITE_TITLE_HOME;
  return `${p}${SITE_TITLE_SEP}${SITE_TITLE_SHORT}`;
}
