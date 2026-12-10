/**
 * Specchio moderazione nativa Discord (UI client) → stessi DM/case/avviso pubblico dei comandi +ban/+kick/+mute/…
 * Se l'executor è il bot, di solito lo skip (i comandi fanno già DM + reply).
 * Eccezione: unban (anche timed expiry) → DM/avviso sempre, salvo softban.
 */
const { AuditLogEvent } = require("discord.js") as typeof import("discord.js");
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const {
  sendModerationDm,
  formatDurationWords,
  formatTargetLabel,
  successReply,
} = require("../utils/dynoModerationCommands/helpers") as typeof import("../utils/dynoModerationCommands/helpers");
const { createModCase, logModCase, closeCasePersist } = require("../utils/moderation") as typeof import("../utils/moderation");
const { findOpenCases } = require("../utils/modCaseStore") as typeof import("../utils/modCaseStore");
const { fetchRecentAuditEntry } = require("../utils/modAuditLogUtils") as typeof import("../utils/modAuditLogUtils");
const { isViniliFullFeatureGuild } = require("../../../MultiGuild/core/guildFeatureScope") as typeof import("../../../MultiGuild/core/guildFeatureScope");

const SUCCESS_VERB_BY_ACTION = Object.freeze({
  ban: "was banned",
  softban: "was softbanned",
  kick: "was kicked",
  mute: "was muted",
  unmute: "was unmuted",
  unban: "was unbanned",
});

const BOT_ACTION_TTL_MS = 25_000;
const recentBotActions = new Map();

function botActionKey(guildId?, userId?, action?) {
  return `${String(guildId || "")}:${String(userId || "")}:${String(action || "").toLowerCase()}`;
}

function markBotModerationAction(guildId?, userId?, action?) {
  if (!guildId || !userId || !action) return;
  recentBotActions.set(botActionKey(guildId, userId, action), Date.now() + BOT_ACTION_TTL_MS);
}

function consumeBotModerationAction(guildId?, userId?, action?) {
  const key = botActionKey(guildId, userId, action);
  const exp = recentBotActions.get(key);
  if (exp == null) return false;
  recentBotActions.delete(key);
  return Number(exp) > Date.now();
}

function isSoftbanReason(reason?) {
  return /^softban\b/i.test(String(reason || "").trim());
}

function caseActionFromMirror(action?) {
  const a = String(action || "").toLowerCase();
  if (a === "ban") return "BAN";
  if (a === "unban") return "UNBAN";
  if (a === "kick") return "KICK";
  if (a === "mute") return "MUTE";
  if (a === "unmute") return "UNMUTE";
  return null;
}

function shouldSkipBecauseBotExecutor(action?, executor?) {
  const a = String(action || "").toLowerCase();
  /* Unban: vogliamo DM anche se lo fa il bot (+unban / scadenza timed ban). */
  if (a === "unban") return false;
  return Boolean(executor?.bot);
}

async function resolveSanzioniChannel(guild?) {
  const sid = String(IDs?.channels?.sanzioniUtenti || IDs?.channels?.warnStaff || "").trim();
  if (!sid || !guild) return null;
  const cached = guild.channels?.cache?.get?.(sid);
  if (cached?.isTextBased?.()) return cached;
  const fetched = await guild.channels?.fetch?.(sid).catch(() => null);
  if (fetched?.isTextBased?.()) return fetched;
  return null;
}

/** Opzioni comuni dello specchio moderazione (azioni fatte da Discord nativo: ban, unban, timeout, kick). */
type NativeModerationArgs = {
  guild?: any;
  user?: any;
  action?: string;
  reason?: string;
  executor?: any;
  durationMs?: number | null;
  durationText?: string;
};

