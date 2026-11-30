const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { findOpenCases } = require("../modCaseStore") as typeof import("../modCaseStore");
const { closeCasePersist, formatDuration } = require("../moderation") as typeof import("../moderation");
const { E } = require("../../../../shared/emojis/emojiCatalog") as typeof import("../../../../shared/emojis/emojiCatalog");
const {
  reasonFrom,
  reply,
  formatTargetLabel,
  executeGuildBan,
  validateModerationTarget,
  successReply,
  sendModerationDm,
  makeCase,
  pickUser,
  parseMaybeDuration,
  parseDynoMuteDuration,
  resolveBanTarget,
  resolveGuildMutedRoleId,
} = require("./helpers") as typeof import("./helpers");
const { markBotModerationAction } = require("../../services/discordNativeModerationMirror") as typeof import("../../services/discordNativeModerationMirror");

async function runBan(message?, args?, client?) {
  const mode = String(args[0] || "").toLowerCase();
  const hasMode = mode === "save" || mode === "noappeal";
  const targetIndex = hasMode ? 1 : 0;
  const { user, member, userId } = await pickUser(message, args, targetIndex);
  if (!userId) {
    const helpEmbed = new EmbedBuilder()
      .setColor("#3498DB")
      .setDescription(
        ["**Comando: +ban**", "", "**Descrizione:** Banna un utente, con durata opzionale.", "**Cooldown:** 3 secondi", "**Uso:**", "+ban [utente] [durata] [motivo]", "+ban save [utente] [durata] [motivo]", "+ban noappeal [utente] [durata] [motivo]", "**Esempio:**", "+ban @utente 2d Spam", "", ""].join("\n"),
      );
    return message.channel.send({ embeds: [helpEmbed] }).catch(() => null);
  }
  const guard = await validateModerationTarget(message, member, "ban", userId);
  if (!guard.ok) return reply(message, client, "Ban", guard.error, "Red");
  const resolvedUser = user || (await message.client.users.fetch(userId).catch(() => null));
  if (!resolvedUser) {
    return reply(
      message,
      client,
      "Ban",
      `${E.VC_Lock} Utente sconosciuto o **ID non valido** (account eliminato o ID errato).`,
      "Red",
    );
  }
  const duration = parseMaybeDuration(args[targetIndex + 1]);
  const reason = reasonFrom(args, duration ? targetIndex + 2 : targetIndex + 1, "");
  if (!reason || !reason.trim()) {
    return reply(message, client, "Ban", `${E.VC_Lock} Il motivo è obbligatorio per il ban. Uso: \`+ban [utente] [durata] [motivo]\``, "Red");
  }
  let banDeleteDays = 7;
  try {
    const { getTenantModerationExtras } = require("../../../../MultiGuild/core/tenantModerationSettings") as typeof import("../../../../MultiGuild/core/tenantModerationSettings");
    const extras = await getTenantModerationExtras(message.guild.id);
    if (extras?.keepMessagesOnBan === true) banDeleteDays = 0;
    else {
      banDeleteDays = Number(extras?.banDeleteDays);
      if (!Number.isFinite(banDeleteDays)) banDeleteDays = 7;
    }
  } catch (_) {}
  const deleteSeconds = mode === "save" ? 0 : Math.max(0, Math.min(7, banDeleteDays)) * 86400;
  await sendModerationDm({
    user: resolvedUser,
    guildId: message.guild.id,
    guildName: message.guild.name,
    action: "ban",
    reason,
  });
  markBotModerationAction(message.guild.id, userId, "ban");
  const banOut = await executeGuildBan(message.guild, userId, { reason, deleteMessageSeconds: deleteSeconds });
  if (!banOut.ok) {
    return reply(message, client, "Ban", `${E.VC_Lock} ${banOut.error}`, "Red");
  }
  await makeCase(client, message, "BAN", userId, reason, duration);
  return successReply(message, formatTargetLabel(resolvedUser), "was banned", reason, "ban");
}

