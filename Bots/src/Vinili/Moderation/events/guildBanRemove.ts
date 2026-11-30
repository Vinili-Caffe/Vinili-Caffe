const { AuditLogEvent, EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { buildAuditExtraLines } = require("../../Moderation/utils/channelRolesLogUtils") as typeof import("../../Moderation/utils/channelRolesLogUtils");
const { resolveModLogChannel, fetchRecentAuditEntry, formatResponsible, nowDiscordTs, } = require("../../Moderation/utils/modAuditLogUtils") as typeof import("../../Moderation/utils/modAuditLogUtils");
const { isViniliFullFeatureGuild } = require("../../../MultiGuild/core/guildFeatureScope") as typeof import("../../../MultiGuild/core/guildFeatureScope");
const { mirrorNativeModeration } = require("../services/discordNativeModerationMirror") as typeof import("../services/discordNativeModerationMirror");

const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
function sleep(ms?) {
  return new Promise((resolve?) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

async function resolveUnbanAuditEntry(guild?, targetUserId?, retries = 3, delayMs = 700) {
  for (let attempt = 0; attempt < retries; attempt += 1) {
    const entry=await fetchRecentAuditEntry(guild,AuditLogEvent.MemberBanRemove,(item?) => String(item?.target?.id||"")===String(targetUserId||""),);
    if (entry) return entry;
    if (attempt < retries - 1) await sleep(delayMs);
  }
  return null;
}

function normalizeReason(value?) {
  const text = String(value || "").trim();
  if (!text) return null;
  if (text.length <= 900) return text;
  return `${text.slice(0, 897)}...`;
}

export = {
  name: "guildBanRemove",
  async execute(ban?) {
    try {
      const guild = ban?.guild;
      if (!guild) return;
      if (!isViniliFullFeatureGuild(guild.id)) return;
      const targetId = String(ban?.user?.id || "");
      if (!targetId) return;

      let executor = null;
      let reason = normalizeReason(ban?.reason);
      const auditEntry = await resolveUnbanAuditEntry(guild, targetId);
      if (auditEntry?.executor) executor = auditEntry.executor;
      if (auditEntry?.reason) reason = normalizeReason(auditEntry.reason);

      const logChannel = await resolveModLogChannel(guild);
      if (logChannel?.isTextBased?.()) {
        const responsible = formatResponsible(executor);
        const targetLabel = ban.user ? `${ban.user}` : "sconosciuto";
        const embed = new EmbedBuilder()
          .setColor("#57F287")
          .setTitle(`${E.VC_User} Ban Removed`)
          .setDescription(
            [
              `${E.VC_User} **Ban per** ${targetLabel} **è stato rimosso**`,
              `${E.VC_Staff} **Responsabile:** ${responsible}`,
              `${E.VC_Clock} ${nowDiscordTs()}`,
              reason ? `${E.VC_reason} **Motivo:** ${reason}` : null,
              ...buildAuditExtraLines(auditEntry, ["reason"]),
            ]
              .filter(Boolean)
              .join("\n"),
          )
          .setFooter({ text: `ID: ${targetId}` })
          .setTimestamp();

        await logChannel.send({ embeds: [embed] }).catch(() => null);
      }

      if (ban?.user) {
        await mirrorNativeModeration({
          guild,
          user: ban.user,
          action: "unban",
          reason: reason || "",
          executor,
        });
      }

      try {
        const { autoClosePendingAppealsForUser } = require("../../site/staff/siteStaffAppealsRuntime") as typeof import("../../site/staff/siteStaffAppealsRuntime");
        void autoClosePendingAppealsForUser(guild, targetId, "unban").catch((err?) => {
          global.logger?.warn?.("[guildBanRemove] appeal auto-close unban:", targetId, err?.message || err);
        });
      } catch (_) {}
    } catch (error) {
      global.logger?.error?.("[guildBanRemove] failed:", error);
    }
  },
};