/** Stesso avviso verde di +ban/+unban/Sanziona, in #sanzioni, con footer Eseguito da. */
async function postNativeModerationPublicNotice({
  guild,
  user,
  action,
  reason = "",
  executor = null,
}: NativeModerationArgs = {}) {
  const act = String(action || "").toLowerCase();
  const verb = SUCCESS_VERB_BY_ACTION[act];
  if (!verb || !guild || !user) return false;

  const channel = await resolveSanzioniChannel(guild);
  if (!channel) {
    global.logger?.warn?.("[native-mod-mirror] sanzioni channel missing");
    return false;
  }

  let member = null;
  if (executor?.id) {
    member = await guild.members?.fetch?.(executor.id).catch(() => null);
  }

  const proxy = {
    guild,
    channel,
    author: executor || guild.client?.user || null,
    member,
    client: guild.client,
    fromSanzionaAppCommand: true,
    deletable: false,
    reply: async () => null,
  };

  await successReply(
    proxy,
    formatTargetLabel(user),
    verb,
    String(reason || "").trim() || "Nessun motivo fornito",
    act,
  ).catch((err?) => {
    global.logger?.warn?.("[native-mod-mirror] public notice failed:", act, err?.message || err);
  });
  return true;
}

async function mirrorNativeModeration({
  guild,
  user,
  action,
  reason = "",
  executor = null,
  durationMs = null,
  durationText = "",
}: NativeModerationArgs = {}) {
  if (!guild || !user?.id) return { ok: false, reason: "missing" };
  if (!isViniliFullFeatureGuild(guild.id)) return { ok: false, reason: "scope" };

  const act = String(action || "").toLowerCase();
  const userId = String(user.id);
  const reasonText = String(reason || "").trim();

  if (act === "unban" && isSoftbanReason(reasonText)) {
    return { ok: false, reason: "softban" };
  }
  if (consumeBotModerationAction(guild.id, userId, act)) {
    return { ok: false, reason: "bot_marked" };
  }
  if (shouldSkipBecauseBotExecutor(act, executor)) {
    return { ok: false, reason: "bot_executor" };
  }

  const dmDuration =
    durationText ||
    (durationMs && act === "mute" ? formatDurationWords(durationMs) : "") ||
    "";
  const publicReason = reasonText || "Nessun motivo fornito";

  await sendModerationDm({
    user,
    guildId: guild.id,
    guildName: guild.name,
    action: act,
    reason: reasonText,
    durationText: dmDuration || "",
  }).catch((err?) => {
    global.logger?.warn?.("[native-mod-mirror] DM failed:", act, userId, err?.message || err);
  });

  await postNativeModerationPublicNotice({
    guild,
    user,
    action: act,
    reason: publicReason,
    executor,
  });

  const caseAction = caseActionFromMirror(act);
  const modId = String(executor?.id || userId);
  if (caseAction) {
    try {
      if (act === "unmute") {
        const openMutes = await findOpenCases(guild.id, userId, "MUTE");
        for (const item of openMutes) {
          await closeCasePersist(item, `Unmute Discord (UI) da ${modId}`);
        }
      }
      if (act === "unban") {
        const openBans = await findOpenCases(guild.id, userId, "BAN");
        for (const item of openBans) {
          await closeCasePersist(item, `Unban Discord (UI) da ${modId}`);
        }
      }
      const { doc, created } = await createModCase({
        guildId: guild.id,
        action: caseAction,
        userId,
        modId,
        reason: publicReason,
        durationMs: durationMs || null,
        context: { channelId: null, messageId: null },
        dedupe: { enabled: true, byMessageId: false, matchReason: true, windowMs: 15_000 },
      });
      if (created && doc) {
        await logModCase({ guild, modCase: doc });
      }
    } catch (err) {
      global.logger?.warn?.("[native-mod-mirror] case failed:", act, userId, err?.message || err);
    }
  }

  return { ok: true };
}

async function resolveMemberUpdateTimeoutAudit(guild?, userId?) {
  return fetchRecentAuditEntry(
    guild,
    AuditLogEvent.MemberUpdate,
    (item?) => {
      if (String(item?.target?.id || "") !== String(userId || "")) return false;
      const changes = Array.isArray(item?.changes) ? item.changes : [];
      return changes.some((c?) => String(c?.key || "") === "communication_disabled_until");
    },
  );
}

