const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { resolveWebsiteGuildMember } = require("./siteRoleRequestApi") as typeof import("./siteRoleRequestApi");
const {
  getSupporterDiscountForUser,
  getPurchasedDonationTier,
} = require("../../Community/utils/donationPurchaseStore") as typeof import("../../Community/utils/donationPurchaseStore");

function normalizeHeaderSecret(raw?) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.replace(/^Bearer\s+/i, "").trim();
}

async function handleSiteSupporterDiscountGet(client?, req?, res?) {
  try {
    const accessToken = normalizeHeaderSecret(req?.headers?.authorization);
    if (!accessToken) {
      return res.status(401).json({ ok: false, error: "unauthorized", message: "Accedi per vedere il tuo sconto." });
    }
    /* resolveWebsiteGuildMember → { ok, member, userId }, NON il member diretto */
    const resolved: any = await resolveWebsiteGuildMember(client, accessToken).catch(() => null);
    if (!resolved?.ok || !resolved.member) {
      if (resolved?.status === 401) {
        return res.status(401).json({ ok: false, error: resolved.error || "unauthorized", message: resolved.message || "Sessione non valida." });
      }
      return res.json({ ok: true, discount: null, ownedTier: null });
    }
    const member = resolved.member;
    const userId = String(resolved.userId || member.user?.id || member.id || "").trim();
    const guildId = String(member.guild?.id || resolved.guild?.id || IDs.guilds?.main || "").trim();
    const discount = await getSupporterDiscountForUser(guildId, userId, member.roles);
    /* ownedTier = solo ACQUISTATO (non ruolo vinto/temporaneo): serve per regalo obbligatorio */
    const ownedTier = await getPurchasedDonationTier(guildId, userId);
    res.setHeader("Cache-Control", "private, max-age=15");
    return res.json({ ok: true, discount: discount || null, ownedTier });
  } catch (err) {
    global.logger?.error?.("[WEBHOOK] site-supporter-discount:", err);
    return res.status(500).json({ ok: false, error: "internal", message: "Errore interno." });
  }
}

export = { handleSiteSupporterDiscountGet };
