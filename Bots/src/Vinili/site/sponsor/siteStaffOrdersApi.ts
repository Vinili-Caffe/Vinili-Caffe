/**
 * Pagina staff «Ordini»: ordini in attesa (ticket con checkout), sponsor attive/finite, VIP comprati.
 * Solo High Staff. Più il pop-up pubblico della sponsor «sito» attiva.
 */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { assertWebsiteStaffAccess, normalizeHeaderSecret } = require("../staff/siteStaffAccessApi") as typeof import("../staff/siteStaffAccessApi");
const { SponsorCampaign, SPONSOR_STATUS } = require("../../Community/schemas/sponsorCampaignSchema") as typeof import("../../Community/schemas/sponsorCampaignSchema");
const sponsor = require("./sponsorCampaigns") as typeof import("./sponsorCampaigns");

function json(res?, status?, body?) {
  return res.status(status).json(body);
}

async function highStaffAccess(client?, req?) {
  const token = normalizeHeaderSecret(req.headers?.authorization);
  const access: any = await assertWebsiteStaffAccess(client, token, { req });
  if (!access?.ok) return { ok: false, status: access?.status || 403, body: access };
  const { memberIsHighStaffEligible } = require("../../Staff/utils/staffRoleHierarchy") as typeof import("../../Staff/utils/staffRoleHierarchy");
  if (!memberIsHighStaffEligible(access.member)) {
    return { ok: false, status: 403, body: { ok: false, error: "forbidden", message: "Questa pagina è solo per l’High Staff." } };
  }
  return { ok: true, access, me: String(access.member?.id || "") };
}

function serializeOrderTicket(t?) {
  const { serializeShopOrderFields } = require("../tickets/webTicketShopOrder") as typeof import("../tickets/webTicketShopOrder");
  return {
    ticketId: String(t._id),
    ticketNumber: Number(t.ticketNumber) || 0,
    userId: String(t.userId || ""),
    authorName: String(t.authorName || ""),
    authorAvatarUrl: String(t.authorAvatarUrl || ""),
    createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : null,
    ticketStatus: String(t.status || ""),
    claimedBy: String(t.claimedBy || ""),
    ...(serializeShopOrderFields(t) || {}),
  };
}

async function firstImagesFor(ticketIds: string[]) {
  const { SiteWebTicketMessage } = require("../../../MultiGuild/tickets/data/siteWebTicketSchemas") as typeof import("../../../MultiGuild/tickets/data/siteWebTicketSchemas");
  const mongoose = require("mongoose");
  const ids = ticketIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length) return new Map();
  const rows: any[] = await SiteWebTicketMessage.find({ ticketId: { $in: ids }, authorKind: "user", "imageUrls.0": { $exists: true } }, { ticketId: 1, imageUrls: 1, createdAt: 1 })
    .sort({ createdAt: 1 })
    .lean()
    .catch(() => []);
  const out = new Map();
  for (const r of rows) {
    const k = String(r.ticketId);
    if (!out.has(k)) out.set(k, (r.imageUrls || []).map((u) => sponsor.absoluteMediaUrl(u)));
  }
  return out;
}

/** Chi ha comprato Donator / VIP / VIP+ (acquisto registrato dal bot, non ruoli regalati o vinti). */
async function listPackageBuyers(client?) {
  const gid = String(IDs.guilds?.main || "").trim();
  const guild = client?.guilds?.cache?.get(gid);
  if (!guild) return [];
  const vip = String(IDs.roles?.VIP || "").trim();
  const vipPlus = String(IDs.roles?.VIPplus || "").trim();
  const donator = String(IDs.roles?.Donator || "").trim();
  const { getProfile } = require("../../Community/services/profileStore") as typeof import("../../Community/services/profileStore");
  const members = new Map<string, any>();
  for (const roleId of [vipPlus, vip, donator]) {
    const role = roleId ? guild.roles.cache.get(roleId) : null;
    if (!role) continue;
    for (const m of role.members.values()) members.set(String(m.id), m);
  }
  const rank: Record<string, number> = { "VIP+": 0, VIP: 1, Donator: 2 };
  const rows = await Promise.all(
    [...members.values()].slice(0, 400).map(async (m: any) => {
      const doc: any = await getProfile(gid, String(m.id), "profile.donationPurchase").catch(() => null);
      const d = doc?.profile?.donationPurchase || {};
      const has = (id: string) => Boolean(id && m.roles.cache.has(id));
      let tier = "";
      let at: any = null;
      if (d.vipPlusAt && has(vipPlus)) [tier, at] = ["VIP+", d.vipPlusAt];
      else if (d.vipAt && (has(vip) || has(vipPlus))) [tier, at] = ["VIP", d.vipAt];
      else if (d.donatorAt && (has(donator) || has(vip) || has(vipPlus))) [tier, at] = ["Donator", d.donatorAt];
      if (!tier) return null;
      return {
        userId: String(m.id),
        name: String(m.displayName || m.user?.username || ""),
        avatarUrl: String(m.displayAvatarURL?.({ size: 64 }) || ""),
        tier,
        boughtAt: new Date(at).toISOString(),
      };
    }),
  );
  return rows.filter(Boolean).sort((x: any, y: any) => rank[x.tier] - rank[y.tier] || String(y.boughtAt).localeCompare(String(x.boughtAt)));
}

