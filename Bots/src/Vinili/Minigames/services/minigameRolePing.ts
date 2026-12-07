/**
 * Minigiochi: menzione del ruolo all'avvio, in un messaggio a parte (fuori dall'embed) che arriva 5-10 secondi
 * prima del minigioco. Durante l'evento Star Wars si pinga il ruolo dell'evento invece di quello dei minigiochi.
 * Anti-doppione anche dopo un riavvio.
 */
const { SiteDocument, SITE_DOCUMENT_TYPE } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const mongoose = require("mongoose") as typeof import("mongoose");

const rolePingSentThisStart = new Set();
/** Ping già claimato, da infilare nel prossimo sendMinigameMessage di start. */
const pendingRolePingByChannel = new Map();
const ROLE_PING_RECENT_MS = 5 * 60 * 1000;
const MINIGAME_ROLE_PING_DOC_TYPE = SITE_DOCUMENT_TYPE.MINIGAME_ROLE_PING;

function clearRolePingSentThisStart(channelId?) {
  const chId = String(channelId || "").trim();
  if (chId) {
    rolePingSentThisStart.delete(chId);
    pendingRolePingByChannel.delete(chId);
  }
}

async function hasRecentPersistedRolePing(channelId?) {
  const chId = String(channelId || "").trim();
  if (!chId || mongoose.connection?.readyState !== 1) return false;
  const doc = await SiteDocument.findOne({
    docType: MINIGAME_ROLE_PING_DOC_TYPE,
    dedupeKey: chId,
  })
    .select("rawWebhook cooldownUntil updatedAt")
    .lean()
    .catch(() => null);
  if (!doc) return false;
  const at = Math.floor(Number(doc?.rawWebhook?.at) || 0)
    || Math.floor(Number(doc?.cooldownUntil ? new Date(doc.cooldownUntil).getTime() - ROLE_PING_RECENT_MS : 0) || 0)
    || Math.floor(Number(doc?.updatedAt ? new Date(doc.updatedAt).getTime() : 0) || 0);
  if (!at || Date.now() - at > ROLE_PING_RECENT_MS) {
    await SiteDocument.deleteMany({ docType: MINIGAME_ROLE_PING_DOC_TYPE, dedupeKey: chId }).catch(() => null);
    return false;
  }
  return true;
}

async function persistRolePingSent(channelId?, guildId = "", messageId = "") {
  const chId = String(channelId || "").trim();
  if (!chId || mongoose.connection?.readyState !== 1) return;
  const now = Date.now();
  const mid = String(messageId || "").trim();
  await SiteDocument.findOneAndUpdate(
    { docType: MINIGAME_ROLE_PING_DOC_TYPE, dedupeKey: chId },
    {
      $set: {
        guildId: String(guildId || IDs.guilds?.main || "").trim(),
        status: "active",
        cooldownUntil: new Date(now + ROLE_PING_RECENT_MS),
        rawWebhook: { at: now, ...(mid ? { messageId: mid } : {}) },
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).catch(() => null);
}

async function clearPersistedRolePing(channelId?) {
  const chId = String(channelId || "").trim();
  if (!chId || mongoose.connection?.readyState !== 1) return;
  await SiteDocument.deleteMany({ docType: MINIGAME_ROLE_PING_DOC_TYPE, dedupeKey: chId }).catch(() => null);
}

/** Ruolo dell'evento Star Wars (durante l'evento sostituisce quello dei minigiochi). */
const STAR_WARS_EVENT_ROLE_ID = String((IDs.roles as any)?.StarWarsEventParticipant || "1572319166638194779").trim();

function resolveMinigamePingRoleId(cfg?, extraRoleId?) {
  const minigamesRole = String(cfg?.roleId || IDs.roles?.Minigames || "").trim();
  const asked = String(extraRoleId || "").trim();
  /* durante l'evento: ruolo dell'evento al posto di quello dei minigiochi (un ruolo diverso chiesto apposta resta) */
  if (cfg?.starWarsEventLive && STAR_WARS_EVENT_ROLE_ID && (!asked || asked === minigamesRole)) return STAR_WARS_EVENT_ROLE_ID;
  return asked || minigamesRole;
}

function buildMinigameRolePingContent(cfg?, extraRoleId?) {
  const rid = resolveMinigamePingRoleId(cfg, extraRoleId);
  return rid ? `<@&${rid}>` : "";
}

/**
 * Manda il ping in un messaggio a parte e aspetta 5-10 secondi prima che parta il minigioco.
 * Restituisce il content mandato, o null se il canale era già stato pingato di recente.
 */
async function sendMinigameRolePing(channel?, cfg?, extraRoleId?) {
  const content = buildMinigameRolePingContent(cfg, extraRoleId);
  const chId = String(channel?.id || "").trim();
  if (!content || !chId || typeof channel?.send !== "function") return null;
  if (rolePingSentThisStart.has(chId)) return null;
  if (await hasRecentPersistedRolePing(chId)) {
    rolePingSentThisStart.add(chId);
    return null;
  }
  rolePingSentThisStart.add(chId);
  const guildId = String(cfg?.guildId || channel?.guild?.id || "").trim();
  const rid = resolveMinigamePingRoleId(cfg, extraRoleId);
  const sent = await channel.send({ content, allowedMentions: { roles: [rid] } }).catch(() => null);
  if (!sent) return null;
  await persistRolePingSent(chId, guildId, sent.id);
  /* il minigioco arriva 5-10 secondi dopo il ping */
  await new Promise((r) => setTimeout(r, 5000 + Math.floor(Math.random() * 5000)));
  return content;
}

/** Se lo start fallisce dopo il ping (o un riavvio lo interrompe), togli il messaggio orfano. */
async function deleteOrphanMinigameRolePing(channel?) {
  const chId = String(channel?.id || "").trim();
  if (!chId || mongoose.connection?.readyState !== 1) return false;
  const doc = await SiteDocument.findOne({
    docType: MINIGAME_ROLE_PING_DOC_TYPE,
    dedupeKey: chId,
  })
    .select("rawWebhook")
    .lean()
    .catch(() => null);
  const mid = String(doc?.rawWebhook?.messageId || "").trim();
  await clearPersistedRolePing(chId);
  rolePingSentThisStart.delete(chId);
  if (!mid || typeof channel?.messages?.fetch !== "function") return false;
  const msg = await channel.messages.fetch(mid).catch(() => null);
  if (!msg?.deletable) return false;
  /* solo il ping ruolo del bot — mai cancellare card/chat se l’id è stantio o sbagliato */
  const botId = String(channel?.client?.user?.id || msg.client?.user?.id || "").trim();
  if (botId && String(msg.author?.id || "") !== botId) return false;
  if (!/<@&\d{5,}>/.test(String(msg.content || ""))) return false;
  await msg.delete().catch(() => null);
  return true;
}

/** Consuma il ping in attesa per il canale (una sola volta, al send dello start). */
function takePendingMinigameRolePing(channelId?) {
  const chId = String(channelId || "").trim();
  if (!chId) return "";
  const ping = pendingRolePingByChannel.get(chId);
  if (!ping) return "";
  pendingRolePingByChannel.delete(chId);
  return String(ping);
}

function peekPendingMinigameRolePing(channelId?) {
  const chId = String(channelId || "").trim();
  if (!chId) return "";
  return String(pendingRolePingByChannel.get(chId) || "");
}

export = {
  clearRolePingSentThisStart,
  clearPersistedRolePing,
  buildMinigameRolePingContent,
  sendMinigameRolePing,
  deleteOrphanMinigameRolePing,
  takePendingMinigameRolePing,
  peekPendingMinigameRolePing,
};
