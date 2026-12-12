/* wordleQuadStatsSync1: statistiche Wordle ×4 sul profilo (stesse su telefono e PC).
   GET  /webhooks/site-wordle-quad/stats
   POST /webhooks/site-wordle-quad/stats { lang, stats }
   Unione: vince la cronologia con più partite (a parità, quella più recente). */
"use strict";

const { ActivityUserProfile } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const { resolveWebsiteGuildMember } = require("./siteRoleRequestApi") as typeof import("./siteRoleRequestApi");

const LANGS = new Set(["it", "en", "es", "fr", "de", "pt"]);
const DIST_LEN = 9;

function bearer(raw?) {
  const v = String(raw || "").trim();
  return v.toLowerCase().startsWith("bearer ") ? v.slice(7).trim() : v;
}

function int(v?, max = 100000) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
}

function clean(raw?) {
  const s = raw && typeof raw === "object" ? raw : {};
  const dist = Array.isArray(s.distribution) ? s.distribution.slice(0, DIST_LEN).map((n?) => int(n)) : [];
  while (dist.length < DIST_LEN) dist.push(0);
  const played = int(s.played);
  return {
    played,
    won: Math.min(int(s.won), played),
    currentStreak: Math.min(int(s.currentStreak), played),
    maxStreak: Math.min(int(s.maxStreak), played),
    distribution: dist,
    lastDay: String(s.lastDay || "").slice(0, 12),
    lastLang: LANGS.has(String(s.lastLang)) ? String(s.lastLang) : "",
  };
}

function better(a?, b?) {
  if (!b) return true;
  if (a.played !== b.played) return a.played > b.played;
  return String(a.lastDay) > String(b.lastDay);
}

async function auth(client?, req?, res?) {
  const token = bearer(req.headers.authorization);
  if (!token) {
    res.status(401).json({ ok: false, error: "missing_token" });
    return null;
  }
  const resolved = await resolveWebsiteGuildMember(client, token);
  if (!resolved.ok) {
    res.status(Number(resolved.status) || 401).json({ ok: false, error: resolved.error || "auth" });
    return null;
  }
  return resolved;
}

async function handleSiteWordleQuadStatsGet(client?, req?, res?) {
  try {
    const r = await auth(client, req, res);
    if (!r) return;
    const doc = await ActivityUserProfile.findOne({ guildId: String(r.guild?.id || ""), userId: r.userId })
      .select("profile.siteWordleQuadStats")
      .lean()
      .catch(() => null);
    const raw = doc?.profile?.siteWordleQuadStats || {};
    const stats: Record<string, any> = {};
    for (const l of LANGS) if (raw[l]) stats[l] = clean(raw[l]);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ ok: true, stats });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-wordle-quad stats get:", err);
    return res.status(500).json({ ok: false, error: "internal" });
  }
}

async function handleSiteWordleQuadStatsPost(client?, req?, res?) {
  try {
    const r = await auth(client, req, res);
    if (!r) return;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const lang = String(body.lang || "");
    if (!LANGS.has(lang)) return res.status(400).json({ ok: false, error: "bad_lang" });
    const incoming = clean(body.stats);
    const where = { guildId: String(r.guild?.id || ""), userId: r.userId };
    const doc = await ActivityUserProfile.findOne(where).select("profile.siteWordleQuadStats").lean().catch(() => null);
    const current = doc?.profile?.siteWordleQuadStats?.[lang] ? clean(doc.profile.siteWordleQuadStats[lang]) : null;
    if (!better(incoming, current)) return res.json({ ok: true, stats: current, kept: "server" });
    await ActivityUserProfile.updateOne(
      where,
      { $setOnInsert: where, $set: { [`profile.siteWordleQuadStats.${lang}`]: incoming } },
      { upsert: true },
    ).catch(() => null);
    return res.json({ ok: true, stats: incoming, kept: "client" });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-wordle-quad stats post:", err);
    return res.status(500).json({ ok: false, error: "internal" });
  }
}

export = { handleSiteWordleQuadStatsGet, handleSiteWordleQuadStatsPost };