/** Storico unico: ordini chiusi, acquisti registrati e sponsor iniziate/finite, dal più recente. */
function buildHistory(recent: any[], buyers: any[], campaigns: any[]) {
  const items: any[] = [];
  for (const t of recent) {
    items.push({
      id: `order-${t._id}`,
      at: t.shopOrderCompletedAt ? new Date(t.shopOrderCompletedAt).toISOString() : null,
      kind: t.shopOrderStatus === "completed" ? "order_paid" : "order_rejected",
      title: String(t.shopOrderLabel || "Ordine"),
      who: String(t.authorName || ""),
      userId: String(t.userId || ""),
      avatarUrl: String(t.authorAvatarUrl || ""),
      amountEur: Number(t.shopOrderAmountEur) || null,
      ticketId: String(t._id),
    });
  }
  for (const b of buyers) {
    items.push({ id: `buy-${b.userId}`, at: b.boughtAt, kind: "purchase", title: b.tier, who: b.name, userId: b.userId, avatarUrl: b.avatarUrl, amountEur: null, ticketId: "" });
  }
  for (const c of campaigns) {
    const base = { who: String(c.buyerName || ""), userId: String(c.userId || ""), avatarUrl: String(c.buyerAvatarUrl || ""), ticketId: String(c.ticketId || "") };
    items.push({ id: `sp-start-${c._id}`, at: c.startAt ? new Date(c.startAt).toISOString() : null, kind: "sponsor_start", title: `${c.title} · ${sponsor.PRODUCT_NAMES[c.product] || c.product}`, amountEur: Number(c.amountEur) || null, ...base });
    if (c.endedAt) items.push({ id: `sp-end-${c._id}`, at: new Date(c.endedAt).toISOString(), kind: "sponsor_end", title: String(c.title || ""), amountEur: null, ...base });
  }
  /* niente doppioni: un ordine pagato e il suo acquisto registrato arrivano insieme, va bene vederli entrambi */
  return items.filter((i) => i.at).sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 120);
}

async function handleSiteStaffOrdersGet(client?, req?, res?) {
  try {
    const gate = await highStaffAccess(client, req);
    if (!gate.ok) return json(res, gate.status, gate.body);
    const { SiteWebTicket } = require("../../../MultiGuild/tickets/data/siteWebTicketSchemas") as typeof import("../../../MultiGuild/tickets/data/siteWebTicketSchemas");
    const [pendingRaw, recentRaw, active, ended, vips] = await Promise.all([
      SiteWebTicket.find({ shopOrderStatus: "pending", shopOrderKind: { $ne: null } }).sort({ createdAt: 1 }).limit(60).lean(),
      SiteWebTicket.find({ shopOrderStatus: { $in: ["completed", "rejected"] } }).sort({ shopOrderCompletedAt: -1 }).limit(60).lean(),
      SponsorCampaign.find({ status: SPONSOR_STATUS.ACTIVE }).sort({ endAt: 1 }).limit(100).lean(),
      SponsorCampaign.find({ status: SPONSOR_STATUS.ENDED }).sort({ endedAt: -1 }).limit(60).lean(),
      listPackageBuyers(client),
    ]);
    const proofs = await firstImagesFor(pendingRaw.map((t) => String(t._id)));
    const pending = pendingRaw.map((t) => ({ ...serializeOrderTicket(t), proofUrls: proofs.get(String(t._id)) || [] }));
    return json(res, 200, {
      ok: true,
      pending,
      recent: recentRaw.map(serializeOrderTicket),
      active: active.map(sponsor.serializeCampaign),
      ended: ended.map(sponsor.serializeCampaign),
      vips,
      history: buildHistory(recentRaw, vips, [...active, ...ended]),
    });
  } catch (err) {
    global.logger?.error?.("[ORDERS] get:", err);
    return json(res, 500, { ok: false, error: "internal", message: "Errore interno. Riprova tra poco." });
  }
}

