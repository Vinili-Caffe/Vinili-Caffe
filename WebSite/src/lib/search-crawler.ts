/**
 * User-agent dei crawler di ricerca (client).
 * Usato per non montare video decorativi / player YT di sottofondo:
 * altrimenti Search Console li tratta come video da indicizzare
 * («non su pagina di visualizzazione» / «niente miniatura»).
 */
export function isSearchCrawlerClient(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = String(navigator.userAgent || "");
  if (!ua) return false;
  return /googlebot|google-inspectiontool|storebot-google|apis-google|adsbot-google|mediapartners-google|bingbot|bingpreview|slurp|duckduckbot|baiduspider|yandex(bot|images)|facebookexternalhit|twitterbot|linkedinbot|embedly|quora link preview|showyoubot|outbrain|pinterest\/|pinterestbot|applebot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider/i.test(
    ua,
  );
}
