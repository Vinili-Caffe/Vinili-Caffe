const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { ActivityUserProfile } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const Ticket = require("../../../MultiGuild/tickets/data/guildFeatureBucketTicketModel");
const {
  resolveStaffProfileKind,
  resolveStaffPartnerPointsDisplay,
  PROFILE_PM_ONLY,
  PROFILE_BLOGGER_ONLY,
} = require("../../Staff/utils/staffProfilePanelRuntime") as typeof import("../../Staff/utils/staffProfilePanelRuntime");
const {
  resolvePartnerPointsShown,
  resolvePartnerTotalEarned,
} = require("../../Staff/utils/partnerPointsDisplayUtils") as typeof import("../../Staff/utils/partnerPointsDisplayUtils");
const {
  TOP_LIMIT,
  fetchSortedPartners,
  pickTopPartnerRowsInGuild,
} = require("../../Partner/runtime/partnerLeaderboardRuntime") as typeof import("../../Partner/runtime/partnerLeaderboardRuntime");
const { listPartnershipBlacklistGuilds } = require("../../Partner/services/partnershipBlacklistService") as typeof import("../../Partner/services/partnershipBlacklistService");
const {
  resolveSerataFilmAttendanceForWeek,
  serataFilmTicketFromDoc,
  setSerataFilmWillAttend,
  canEditSerataFilmAttendance,
  isSerataFilmEventWeek,
  SERATA_NO_SHOW_PENALTY_CREDITS,
} = require("../../Staff/utils/serataFilmAttendanceUtils") as typeof import("../../Staff/utils/serataFilmAttendanceUtils");
const {
  STAFF_HIGH_STAFF_ELIGIBLE_KEYS,
  memberHasAnyRoleKey,
} = require("../../Staff/utils/staffRoleHierarchy") as typeof import("../../Staff/utils/staffRoleHierarchy");
const { assertWebsiteStaffAccess, normalizeHeaderSecret } = require("./siteStaffAccessApi") as typeof import("./siteStaffAccessApi");
const { buildPmShopCatalogForWeb } = require("../../Partner/site/siteStaffPmShopApi") as typeof import("../../Partner/site/siteStaffPmShopApi");
const { memberIsPm } = require("./siteStaffRosterCache") as typeof import("./siteStaffRosterCache");
const { sendJsonWithEtag, weakEtagFromParts } = require("../../site/http/siteHttpEtag") as typeof import("../../site/http/siteHttpEtag");
const { resolveWebUserIdentitiesBatch } = require("../../site/http/siteWebUserIdentity") as typeof import("../../site/http/siteWebUserIdentity");
const { memberCanManagePartnerManagers } = require("../../../MultiGuild/tickets/discord/ticketPartnershipStaffRoles") as typeof import("../../../MultiGuild/tickets/discord/ticketPartnershipStaffRoles");

function memberIsHighStaff(member?) {
  return memberHasAnyRoleKey(member, STAFF_HIGH_STAFF_ELIGIBLE_KEYS);
}

