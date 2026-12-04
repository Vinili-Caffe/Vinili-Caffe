// Copyright (c) 2024–2026 Vinili & Caffè. Tutti i diritti riservati.
// Traffico vero del sito degli ultimi 15 giorni → site-analytics.json,
// letto dal riquadro «Quanta gente ti vede» in /sponsor/ (via api.viniliecaffe.it).
// 1) Vercel Web Analytics: conta tutti, senza cookie (pagine viste e visitatori, niente sessioni).
// 2) Se Vercel non risponde: Google Analytics (solo chi accetta i cookie, ma con le sessioni).
// Gira dal cron di refresh-live-stats-extra.sh ogni 5 minuti, ma chiede i dati al massimo
// una volta l'ora. Niente dipendenze: API REST e firma del token Google con crypto di Node.
// Se nessuno risponde il file vecchio resta com'è (mai numeri finti o a zero).
import crypto from "crypto";
import fs from "fs";
import path from "path";

const PROPERTY = String(process.env.GA4_PROPERTY_ID || "534917560").trim();
const SA_FILE = String(process.env.GA4_SERVICE_ACCOUNT_JSON || "/opt/bot/secrets/ga4-service-account.json").trim();
const VERCEL_TOKEN_FILE = String(process.env.VERCEL_ANALYTICS_TOKEN_FILE || "/opt/bot/secrets/vercel-analytics-token").trim();
const VERCEL_PROJECT = String(process.env.VERCEL_PROJECT_ID || "prj_n5ARHRIHpB49fowqTCQqkyaNeYjk").trim();
const VERCEL_TEAM = String(process.env.VERCEL_TEAM_ID || "team_r5Prlef0GPFvEx2L9aJ9AjZw").trim();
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
    return (j.source === "vercel" || (j.source === "ga4" && !fs.existsSync(VERCEL_TOKEN_FILE))) && j.periodDays === DAYS && Number.isFinite(age) && age >= 0 && age < MIN_AGE_MS;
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

/** Pagine viste e visitatori unici del periodo, solo produzione. */
async function fromVercel(since, until) {
  const token = fs.readFileSync(VERCEL_TOKEN_FILE, "utf8").trim();
  if (!token) throw new Error("token Vercel vuoto");
  const q = new URLSearchParams({ projectId: VERCEL_PROJECT, teamId: VERCEL_TEAM, since: String(since.getTime()), until: String(until.getTime()) });
  const r = await fetch(`https://api.vercel.com/v1/query/web-analytics/visits/count?${q}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Vercel ${r.status}: ${j?.error?.code || ""} ${j?.error?.message || ""}`.trim());
  const pageViews = Number(j?.data?.pageviews);
  const visitors = Number(j?.data?.visitors);
  if (!Number.isFinite(pageViews) || !Number.isFinite(visitors) || pageViews <= 0) throw new Error("Vercel: risposta senza numeri");
  return { pageViews, visitors };
}

/** Mezzanotte (ora di Roma) di `daysAgo` giorni fa. */
function romeMidnight(daysAgo) {
  const day = isoDay(new Date(Date.now() - daysAgo * 86_400_000));
  const guess = new Date(`${day}T00:00:00Z`);
  const offsetMs = guess.getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Rome" }) + " UTC").getTime();
  return new Date(guess.getTime() + offsetMs);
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

  if (fs.existsSync(VERCEL_TOKEN_FILE)) {
    try {
      const { pageViews, visitors } = await fromVercel(romeMidnight(DAYS - 1), now);
      writeAll({
        ...base,
        source: "vercel",
        pageViews,
        users: visitors,
        sessions: null,
        pagesPerSession: Math.round((pageViews / Math.max(1, visitors)) * 100) / 100,
      });
      console.log(LOG, `OK Vercel pagine=${pageViews} visitatori=${visitors}`);
      return;
    } catch (err) {
      console.error(LOG, "Vercel non risponde, provo Google:", err?.message || err);
    }
  }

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
