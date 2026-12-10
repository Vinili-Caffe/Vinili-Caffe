#!/usr/bin/env node
/**
 * Genera edge config Cloudflare Pages da sito-nginx.json:
 *   out/_redirects  — redirect SEO + rewrite i18n + proxy API (200)
 *   out/_headers    — cache / sicurezza
 *
 *   node scripts/pages-edge.mjs
 *   node scripts/pages-edge.mjs --dir out
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITO = fileURLToPath(new URL("..", import.meta.url));
const cfg = JSON.parse(readFileSync(join(SITO, "sito-nginx.json"), "utf8"));
const dirArg = process.argv.includes("--dir")
  ? process.argv[process.argv.indexOf("--dir") + 1]
  : "out";
const OUT = join(SITO, dirArg);
const API = "https://api.viniliecaffe.it";

/** path-to-regexp-ish → sintassi _redirects (splat / :name). null = non supportato. */
function toPagesSource(source) {
  let s = String(source || "");
  if (/\([^)]+\|/.test(s)) return null; /* gruppi (it|en|…) */
  s = s.replace(/:([A-Za-z_]\w*)\([^)]*\)/g, ":$1");
  s = s.replace(/\/:([A-Za-z_]\w*)\*/g, "/*");
  s = s.replace(/:([A-Za-z_]\w*)\*/g, "*");
  s = s.replace(/\/\(\.\*\)$/g, "/*");
  s = s.replace(/\(\.\*\)/g, "*");
  return s;
}

function toPagesDest(dest) {
  let d = String(dest || "");
  d = d.replace(/:([A-Za-z_]\w*)\*/g, ":splat");
  d = d.replace(/\/\$1/g, "/:splat");
  d = d.replace(/\$1/g, ":splat");
  d = d.replace(/\/index\.html$/i, "/");
  d = d.replace(/^index\.html$/i, "/");
  return d;
}