/** Softban Dyno-like: ban (cancella messaggi) + unban immediato. */
async function runSoftban(message?, args?, client?) {
  const { user, member, userId } = await pickUser(message, args, 0);
  if (!userId) {
    const helpEmbed = new EmbedBuilder()
      .setColor("#3498DB")
      .setDescription(
        [
          "**Comando: +softban**",
          "",
          "**Descrizione:** Banna e sbanna subito per cancellare i messaggi recenti.",
          "**Cooldown:** 3 secondi",
          "**Uso:**",
          "+softban [utente] [motivo]",
          "**Esempio:**",
          "+softban @utente Spam in chat",
        ].join("\n"),
      );
    return message.channel.send({ embeds: [helpEmbed] }).catch(() => null);
  }
  const guard = await validateModerationTarget(message, member, "softban", userId);
  if (!guard.ok) return reply(message, client, "Softban", guard.error, "Red");
  const resolvedUser = user || (await message.client.users.fetch(userId).catch(() => null));
  if (!resolvedUser) {
    return reply(
      message,
      client,
      "Softban",
      `${E.VC_Lock} Utente sconosciuto o **ID non valido**.`,
      "Red",
    );
  }
  const reason = reasonFrom(args, 1, "");
  if (!reason || !reason.trim()) {
    return reply(
      message,
      client,
      "Softban",
      `${E.VC_Lock} Il motivo è obbligatorio. Uso: \`+softban [utente] [motivo]\``,
      "Red",
    );
  }
  let banDeleteDays = 7;
  try {
    const { getTenantModerationExtras } = require("../../../../MultiGuild/core/tenantModerationSettings") as typeof import("../../../../MultiGuild/core/tenantModerationSettings");
    const extras = await getTenantModerationExtras(message.guild.id);
    if (extras?.keepMessagesOnBan === true) banDeleteDays = 1;
    else {
      banDeleteDays = Number(extras?.banDeleteDays);
      if (!Number.isFinite(banDeleteDays) || banDeleteDays <= 0) banDeleteDays = 7;
    }
  } catch (_) {}
  const deleteSeconds = Math.max(1, Math.min(7, banDeleteDays)) * 86400;
  await sendModerationDm({
    user: resolvedUser,
    guildId: message.guild.id,
    guildName: message.guild.name,
    action: "ban",
    reason: `Softban: ${reason}`,
  });
  markBotModerationAction(message.guild.id, userId, "ban");
  markBotModerationAction(message.guild.id, userId, "unban");
  const banOut = await executeGuildBan(message.guild, userId, { reason: `Softban: ${reason}`, deleteMessageSeconds: deleteSeconds });
  if (!banOut.ok) {
    return reply(message, client, "Softban", `${E.VC_Lock} ${banOut.error}`, "Red");
  }
  const unbanned = await message.guild.bans.remove(userId, `Softban: ${reason}`).then(() => true).catch(() => false);
  if (!unbanned) {
    return reply(
      message,
      client,
      "Softban",
      `${E.VC_Lock} Bannato ma unban immediato fallito: togli il ban manualmente.`,
      "Red",
    );
  }
  await makeCase(client, message, "SOFTBAN", userId, reason, null);
  return successReply(message, formatTargetLabel(resolvedUser), "was softbanned", reason, "softban");
}

async function runKick(message?, args?, client?) {
  const { user, member, userId } = await pickUser(message, args, 0);
  if (!member || !userId) {
    const helpEmbed = new EmbedBuilder()
      .setColor("#3498DB")
      .setDescription(
        ["**Comando: +kick**", "", "**Descrizione:** Espelle un utente dal server.", "**Cooldown:** 3 secondi", "**Uso:**", "+kick [utente] [motivo]", "**Esempio:**", "+kick @utente Regolamento non rispettato"].join("\n"),
      );
    return message.channel.send({ embeds: [helpEmbed] }).catch(() => null);
  }
  const guard = await validateModerationTarget(message, member, "kick", userId);
  if (!guard.ok) return reply(message, client, "Kick", guard.error, "Red");
  const reason = reasonFrom(args, 1, "");
  if (!reason || !reason.trim()) {
    return reply(message, client, "Kick", `${E.VC_Lock} Il motivo è obbligatorio per il kick. Uso: \`+kick [utente] [motivo]\``, "Red");
  }
  const dmUser = user || member.user || (await message.client.users.fetch(userId).catch(() => null));
  await sendModerationDm({
    user: dmUser,
    guildId: message.guild.id,
    guildName: message.guild.name,
    action: "kick",
    reason,
  });
  markBotModerationAction(message.guild.id, userId, "kick");
  const ok = await member.kick(reason).then(() => true).catch(() => false);
  if (!ok) return reply(message, client, "Kick", "Operazione fallita.", "Red");
  await makeCase(client, message, "KICK", userId, reason);
  return successReply(message, formatTargetLabel(member.user || { id: userId }), "was kicked", reason, "kick");
}