async function handleSiteStaffOrdersPost(client?, req?, res?) {
  try {
    const gate: any = await highStaffAccess(client, req);
    if (!gate.ok) return json(res, gate.status, gate.body);
    const action = String(req.body?.action || "").trim();
    const actor = { userId: gate.me, member: gate.access.member, isStaff: true };

    if (action === "confirm" || action === "reject") {
      const { SiteWebTicket } = require("../../../MultiGuild/tickets/data/siteWebTicketSchemas") as typeof import("../../../MultiGuild/tickets/data/siteWebTicketSchemas");
      const shop = require("../tickets/webTicketShopOrder") as typeof import("../tickets/webTicketShopOrder");
      const ticket = await SiteWebTicket.findById(String(req.body?.ticketId || "")).catch(() => null);
      if (!ticket) return json(res, 404, { ok: false, error: "not_found", message: "Ticket non trovato." });
      const out: any = action === "confirm" ? await shop.fulfillShopOrder(client, ticket, actor) : await shop.rejectShopOrder(client, ticket, actor, req.body?.reason);
      if (!out.ok) return json(res, out.status || 400, { ok: false, error: out.error, message: out.message });
      return json(res, 200, { ok: true });
    }

    const c = await SponsorCampaign.findById(String(req.body?.campaignId || "")).catch(() => null);
    if (!c) return json(res, 404, { ok: false, error: "not_found", message: "Sponsor non trovata." });

    let out: any = { ok: false, message: "Azione sconosciuta." };
    if (action === "renew") out = await sponsor.renewCampaign(client, c, req.body?.days, gate.me);
    else if (action === "end") out = await sponsor.endCampaign(client, c, { by: gate.me, reason: "staff" });
    else if (action === "everyone") out = await sponsor.sendExtraEveryone(client, c, gate.me);
    else if (action === "event_done") out = await sponsor.markEventDone(client, c, gate.me);
    else if (action === "tonight") out = await sponsor.setTonightSponsor(c, gate.me);
    else if (action === "retry") {
      if (c.status !== SPONSOR_STATUS.ACTIVE) out = { ok: false, message: "La sponsor non è attiva." };
      else {
        const r = await sponsor.activateCampaign(client, c);
        await c.save();
        out = r.ok ? { ok: true } : { ok: false, message: c.activateError || "Non ci sono riuscito." };
      }
    }
    if (!out.ok) return json(res, 400, { ok: false, error: "action_failed", message: out.message || "Non ci sono riuscito." });
    return json(res, 200, { ok: true, campaign: sponsor.serializeCampaign(c) });
  } catch (err) {
    global.logger?.error?.("[ORDERS] post:", err);
    return json(res, 500, { ok: false, error: "internal", message: "Errore interno. Riprova tra poco." });
  }
}

/** Pubblico: sponsor «Pop-up sul sito» attiva (o null). */
async function handleSiteSponsorAdGet(_client?, _req?, res?) {
  try {
    const ad = await sponsor.getActiveSiteSponsorAd();
    res.setHeader("Cache-Control", "public, max-age=60");
    return json(res, 200, { ok: true, ad });
  } catch (err) {
    return json(res, 200, { ok: true, ad: null });
  }
}

/** Pubblico: chi sponsorizza la serata film di stasera (o null). */
async function handleSiteSerataSponsorGet(_client?, _req?, res?) {
  try {
    const sponsorOfTonight = await sponsor.getTonightSerataSponsor();
    res.setHeader("Cache-Control", "public, max-age=60");
    return json(res, 200, { ok: true, sponsor: sponsorOfTonight });
  } catch (err) {
    return json(res, 200, { ok: true, sponsor: null });
  }
}

export = { handleSiteStaffOrdersGet, handleSiteStaffOrdersPost, handleSiteSponsorAdGet, handleSiteSerataSponsorGet };
