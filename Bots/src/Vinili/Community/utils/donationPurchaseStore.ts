/** Traccia VIP/VIP+ acquistati (staff a mano) vs regalati/vinti (bot o gift senza pagamento). */

const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getProfile, upsertProfile } = require("../services/profileStore") as typeof import("../services/profileStore");

/* fallback = officialGuildIds: i nomi in ids.roles a volte sono VIPplus / VIP+ */
const ROLE = {
  vip: String(IDs.roles?.VIP || "1544830866616754257").trim(),
  vipPlus: String(IDs.roles?.VIPplus || IDs.roles?.["VIP+"] || IDs.roles?.VipPlus || "1544830868575625276").trim(),
};

async function recordDonationPackageGrant(guildId?, userId?, tier?, isPurchase?) {
  const gid = String(guildId || IDs.guilds?.main || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return;
  if (tier !== "vip" && tier !== "vipPlus" && tier !== "donator") return;

  const now = new Date();
  const $set: Record<string, unknown> = {};
  if (tier === "donator") {
    if (isPurchase) {
      $set["profile.donationPurchase.donatorAt"] = now;
      $set["profile.donationPurchase.donatorGifted"] = false;
    } else {
      $set["profile.donationPurchase.donatorGifted"] = true;
    }
  } else if (isPurchase) {
    if (tier === "vipPlus") {
      $set["profile.donationPurchase.vipPlusAt"] = now;
      $set["profile.donationPurchase.vipPlusGifted"] = false;
      /* VIP+ include il beneficio VIP acquistato */
      $set["profile.donationPurchase.vipAt"] = now;
      $set["profile.donationPurchase.vipGifted"] = false;
    } else {
      $set["profile.donationPurchase.vipAt"] = now;
      $set["profile.donationPurchase.vipGifted"] = false;
    }
  } else if (tier === "vipPlus") {
    $set["profile.donationPurchase.vipPlusGifted"] = true;
  } else {
    $set["profile.donationPurchase.vipGifted"] = true;
  }
  await upsertProfile(gid, uid, { $set }).catch(() => null);
  /* pagina «Vendite»: elenco acquisti aggiornato in tempo reale */
  try {
    require("../../site/sponsor/sponsorCampaigns").notifySalesChanged();
  } catch (_) {}
}

function resolveSupporterDiscountFromDoc(memberRoles?, doc?) {
  const roles = memberRoles;
  const has = (id?) => {
    const rid = String(id || "").trim();
    if (!rid) return false;
    if (roles?.cache?.has) return Boolean(roles.cache.has(rid));
    if (typeof roles?.has === "function") return Boolean(roles.has(rid));
    if (Array.isArray(roles)) return roles.map(String).includes(rid);
    return false;
  };
  const d = doc?.profile?.donationPurchase || {};
  const vipPlusAt = d.vipPlusAt ? new Date(d.vipPlusAt) : null;
  const vipAt = d.vipAt ? new Date(d.vipAt) : null;
  const vipPlusGifted = d.vipPlusGifted === true;
  const vipGifted = d.vipGifted === true;

  /* Acquisto registrato (vip*At) ha priorità; ruolo live copre i legacy senza flag.
     Gift senza acquisto → niente sconto. */
  const vipPlusOk = Boolean(vipPlusAt) || (has(ROLE.vipPlus) && !vipPlusGifted);
  const vipOk = Boolean(vipAt) || (has(ROLE.vip) && !vipGifted);
  if (vipPlusOk && !(vipPlusGifted && !vipPlusAt)) {
    return {
      percent: 35,
      tier: "vipplus",
      role: "VIP+",
      text: "Hai acquistato il VIP+: −35% su donazioni e sponsor a tempo determinato.",
    };
  }
  if (vipOk && !(vipGifted && !vipAt)) {
    return {
      percent: 25,
      tier: "vip",
      role: "VIP",
      text: "Hai acquistato il VIP: −25% su donazioni e sponsor a tempo determinato.",
    };
  }
  return null;
}

async function getSupporterDiscountForUser(guildId?, userId?, memberRoles?) {
  const gid = String(guildId || IDs.guilds?.main || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return null;
  const doc = await getProfile(gid, uid, "profile.donationPurchase").catch(() => null);
  return resolveSupporterDiscountFromDoc(memberRoles, doc);
}

/**
 * Pacchetto più alto già ACQUISTATO (non ruolo vinto/temporaneo/regalato).
 * Conta solo i flag *At di acquisto.
 */
function purchasedDonationTierFromDoc(doc?) {
  const d = doc?.profile?.donationPurchase || {};
  if (d.vipPlusAt) return "vipPlus";
  if (d.vipAt) return "vip";
  if (d.donatorAt) return "donator";
  return null;
}

async function getPurchasedDonationTier(guildId?, userId?) {
  const gid = String(guildId || IDs.guilds?.main || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return null;
  const doc = await getProfile(gid, uid, "profile.donationPurchase").catch(() => null);
  return purchasedDonationTierFromDoc(doc);
}

/** Una sola query per tanti utenti (ricerca regalo). */
async function getPurchasedDonationTiersMap(guildId?, userIds?) {
  const gid = String(guildId || IDs.guilds?.main || "").trim();
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map((id) => String(id || "").trim()).filter(Boolean))];
  const out = new Map();
  if (!gid || !ids.length) return out;
  const { ActivityUserProfile } = require("../schemas/communitySchemas") as typeof import("../schemas/communitySchemas");
  const rows = await ActivityUserProfile.find({ guildId: gid, userId: { $in: ids } })
    .select("userId profile.donationPurchase")
    .lean()
    .catch(() => []);
  for (const row of rows || []) {
    out.set(String(row.userId), purchasedDonationTierFromDoc(row));
  }
  return out;
}

export = {
  recordDonationPackageGrant,
  resolveSupporterDiscountFromDoc,
  getSupporterDiscountForUser,
  purchasedDonationTierFromDoc,
  getPurchasedDonationTier,
  getPurchasedDonationTiersMap,
};