async function runMute(message?, args?, client?) {
  const { user, member, userId } = await pickUser(message, args, 0);
  if (!member || !userId) {
    const helpEmbed = new EmbedBuilder()
      .setColor("#3498DB")
      .setDescription(
        ["**Comando: +mute**", "", "**Descrizione:** Silenzia un utente per un tempo definito.", "**Cooldown:** 3 secondi", "**Uso:**", "+mute [utente] [durata] [motivo]", "**Esempio:**", "+mute @utente 10m Spam", "+mute @utente 1d Flood", "", ""].join("\n"),
      );
    return message.channel.send({ embeds: [helpEmbed] }).catch(() => null);
  }
  const guard = await validateModerationTarget(message, member, "mute", userId);
  if (!guard.ok) return reply(message, client, "Mute", guard.error, "Red");
  const durationRaw = String(args[1] || "").trim();
  if (!durationRaw) {
    return message.channel
      .send({
        embeds: [
          new EmbedBuilder()
            .setColor("#ED4245")
            .setDescription(`${E.cancel} Devi specificare una durata per il mute.`),
        ],
      })
      .catch(() => null);
  }
  const duration = parseDynoMuteDuration(durationRaw);
  const maxMuteMs = 14 * 24 * 60 * 60 * 1000;
  if (!duration || duration > maxMuteMs) {
    return message.channel
      .send({
        embeds: [
          new EmbedBuilder()
            .setColor("#ED4245")
            .setDescription(
              `${E.cancel} Usa una durata valida inferiore a 14 giorni (esempio: 3m, 2h, 1d).`,
            ),
        ],
      })
      .catch(() => null);
  }
  const reason = reasonFrom(args, 2, "");
  let requireReason = true;
  try {
    const { getTenantModerationExtras } = require("../../../../MultiGuild/core/tenantModerationSettings") as typeof import("../../../../MultiGuild/core/tenantModerationSettings");
    const extras = await getTenantModerationExtras(message.guild.id);
    requireReason = extras?.requireReason !== false;
  } catch (_) {}
  if (requireReason && (!reason || !reason.trim())) {
    return reply(message, client, "Mute", "Il motivo è obbligatorio per il mute. Uso: `+mute [utente] [durata] [motivo]`", "Red");
  }
  let useDiscordTimeout = true;
  try {
    const { getTenantModerationExtras } = require("../../../../MultiGuild/core/tenantModerationSettings") as typeof import("../../../../MultiGuild/core/tenantModerationSettings");
    const extras = await getTenantModerationExtras(message.guild.id);
    useDiscordTimeout = extras?.useDiscordTimeout !== false;
  } catch (_) {}
  try {
    const { captureMuteRoleSnapshot } = require("../../services/mutedMirrorRoleService") as typeof import("../../services/mutedMirrorRoleService");
    await captureMuteRoleSnapshot(member, { reason: "Timeout Discord / +mute (pre-timeout)" });
  } catch (err) {
    global.logger?.warn?.("[mute] pre-timeout snapshot:", err?.message || err);
  }
  markBotModerationAction(message.guild.id, userId, "mute");
  let ok = false;
  if (useDiscordTimeout) {
    ok = await member.timeout(duration, reason).then(() => true).catch(() => false);
  } else {
    const mutedRoleId = resolveGuildMutedRoleId(message.guild);
    if (mutedRoleId) {
      ok = await member.roles.add(mutedRoleId, reason).then(() => true).catch(() => false);
    }
    if (!ok) {
      ok = await member.timeout(duration, reason).then(() => true).catch(() => false);
    }
  }
  if (!ok) return reply(message, client, "Mute", "Operazione fallita.", "Red");
  try {
    const { applyActiveMuteMirror } = require("../../services/mutedMirrorRoleService") as typeof import("../../services/mutedMirrorRoleService");
    const fresh = (await message.guild.members.fetch(userId).catch(() => null)) || member;
    await applyActiveMuteMirror(fresh, { reason: "Timeout Discord / +mute" });
  } catch (err) {
    global.logger?.warn?.("[mute] active mirror after timeout:", err?.message || err);
  }
  await sendModerationDm({
    user,
    guildId: message.guild.id,
    guildName: message.guild.name,
    action: "mute",
    reason,
    durationText: formatDuration(duration),
  });
  await makeCase(client, message, "MUTE", userId, reason, duration);
  return successReply(message, formatTargetLabel(member.user || { id: userId }), "was muted", reason, "mute");
}