async function handleSiteStaffPmHubGet(client?, req?, res?) {
  try {
    const accessToken = normalizeHeaderSecret(req.headers.authorization);
    const access = await assertWebsiteStaffAccess(client, accessToken, { req });
    if (!access.ok) {
      return res.status(access.status).json({
        ok: false,
        error: access.error,
        message: access.message,
      });
    }
    const guildId = String(IDs.guilds.main || "");
    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
      return res.status(503).json({ ok: false, error: "guild_unavailable", message: "Server non disponibile." });
    }
    const member = access.member;
    const isPm = memberIsPm(member);
    const isHighStaff = memberIsHighStaff(member);
    const canManagePm = memberCanManagePartnerManagers(member);
    const modeRaw = String(req.query?.lb || req.query?.mode || "totale").toLowerCase();
    const mode = modeRaw === "settimanale" || modeRaw === "weekly" ? "settimanale" : "totale";

    const doc = await ActivityUserProfile.findOne({ guildId, userId: String(member.id) })
      .select("staff")
      .lean()
      .catch(() => null);
    const staff = doc?.staff || {};

    const sortedAll = await fetchSortedPartners(guild, mode === "settimanale");
    const visible = await pickTopPartnerRowsInGuild(sortedAll, guild, TOP_LIMIT);
    const ids = visible.map((row?) => String(row.userId || "").trim()).filter(Boolean);
    const identities = await resolveWebUserIdentitiesBatch(client, guild, ids, {
      cap: TOP_LIMIT + 5,
      budgetMs: 3500,
    });
    const rows = [];
    for (let i = 0; i < visible.length; i += 1) {
      const row = visible[i];
      const uid = String(row.userId || "").trim();
      const id = identities.get(uid) || {
        userId: uid,
        displayName: "Utente",
        username: "",
        avatarUrl: "",
      };
      rows.push({
        rank: i + 1,
        userId: uid,
        displayName: id.displayName,
        username: id.username,
        avatarUrl: id.avatarUrl,
        score: Math.max(0, Math.floor(Number(row.score) || 0)),
      });
    }

    let blacklist = { count: 0, items: [] };
    if (isPm || canManagePm) {
      const items = await listPartnershipBlacklistGuilds(100).catch(() => []);
      blacklist = {
        count: items.length,
        items: (items || []).map((it?) => ({
          guildId: String(it.guildId || ""),
          guildName: String(it.guildName || it.name || "").trim() || null,
          invite: String(it.invite || "").trim() || null,
          iconUrl: String(it.iconUrl || "").trim() || null,
          note: String(it.note || "").trim() || null,
          addedBy: String(it.addedBy || "").trim() || null,
          addedAt: it.addedAt ? new Date(it.addedAt).toISOString() : null,
        })),
      };
    }

    const pointsSpendable = Math.max(0, Math.floor(Number(resolvePartnerPointsShown(staff) || 0)));
    res.setHeader("Cache-Control", "private, max-age=20");
    return res.status(200).json({
      ok: true,
      me: {
        isPm,
        isHighStaff,
        canManagePm,
        pointsEarned: Math.max(0, Math.floor(Number(resolvePartnerTotalEarned(staff) || resolveStaffPartnerPointsDisplay(staff) || 0))),
        pointsSpendable,
        partnerCount: Math.max(0, Math.floor(Number(staff.partnerCount || 0))),
        redeemSpend: Math.max(0, Math.floor(Number(staff.partnerRedeemSpend || 0))),
        shop: isPm ? buildPmShopCatalogForWeb(pointsSpendable) : null,
      },
      leaderboard: { mode, rows },
      blacklist,
    });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-staff-pm-hub:", err);
    return res.status(500).json({ ok: false, error: "internal", message: "Errore interno." });
  }
}

