/**
 * Worker su www / apex:
 *  - path API/dinamici → origin VPS (fetch(request) bypassa il Worker, niente loop)
 *  - resto → Cloudflare Pages (viniliecaffe-sito.pages.dev)
 */
const PAGES = "https://viniliecaffe-sito.pages.dev";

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

export default {
  async fetch(request) {
    const url = new URL(request.url);

    /* apex → www (come nginx) */
    if (url.hostname === "viniliecaffe.it") {
      url.hostname = "www.viniliecaffe.it";
      return Response.redirect(url.toString(), 301);
    }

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
    const loc = out.get("location");
    if (loc) {
      try {
        const u = new URL(loc, PAGES);
        if (u.hostname.endsWith("pages.dev")) {
          u.protocol = url.protocol;
          u.hostname = url.hostname;
          out.set("location", u.toString());
        }
      } catch {}
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  },
};
