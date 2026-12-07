import { SITE_ORIGIN } from "./site";

/** Aggiorna <link rel="canonical"> in client (export statico: niente metadata per ?query). */
export function setClientCanonical(pathWithQuery: string) {
  if (typeof document === "undefined") return;
  const href = pathWithQuery.startsWith("http")
    ? pathWithQuery
    : `${SITE_ORIGIN}${pathWithQuery.startsWith("/") ? pathWithQuery : `/${pathWithQuery}`}`;
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = href;
}

/** Aggiorna <meta name="robots"> (es. soft-404 / pagine app con query). */
export function setClientRobots(content: string) {
  if (typeof document === "undefined") return;
  let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "robots";
    document.head.appendChild(meta);
  }
  meta.content = content;
}

export function setClientIndexable(index: boolean, follow = true) {
  setClientRobots(`${index ? "index" : "noindex"}, ${follow ? "follow" : "nofollow"}`);
}
