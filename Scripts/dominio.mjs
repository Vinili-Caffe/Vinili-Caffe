/**
 * Interruttore del dominio: porta tutti gli indirizzi di sito, bot e app da un dominio all'altro.
 *
 *   node Scripts/dominio.mjs vecchio            → tutto su viniliecaffe.it (finché vinili.xyz non è pronto)
 *   node Scripts/dominio.mjs nuovo              → tutto su vinili.xyz (a DNS/OAuth/CF pronti)
 *   node Scripts/dominio.mjs stato              → dice su che dominio è il codice adesso
 *   aggiungi --prova per vedere cosa cambierebbe senza scrivere niente
 *
 * Cambia solo gli indirizzi (vinili.xyz, www., api., cdn., beta., la mail noreply@…, il dominio dei cookie .vinili.xyz),
 * non i nomi: «Vinili», discord.gg/vinili, i social vinili.ds, paypal.me/vinilishop restano come sono.
 * Le espressioni che riconoscono entrambi i domini (es. stato del profilo, link interni dell'app) non vengono toccate.
 *
 * Prima del «nuovo» (checklist manuale):
 *   1. Zona Cloudflare vinili.xyz + DNS (www, apex, api, cdn, beta)
 *   2. Custom domain su Pages + worker API/CDN
 *   3. Discord Developer Portal: redirect OAuth https://vinili.xyz/ e https://www.vinili.xyz/
 *   4. .env VPS (VC_SITE_URL, WEBSITE_PUBLIC_*, CORS, CDN, cookie domain) — lo script aggiorna anche i .env locali
 *   5. Pubblica redirect vecchio→nuovo: wrangler -c Scripts/cloudflare/wrangler.vecchio-dominio.toml
 *   6. node Scripts/dominio.mjs nuovo → ripubblica sito + bot + (se serve) app desktop
 *
 * Dopo il cambio va ripubblicato tutto: sito, bot (API) e, se serve, l'app desktop.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2];
const dry = process.argv.includes("--prova");
const NEW = "vinili.xyz", OLD = "viniliecaffe.it";

const SKIP_DIRS = new Set(["node_modules", ".next", "out", ".cache", ".wrangler", "archivio", "build", "target", ".git", "Video", "seo", "dist", "dist-store"]);
const EXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".html", ".css", ".md", ".rs", ".toml", ".yml", ".yaml", ".desktop", ".conf", ".sh", ".txt", ".xml", ".webmanifest", ".example", ".csv", ".ps1"]);
/* file che devono restare come sono: il rinvio dal vecchio dominio e le vecchie misure del sito */
const SKIP_FILES = [
  /[\\/]Scripts[\\/]dominio\.mjs$/,
  /[\\/]Scripts[\\/]cloudflare[\\/](vecchio-dominio-worker\.mjs|wrangler\.vecchio-dominio\.toml)$/,
  /* l'app installata deve accettare sempre entrambi i domini (così il cambio non richiede una versione nuova) */
  /[\\/]DesktopTauri[\\/]src-tauri[\\/]capabilities[\\/]default\.json$/,
  /[\\/]WebSite[\\/]scripts[\\/](_[a-z0-9-]*-out\.json|gecko-[^\\/]*|chromium-[^\\/]*)$/i,
  /package-lock\.json$/,
  /[\\/]\.gitignore$/,
];

function isEnvFile(name) {
  return name === ".env" || name.startsWith(".env.");
}

/* trova "vinili.xyz" (o il vecchio) come indirizzo: niente lettere attaccate prima (salvo "\n" dei testi) né dopo */
function swap(text, from, to) {
  const esc = from.replace(/\./g, "\\.");
  const re = new RegExp(`((?:www|api|cdn|beta)\\.)?${esc}(?![\\w-])`, "g");
  let n = 0;
  const out = text.replace(re, (m, sub, offset, all) => {
    const prev = all[offset - 1] || "";
    if (/[\w-]/.test(prev) && !(prev === "n" && all[offset - 2] === "\\")) return m; // parte di un'altra parola
    if (prev === "\\") return m; // dentro un'espressione regolare (vinili\.xyz non arriva qui, ma per sicurezza)
    n++;
    return (sub || "") + to;
  });
  return [out, n];
}

function walk(dir, fn) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p, fn); continue; }
    const env = isEnvFile(e.name);
    if (!env && !EXT.has(path.extname(e.name).toLowerCase()) && !["LICENSE", "COPYRIGHT"].includes(e.name)) continue;
    if (SKIP_FILES.some((r) => r.test(p))) continue;
    fn(p);
  }
}

if (mode === "stato") {
  let nNew = 0, nOld = 0;
  walk(ROOT, (p) => { const t = fs.readFileSync(p, "utf8"); nNew += swap(t, NEW, "x")[1]; nOld += swap(t, OLD, "x")[1]; });
  console.log(`indirizzi su ${NEW}: ${nNew} · su ${OLD}: ${nOld}`);
  console.log(nNew && !nOld ? `→ il codice è sul dominio NUOVO (${NEW})` : nOld && !nNew ? `→ il codice è sul dominio VECCHIO (${OLD})` : "→ misto: rilancia «vecchio» o «nuovo»");
  process.exit(0);
}
if (mode !== "vecchio" && mode !== "nuovo") {
  console.log("uso: node Scripts/dominio.mjs vecchio|nuovo|stato [--prova]");
  process.exit(1);
}
const [from, to] = mode === "vecchio" ? [NEW, OLD] : [OLD, NEW];
let files = 0, hits = 0;
walk(ROOT, (p) => {
  const t = fs.readFileSync(p, "utf8");
  const [out, n] = swap(t, from, to);
  if (!n) return;
  files++; hits += n;
  if (dry) console.log(String(n).padStart(4), path.relative(ROOT, p));
  else fs.writeFileSync(p, out, "utf8");
});
console.log(`${dry ? "(prova) " : ""}${from} → ${to}: ${hits} indirizzi in ${files} file`);
