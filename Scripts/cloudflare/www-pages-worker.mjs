/**
 * Worker su www / apex:
 *  - forza sempre https://www.vinili.xyz (niente HTTP “Non sicuro”)
 *  - path API/dinamici → origin VPS (fetch(request) bypassa il Worker, niente loop)
 *  - resto → Cloudflare Pages (viniliecaffe-sito.pages.dev)
 */
const PAGES = "https://viniliecaffe-sito.pages.dev";
const CANONICAL_HOST = "www.vinili.xyz";

const API_PREFIXES = ["/webhooks/", "/v1/", "/status-kuma/", "/js/i18n/locales/", "/_seratafilm_files/"];
const API_EXACT = new Set([
  "/live-stats-extra.json",
  "/discord-invite.json",
  "/site-analytics.json",
  "/images/og-server-icon.gif",
]);

function toOrigin(pathname) {
  if (API_EXACT.has(pathname)) return true;
  return API_PREFIXES.some((p) => pathname === p.slice(0, -1) || pathname.startsWith(p));
}

function canonicalRedirect(requestUrl) {
  const url = new URL(requestUrl);
  const needsHttps = url.protocol !== "https:";
  const needsWww = url.hostname !== CANONICAL_HOST;
  if (!needsHttps && !needsWww) return null;
  url.protocol = "https:";
  url.hostname = CANONICAL_HOST;
  url.port = "";
  return Response.redirect(url.toString(), 301);
}

export default {
  async fetch(request) {
    const forced = canonicalRedirect(request.url);
    if (forced) return forced;

    const url = new URL(request.url);

    if (toOrigin(url.pathname)) {
      return fetch(request);
    }

    const target = new URL(url.pathname + url.search, PAGES);
    const headers = new Headers(request.headers);
    headers.set("host", "viniliecaffe-sito.pages.dev");
    const init = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      init.duplex = "half";
    }

    const res = await fetch(target, init);
    const out = new Headers(res.headers);
    /* HSTS anche sulle risposte Pages (oltre al setting di zona) */
    out.set("strict-transport-security", "max-age=31536000; includeSubDomains; preload");
    const loc = out.get("location");
    if (loc) {
      try {
        const u = new URL(loc, PAGES);
        if (u.hostname.endsWith("pages.dev")) {
          u.protocol = "https:";
          u.hostname = CANONICAL_HOST;
          out.set("location", u.toString());
        }
      } catch {}
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  },
};