function linesRedirects() {
  const out = [
    "# Generato da WebSite/scripts/pages-edge.mjs — non modificare a mano.",
    "# Proxy API / asset dinamici (same-origin → niente CORS sul browser).",
    `/webhooks/* ${API}/webhooks/:splat 200`,
    `/v1/* ${API}/v1/:splat 200`,
    `/status-kuma/* ${API}/status-kuma/:splat 200`,
    `/js/i18n/locales/* ${API}/js/i18n/locales/:splat 200`,
    `/live-stats-extra.json ${API}/live-stats-extra.json 200`,
    `/discord-invite.json ${API}/discord-invite.json 200`,
    `/site-analytics.json ${API}/site-analytics.json 200`,
    `/images/og-server-icon.gif ${API}/webhooks/site-guild-icon?size=512 200`,
    "",
    "# Redirect permanenti",
  ];

  for (const r of cfg.redirects ?? []) {
    const src = toPagesSource(r.source);
    if (!src) continue;
    out.push(`${src} ${toPagesDest(r.destination)} ${r.permanent ? "301" : "302"}`);
  }

  /* Le pagine con la lingua davanti (/it/…, /en/who-we-are/…) le gestisce functions/_middleware.js con la mappa
     scritta qui sotto (functions/_lingue.js). Prima erano regole 200 in _redirects: Pages scartava quelle col
     gruppo (it|en|…) e ignorava le «dinamiche» oltre le 100 → molte pagine e dati di navigazione in 404. */
  out.push("", "# Lingua nell'indirizzo: vedi functions/_middleware.js");
  let skipped = 0;
  for (const r of cfg.rewrites ?? []) {
    if (/^https?:/i.test(r.destination)) continue;
    if (/^\/(:lang\(|(it|en|es|fr|de|pt|ru|zh|ja|ko|ar|nl|pl|tr|hi|id|uk|vi|ro|sv)(\/|$))/.test(r.source)) continue;
    const src = toPagesSource(r.source);
    if (!src) {
      skipped++;
      continue;
    }
    out.push(`${src} ${toPagesDest(r.destination)} 200`);
  }
  if (skipped) out.push(`# skipped_pattern_rules ${skipped}`);
  return { text: `${out.join("\n")}\n`, skipped };
}

/** Mappa per la funzione delle lingue: per ogni lingua, nome tradotto → percorso italiano (dai rewrite di sito-nginx.json). */
function linguaModule() {
  const LINGUE = ["it", "en", "es", "fr", "de", "pt", "ru", "zh", "ja", "ko", "ar", "nl", "pl", "tr", "hi", "id", "uk", "vi", "ro", "sv"];
  const map = {};
  for (const r of cfg.rewrites ?? []) {
    const m = /^\/([a-z]{2})(\/[^:]+?)\/:file$/.exec(String(r.source || ""));
    const d = /^(\/[^:]+?)\/:file$/.exec(String(r.destination || ""));
    if (!m || !d || !LINGUE.includes(m[1])) continue;
    (map[m[1]] ||= {})[m[2]] = d[1];
  }
  /* prima i prefissi più lunghi (es. /dashboard/profile/abbonamento prima di /dashboard/profile) */
  const sorted = Object.fromEntries(
    Object.entries(map).map(([l, o]) => [l, Object.entries(o).sort((a, b) => b[0].length - a[0].length)]),
  );
  const tutte = cfg.headers?.find((h) => String(h.source || "").includes("(?!vetrina") || h.source === "/*");
  const csp = tutte?.headers?.find((x) => x.key === "Content-Security-Policy")?.value || "";
  const coop = tutte?.headers?.find((x) => x.key === "Cross-Origin-Opener-Policy")?.value || "";
  return [
    "// Generato da WebSite/scripts/pages-edge.mjs — non modificare a mano.",
    `export const LINGUE = ${JSON.stringify(LINGUE)};`,
    `export const TRADUZIONI = ${JSON.stringify(sorted)};`,
    `export const SICUREZZA = ${JSON.stringify({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Strict-Transport-Security": "max-age=63072000",
      ...(csp ? { "Content-Security-Policy": csp } : {}),
      ...(coop ? { "Cross-Origin-Opener-Policy": coop } : {}),
    })};`,
    "",
  ].join("\n");
}

function linesHeaders() {
  const out = [
    "# Generato da WebSite/scripts/pages-edge.mjs — non modificare a mano.",
    "/*",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Strict-Transport-Security: max-age=63072000",
    "",
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/sw.js",
    "  Cache-Control: no-cache",
    "",
    "/manifest.webmanifest",
    "  Cache-Control: no-cache",
    "",
  ];

  /* CSP principale da sito-nginx.json se presente */
  const tutte = cfg.headers?.find((h) => String(h.source || "").includes("(?!vetrina") || h.source === "/*");
  const csp = tutte?.headers?.find((x) => x.key === "Content-Security-Policy")?.value;
  const coop = tutte?.headers?.find((x) => x.key === "Cross-Origin-Opener-Policy")?.value;
  if (csp || coop) {
    /* già in /* block: aggiungi sotto */
    const idx = out.indexOf("  Strict-Transport-Security: max-age=63072000");
    if (csp) out.splice(idx + 1, 0, `  Content-Security-Policy: ${csp}`);
    if (coop) out.splice(idx + 1, 0, `  Cross-Origin-Opener-Policy: ${coop}`);
  }
  return out.join("\n");
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
const { text, skipped } = linesRedirects();
writeFileSync(join(OUT, "_redirects"), text);
writeFileSync(join(OUT, "_headers"), linesHeaders());
writeFileSync(join(SITO, "functions", "_lingue.js"), linguaModule());
/* _routes.json deve stare nella cartella pubblicata: la funzione parte solo per API e indirizzi con la lingua
   (non per ogni immagine o pagina: il piano gratuito conta le chiamate alle funzioni) */
writeFileSync(join(OUT, "_routes.json"), readFileSync(join(SITO, "functions", "_routes.json"), "utf8"));
const n = text.split(/\n/).filter((l) => l && !l.startsWith("#")).length;
console.log(`pages-edge: ${join(OUT, "_redirects")} (${n} regole, skipped ${skipped})`);
console.log(`pages-edge: ${join(OUT, "_headers")}`);
if (n > 2000) {
  console.warn(`Attenzione: ${n} regole _redirects (limite Pages Free ≈ 2100).`);
}