async function handleSiteStaffTicketsGet(client?, req?, res?) {
  try {
    const accessToken = normalizeHeaderSecret(req.headers.authorization);
    const access = await assertWebsiteStaffAccess(client, accessToken, { req });
    if (!access.ok) {
      return res.status(access.status).json({
        ok: false,
        error: access.error,
        message: access.message,
      });
    }
    const guildId = String(IDs.guilds.main || "");
    const mine = String(req.query?.mine || "") === "1";
    const unclaimed = String(req.query?.unclaimed || "") === "1";
    const filter: Record<string, any> = { guildId, open: true };
    if (mine) filter.claimedBy = String(access.member.id);
    if (unclaimed) {
      filter.$or = [{ claimedBy: null }, { claimedBy: "" }, { claimedBy: { $exists: false } }];
    }

    const rows = await Ticket.find(filter, {
      ticketNumber: 1,
      userId: 1,
      userTag: 1,
      channelId: 1,
      ticketType: 1,
      claimedBy: 1,
      createdAt: 1,
      panelId: 1,
      descriptionSubmitted: 1,
    })
      .limit(200)
      .lean()
      .catch(() => []);

    const sorted = (Array.isArray(rows) ? rows : []).slice().sort((a?, b?) => {
      const ta = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
      return ta - tb;
    });
    const limited = sorted.slice(0, 120);

    const tickets = limited.map((t?) => ({
      id: String(t._id || ""),
      ticketNumber: Number(t.ticketNumber) || null,
      userId: String(t.userId || ""),
      userTag: String(t.userTag || "").trim() || null,
      channelId: String(t.channelId || ""),
      ticketType: String(t.ticketType || "").trim() || "ticket",
      claimedBy: t.claimedBy ? String(t.claimedBy) : null,
      createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : null,
      descriptionSubmitted: Boolean(t.descriptionSubmitted),
      panelId: t.panelId != null ? String(t.panelId) : null,
    }));

    const payload = {
      ok: true,
      guildId,
      count: tickets.length,
      tickets,
      filters: { mine, unclaimed },
    };
    /* siteApiW8: ETag/304 on discord staff tickets list poll */
    const etag = weakEtagFromParts([
      "stt",
      guildId,
      access.member.id,
      mine ? "1" : "0",
      unclaimed ? "1" : "0",
      tickets.length,
      tickets
        .map((t?) => `${t.id}:${t.claimedBy || ""}:${t.createdAt || ""}`)
        .join(",")
        .slice(0, 180),
    ]);
    return sendJsonWithEtag(req, res, payload, {
      cacheControl: "private, no-cache",
      etag,
    });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-staff-tickets:", err);
    return res.status(500).json({ ok: false, error: "internal", message: "Errore interno." });
  }
}

/**
 * Serata film: staff full come prima, oppure chi ha il ruolo commemorativo dell'evento in corso.
 * I soli PM/Blogger restano fuori (a meno che non abbiano il ruolo dell'evento).
 */
async function resolveSerataFilmViewer(client?, accessToken?, req?) {
  const access = await assertWebsiteStaffAccess(client, accessToken, { req });
  if (access.ok) {
    const kind = resolveStaffProfileKind(access.member);
    if (kind !== PROFILE_PM_ONLY && kind !== PROFILE_BLOGGER_ONLY) return { ok: true, member: access.member, isStaff: true };
  }
  if (!accessToken) {
    return { ok: false, status: access.status || 401, error: access.error || "missing_token", message: access.message || "Accesso richiesto." };
  }
  const { resolveSeratafilmMember } = require("../http/siteSeratafilmAccessApi") as typeof import("../http/siteSeratafilmAccessApi");
  const viewer: any = await resolveSeratafilmMember(client, accessToken).catch(() => null);
  if (viewer?.ok && viewer.member) return { ok: true, member: viewer.member, isStaff: Boolean(viewer.isStaff) };
  return {
    ok: false,
    status: Number(viewer?.status) || 403,
    error: viewer?.error || "forbidden",
    message: viewer?.message || "Accesso negato.",
  };
}

async function handleSiteStaffSerataFilmGet(client?, req?, res?) {
  try {
    const accessToken = normalizeHeaderSecret(req.headers.authorization);
    const access: any = await resolveSerataFilmViewer(client, accessToken, req);
    if (!access.ok) {
      return res.status(access.status).json({
        ok: false,
        error: access.error,
        message: access.message,
      });
    }
    const guildId = String(IDs.guilds.main || "");
    const doc = await ActivityUserProfile.findOne({ guildId, userId: String(access.member.id) })
      .select("staff profile.events.serataFilm")
      .lean()
      .catch(() => null);
    const sf = resolveSerataFilmAttendanceForWeek(serataFilmTicketFromDoc(doc));
    return res.status(200).json({
      ok: true,
      saturdayKey: sf.saturdayKey || null,
      willAttend: Boolean(sf.willAttend),
      declaredAbsent: Boolean(sf.declaredAbsent),
      stubTorn: Boolean(sf.stubTorn),
      editable: Boolean(sf.editable),
      canEditUntilHint: "Stacca la matrice sul biglietto entro le 20:45 di sabato (ora Italia) per risultare presente.",
      penaltyCredits: isSerataFilmEventWeek(new Date()) ? SERATA_NO_SHOW_PENALTY_CREDITS : 0,
    });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-staff-seratafilm GET:", err);
    return res.status(500).json({ ok: false, error: "internal", message: "Errore interno." });
  }
}