async function runUnmute(message?, args?, client?) {
  const { user, member, userId } = await pickUser(message, args, 0);
  if (!member || !userId) return reply(message, client, "Unmute", "Uso: `+unmute @utente [motivo]`.", "Red");
  const guard = await validateModerationTarget(message, member, "unmute", userId);
  if (!guard.ok) return reply(message, client, "Unmute", guard.error, "Red");
  const reason = reasonFrom(args, 1);
  markBotModerationAction(message.guild.id, userId, "unmute");
  let ok = await member.timeout(null, reason).then(() => true).catch(() => false);
  const mutedRoleId = resolveGuildMutedRoleId(message.guild);
  if (mutedRoleId && member.roles.cache.has(mutedRoleId)) {
    const roleRemoved = await member.roles.remove(mutedRoleId, reason).then(() => true).catch(() => false);
    ok = ok || roleRemoved;
  }
  if (!ok) return reply(message, client, "Unmute", "Operazione fallita.", "Red");
  try {
    const { restoreRolesAfterCommunicationTimeoutEnd } = require("../../services/mutedMirrorRoleService") as typeof import("../../services/mutedMirrorRoleService");
    const fresh = (await message.guild.members.fetch(userId).catch(() => null)) || member;
    await restoreRolesAfterCommunicationTimeoutEnd(fresh, {
      reason: `Unmute manuale da ${message.author.id}`,
      wasUnmuteFlow: true,
      client: message.client,
    });
  } catch (err) {
    global.logger?.warn?.("[unmute] role restore after timeout:", err?.message || err);
  }
  await sendModerationDm({
    user,
    guildId: message.guild.id,
    guildName: message.guild.name,
    action: "unmute",
    reason,
  });
  const openMutes = await findOpenCases(message.guild.id, userId, "MUTE");
  for (const item of openMutes) {
    await closeCasePersist(item, `Unmute manuale da ${message.author.id}`);
  }
  await makeCase(client, message, "UNMUTE", userId, reason);
  return successReply(message, formatTargetLabel(member.user || { id: userId }), "was unmuted", reason, "unmute");
}

async function runUnban(message?, args?, client?) {
  const raw = String(args[0] || "").trim();
  if (!raw) {
    const helpEmbed = new EmbedBuilder()
      .setColor("#3498DB")
      .setDescription(
        ["**Comando: +unban**", "", "**Descrizione:** Revoca il ban di un utente.", "**Cooldown:** 5 secondi", "**Uso:**", "+unban [utente] (motivo opzionale)", "**Esempio:**", "+unban 155037590859284481 Appello accettato", "+unban @username Appello accettato", "+unban username Appello accettato"].join("\n"),
      );
    return message.channel.send({ embeds: [helpEmbed] }).catch(() => null);
  }
  const { userId: id, banInfo: resolvedBanInfo } = await resolveBanTarget(message, raw);
  if (!id) return reply(message, client, "Unban", `${E.VC_Lock} Utente bannato non trovato (usa tag, ID o username).`, "Red");
  const reason = reasonFrom(args, 1);
  const banInfo = resolvedBanInfo || (await message.guild.bans.fetch(id).catch(() => null));
  const targetUser = banInfo?.user || (await message.client.users.fetch(id).catch(() => null));
  markBotModerationAction(message.guild.id, id, "unban");
  const ok = await message.guild.bans.remove(id, reason).then(() => true).catch(() => false);
  if (!ok) return reply(message, client, "Unban", "Operazione fallita.", "Red");
  await sendModerationDm({
    user: targetUser,
    guildId: message.guild.id,
    guildName: message.guild.name,
    action: "unban",
    reason,
  });
  const openBans = await findOpenCases(message.guild.id, id, "BAN");
  for (const item of openBans) {
    await closeCasePersist(item, `Unban manuale da ${message.author.id}`);
  }
  await makeCase(client, message, "UNBAN", id, reason);
  const subject = formatTargetLabel(banInfo?.user || { id });
  return successReply(message, subject, "was unbanned", reason, "unban");
}

export = { runBan, runSoftban, runKick, runMute, runUnmute, runUnban };