async function mirrorTimeoutFromMemberUpdate(oldMember?, newMember?) {
  if (!oldMember || !newMember?.guild || !newMember?.user) return;
  if (!isViniliFullFeatureGuild(newMember.guild.id)) return;

  const oldTs = Number(oldMember.communicationDisabledUntilTimestamp || 0);
  const newTs = Number(newMember.communicationDisabledUntilTimestamp || 0);
  const wasTimed = oldTs > Date.now() - 1000;
  const isTimed = newTs > Date.now();

  let action = null;
  let durationMs = null;
  if (!wasTimed && isTimed) {
    action = "mute";
    durationMs = Math.max(0, newTs - Date.now());
  } else if (wasTimed && !isTimed) {
    action = "unmute";
  } else if (wasTimed && isTimed && oldTs !== newTs) {
    action = "mute";
    durationMs = Math.max(0, newTs - Date.now());
  } else {
    return;
  }

  const audit = await resolveMemberUpdateTimeoutAudit(newMember.guild, newMember.id);
  const reason = String(audit?.reason || "").trim();
  await mirrorNativeModeration({
    guild: newMember.guild,
    user: newMember.user,
    action,
    reason,
    executor: audit?.executor || null,
    durationMs,
  });
}

/**
 * mutedRoleMirror1: ruolo Muted messo/tolto a mano da uno staffer (senza timeout Discord)
 * → stesso DM, avviso in #sanzioni e caso in modlogs di +mute (permanente) / +unmute.
 * Se a mettere/togliere il ruolo è il bot (comandi, ripristini dopo un timeout…) non fa niente.
 */
async function mirrorMutedRoleFromMemberUpdate(oldMember?, newMember?) {
  if (!oldMember || !newMember?.guild || !newMember?.user || newMember.user.bot) return;
  if (!isViniliFullFeatureGuild(newMember.guild.id)) return;
  const mutedRoleId = String(IDs.roles?.Muted || "").trim();
  if (!mutedRoleId) return;
  const had = Boolean(oldMember.roles?.cache?.has?.(mutedRoleId));
  const has = Boolean(newMember.roles?.cache?.has?.(mutedRoleId));
  if (had === has) return;
  /* con un timeout Discord in corso è un +mute / timeout: ci pensa mirrorTimeoutFromMemberUpdate */
  if (Number(newMember.communicationDisabledUntilTimestamp || 0) > Date.now()) return;
  if (Number(oldMember.communicationDisabledUntilTimestamp || 0) > Date.now()) return;

  const action = has ? "mute" : "unmute";
  /* il registro di Discord arriva con un attimo di ritardo */
  await new Promise((r) => setTimeout(r, 1500));
  const audit = await fetchRecentAuditEntry(newMember.guild, AuditLogEvent.MemberRoleUpdate, (item?) => {
    if (String(item?.target?.id || "") !== String(newMember.id)) return false;
    const key = has ? "$add" : "$remove";
    const changes = Array.isArray(item?.changes) ? item.changes : [];
    return changes.some(
      (c?) => String(c?.key || "") === key && (Array.isArray(c?.new) ? c.new : []).some((r?) => String(r?.id || "") === mutedRoleId),
    );
  }, 20, 60_000);
  /* senza registro non sappiamo chi è stato: meglio non inventare un caso */
  if (!audit?.executor || audit.executor.bot) return;

  await mirrorNativeModeration({
    guild: newMember.guild,
    user: newMember.user,
    action,
    reason: String(audit.reason || "").trim(),
    executor: audit.executor,
    durationMs: null,
    durationText: action === "mute" ? "sempre" : "",
  });
}

export = {
  markBotModerationAction,
  consumeBotModerationAction,
  mirrorNativeModeration,
  mirrorTimeoutFromMemberUpdate,
  mirrorMutedRoleFromMemberUpdate,
  isSoftbanReason,
};