async function handleSiteStaffSerataFilmPost(client?, req?, res?) {
  try {
    const accessToken = normalizeHeaderSecret(req.headers.authorization);
    const access: any = await resolveSerataFilmViewer(client, accessToken, req);
    if (!access.ok) {
      return res.status(access.status).json({
        ok: false,
        error: access.error,
        message: access.message,
      });
    }
    if (!canEditSerataFilmAttendance(new Date())) {
      return res.status(403).json({
        ok: false,
        error: "closed",
        message: "Finestra chiusa: puoi modificare solo fino alle 20:45 di sabato.",
      });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    /* Solo stacco matrice (presente). Assenza = default senza strappare. */
    const tear =
      body.tear === true ||
      body.tear === "true" ||
      body.action === "tear" ||
      body.willAttend === true ||
      body.willAttend === "true";
    if (!tear) {
      return res.status(400).json({
        ok: false,
        error: "ticket_only",
        message: "La presenza si conferma solo staccando la matrice sul biglietto.",
      });
    }
    const guildId = String(IDs.guilds.main || "");
    const userId = String(access.member.id);
    const result = await setSerataFilmWillAttend(guildId, userId, true, new Date(), { asStaff: access.isStaff !== false });
    if (!result?.ok) {
      const code = result?.code || "failed";
      const message =
        code === "closed"
          ? "Finestra chiusa: puoi strappare solo fino alle 20:45 di sabato."
          : code === "ticket_only"
            ? "La presenza si conferma solo staccando la matrice sul biglietto."
            : "Impossibile aggiornare la presenza.";
      return res.status(code === "closed" ? 403 : 400).json({
        ok: false,
        error: code,
        message,
      });
    }
    try {
      const { clearStaffProfileCacheForUser } = require("./siteStaffProfileApi") as typeof import("./siteStaffProfileApi");
      clearStaffProfileCacheForUser(userId);
    } catch (eCache) {}
    try {
      const { broadcastSiteSerataChanged, broadcastSiteStaffProfileChanged } = require("../suggestions/siteSuggestionsBroadcast") as typeof import("../suggestions/siteSuggestionsBroadcast");
      broadcastSiteSerataChanged({ action: "attend", userId });
      broadcastSiteStaffProfileChanged(userId, { action: "seratafilm" });
    } catch (_) {}
    const doc = await ActivityUserProfile.findOne({ guildId, userId })
      .select("staff profile.events.serataFilm")
      .lean()
      .catch(() => null);
    const sf = resolveSerataFilmAttendanceForWeek(serataFilmTicketFromDoc(doc));
    return res.status(200).json({
      ok: true,
      saturdayKey: sf.saturdayKey || null,
      willAttend: Boolean(sf.willAttend),
      declaredAbsent: Boolean(sf.declaredAbsent),
      stubTorn: Boolean(sf.stubTorn),
      editable: Boolean(sf.editable),
      already: Boolean(result?.already),
    });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-staff-seratafilm POST:", err);
    return res.status(500).json({ ok: false, error: "internal", message: "Errore interno." });
  }
}

export = {
  handleSiteStaffPmHubGet,
  handleSiteStaffTicketsGet,
  handleSiteStaffSerataFilmGet,
  handleSiteStaffSerataFilmPost,
};
