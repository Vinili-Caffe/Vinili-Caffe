// Copyright (c) 2024–2026 Vinili & Caffè. Tutti i diritti riservati.
// Traffico vero del sito degli ultimi 15 giorni → site-analytics.json,
// letto dal riquadro «Quanta gente ti vede» in /sponsor/ (via api.viniliecaffe.it).
// Fonte: Google Analytics 4 (solo chi accetta i cookie, con sessioni).
// Gira dal cron di refresh-live-stats-extra.sh ogni 5 minuti, ma chiede i dati al massimo
// una volta l'ora. Niente dipendenze: API REST e firma del token Google con crypto di Node.
// Se Google non risponde il file vecchio resta com'è (mai numeri finti o a zero).
import crypto from "crypto";
import fs from "fs";
import path from "path";

const PROPERTY = String(process.env.GA4_PROPERTY_ID || "534917560").trim();
const SA_FILE = String(process.env.GA4_SERVICE_ACCOUNT_JSON || "/opt/bot/secrets/ga4-service-account.json").trim();
const DAYS = 15;
const MIN_AGE_MS = 55 * 60 * 1000;
const OUT_NAME = "site-analytics.json";
const DEST_DIRS = ["/var/www/viniliecaffe", "/var/www/viniliecaffe-react", "/var/www/viniliecaffe-beta"];
const LOG = "[site-analytics]";

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

function isFresh() {
  if (process.env.FORCE === "1") return false;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(DEST_DIRS[0], OUT_NAME), "utf8"));
    const age = Date.now() - Date.parse(j.updatedAt);
    return j.source === "ga4" && j.periodDays === DAYS && Number.isFinite(age) && age >= 0 && age < MIN_AGE_MS;
  } catch {
    return false;
  }
}

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/analytics.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = b64url(crypto.createSign("RSA-SHA256").update(`${header}.${claim}`).sign(sa.private_key));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claim}.${signature}`,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`token Google rifiutato (${r.status} ${j.error || ""})`);
  return j.access_token;
}

async function runReport(token) {
  const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${PROPERTY}:runReport`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      dateRanges: [{ startDate: `${DAYS - 1}daysAgo`, endDate: "today" }],
      metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }, { name: "sessions" }],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`report Analytics ${r.status}: ${j?.error?.status || ""} ${j?.error?.message || ""}`.trim());
  const v = j?.rows?.[0]?.metricValues;
  if (!v) throw new Error("report Analytics vuoto");
  return v.map((m) => Number(m.value) || 0);
}

function isoDay(d) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(d);
}

function writeAll(payload) {
  const raw = JSON.stringify(payload) + "\n";
  for (const dir of DEST_DIRS) {
    if (!fs.existsSync(dir)) continue;
    const file = path.join(dir, OUT_NAME);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, raw, { mode: 0o644 });
    fs.renameSync(tmp, file);
    console.log(LOG, "scritto", file);
  }
}

async function main() {
  if (isFresh()) return;
  const now = new Date();
  const base = {
    ok: true,
    label: `Ultimi ${DAYS} giorni`,
    periodDays: DAYS,
    from: isoDay(new Date(now.getTime() - (DAYS - 1) * 86_400_000)),
    to: isoDay(now),
    updatedAt: now.toISOString(),
  };

  if (!fs.existsSync(SA_FILE)) {
    console.warn(LOG, "manca la chiave di Google Analytics:", SA_FILE);
    process.exitCode = 1;
    return;
  }
  const sa = JSON.parse(fs.readFileSync(SA_FILE, "utf8"));
  const [pageViews, users, sessions] = await runReport(await accessToken(sa));
  writeAll({
    ...base,
    source: "ga4",
    pageViews,
    users,
    sessions,
    pagesPerSession: Math.round((pageViews / Math.max(1, sessions)) * 100) / 100,
  });
  console.log(LOG, `OK Google pagine=${pageViews} utenti=${users} sessioni=${sessions}`);
}

main().catch((err) => {
  console.error(LOG, "errore:", err?.message || err);
  process.exitCode = 1;
});
