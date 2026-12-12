const { EmbedBuilder, PermissionsBitField, UserFlagsBitField } = require("discord.js") as typeof import("discord.js");
const IDs = require("../../../Config/ids") as typeof import("../../../Config/ids");
const { safeMessageReply } = require("../../../../shared/discord/replyRuntime") as typeof import("../../../../shared/discord/replyRuntime");
const { getAutoModMemberSnapshot, isAutoModRoleExemptMember, } = require("../../services/automodService") as typeof import("../../services/automodService");
const{isWhitelistedExecutor,}=require("../../../Security/services/antiNukeService") as typeof import("../../../Security/services/antiNukeService");
const { memberDisplayName, memberLabelWithUsername, guildMemberDisplayAvatarUrlDynamic } = require("../../../../shared/discord/guildDiscordIdentity") as typeof import("../../../../shared/discord/guildDiscordIdentity");

const { E } = require("../../../../shared/emojis/emojiCatalog") as typeof import("../../../../shared/emojis/emojiCatalog");
function boolIcon(value?) {
  return value ? E.success : E.cancel;
}

function norm(text?) {
  return String(text || "").toLowerCase().trim();
}

async function resolveMember(message?, query?) {
  const mention = message.mentions?.members?.first();
  if (mention) return mention;
  const id = String(query || "").replace(/[<@!>]/g, "");
  if (/^\d{17,20}$/.test(id)) {
    const cached = message.guild.members.cache.get(id);
    if (cached) return cached;
    return message.guild.members.fetch(id).catch(() => null);
  }
  if (!query) return message.member;
  const target = norm(query);
  let found = message.guild.members.cache.find((m?) => {
    const username = norm(m.user?.username);
    const displayName = norm(m.displayName);
    const tag = norm(m.user?.tag);
    return username === target || displayName === target || tag === target;
  });
  if (!found && typeof message.guild.members.fetch === "function") {
    try {
      const fetched = await message.guild.members.fetch({ query: String(query).slice(0, 32), limit: 10 });
      found = fetched.find((m?) => {
        const u = norm(m.user?.username);
        const d = norm(m.displayName);
        return u === target || d === target;
      }) || fetched.first();
    } catch (_) {}
  }
  return found || message.member;
}

function badgeNames(userFlags?) {
  if (!userFlags) return [];
  const map=[[UserFlagsBitField.Flags.Staff,"Discord Staff"],[UserFlagsBitField.Flags.Partner,"Partner"],[UserFlagsBitField.Flags.Hypesquad,"HypeSquad"],[UserFlagsBitField.Flags.BugHunterLevel1,"Bug Hunter 1"],[UserFlagsBitField.Flags.BugHunterLevel2,"Bug Hunter 2"],[UserFlagsBitField.Flags.HypeSquadOnlineHouse1,"House Bravery"],[UserFlagsBitField.Flags.HypeSquadOnlineHouse2,"House Brilliance"],[UserFlagsBitField.Flags.HypeSquadOnlineHouse3,"House Balance"],[UserFlagsBitField.Flags.PremiumEarlySupporter,"Early Supporter"],[UserFlagsBitField.Flags.VerifiedDeveloper,"Verified Developer"],[UserFlagsBitField.Flags.ActiveDeveloper,"Active Developer"],[UserFlagsBitField.Flags.VerifiedBot,"Verified Bot"],];
  return map.filter(([flag]) => userFlags.has(flag)).map(([, label]) => label);
}

function dangerousPerms(member?) {
  const checks=[[PermissionsBitField.Flags.KickMembers,"Kick Members"],[PermissionsBitField.Flags.BanMembers,"Ban Members"],[PermissionsBitField.Flags.ManageChannels,"Manage Channels"],[PermissionsBitField.Flags.ManageGuild,"Manage Guild"],[PermissionsBitField.Flags.ManageMessages,"Manage Messages"],[PermissionsBitField.Flags.ManageRoles,"Manage Roles"],[PermissionsBitField.Flags.ModerateMembers,"Moderate Members"],[PermissionsBitField.Flags.Administrator,"Administrator"],];
  return checks
    .filter(([flag]) => member.permissions.has(flag))
    .map(([, label]) => label);
}

function wickPerms(guild?, member?, automodExempt?, antiNukeExempt?) {
  const isOwner = String(guild.ownerId || "") === String(member.id || "");
  const hasAdmin = member.permissions.has(PermissionsBitField.Flags.Administrator);
  const perms = [];
  if (isOwner) perms.push("Owner");
  if (antiNukeExempt) perms.push("Full Immunity");
  if (automodExempt) perms.push("Automod Immunity");
  if (member.permissions.has(PermissionsBitField.Flags.BanMembers)) perms.push("Ban Command");
  if (member.permissions.has(PermissionsBitField.Flags.KickMembers)) perms.push("Kick Command");
  if (member.permissions.has(PermissionsBitField.Flags.ModerateMembers)) perms.push("Timeout Command");
  return perms;
}

function rolesPreview(member?) {
  const roles=[...member.roles.cache.values()].filter((r?) => r.id!==member.guild.id).sort((a?,b?) => b.position-a.position);
  if (!roles.length) return "Nessuno";
  const top = roles.slice(0, 12).map((r?) => r.toString());
  const extra = roles.length - top.length;
  return extra > 0 ? `${top.join("  ")}  +${extra}` : top.join("  ");
}

function chunk(array?, size?) {
  const out = [];
  for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
  return out;
}

function buildStrikeButtons(ownerId?, targetId?, page?, totalPages?) {
  return require("../buttons/infoStrike").buildStrikeButtons(ownerId, targetId, page, totalPages);
}

export = {
  name: "info",
  aliases: ["whois"],
  allowEmptyArgs: true,
  async execute(message?, args?) {
    if (!message.guild) return;
    const member = await resolveMember(message, args.join(" "));
    if (!member) {
      await safeMessageReply(message, {
        content: "Utente non trovato.",
        allowedMentions: { repliedUser: false },
      });
      return;
    }

    const user = member.user;
    let flags = user.flags;
    if (!flags && typeof user.fetch === "function") {
      flags = (await user.fetch().catch(() => null))?.flags || user.flags || null;
    }

    const auto = await getAutoModMemberSnapshot(member);
    const antiNukeExempt = isWhitelistedExecutor(member.guild, member.id);
    const autoModExempt = isAutoModRoleExemptMember(member.guild, member);
    const dgPerms = dangerousPerms(member);
    const wkPerms = wickPerms(member.guild, member, autoModExempt, antiNukeExempt);
    const badges = badgeNames(flags);

    const createdTs = Math.floor(user.createdTimestamp / 1000);
    const joinedTs = Math.floor((member.joinedTimestamp || Date.now()) / 1000);

    const embed = new EmbedBuilder()
      .setColor(member.displayHexColor && member.displayHexColor !== "#000000" ? member.displayHexColor : "#e255ff")
      .setTitle(`Who is ${memberDisplayName(member)}?`)
      .setThumbnail(guildMemberDisplayAvatarUrlDynamic(member, { size: 256 }) || null)
      .setDescription(
        [
          "**General Informations:**",
          `${E.profile} **Name:** ${memberLabelWithUsername(member)}`,
          `${E.VC_Space}${E.rightDoubleArrow} ID: \`${member.id}\``,
          `${E.creation} **Creation:** <t:${createdTs}:R>`,
          `📅 **Join:** <t:${joinedTs}:R>`,
          `🎨 **Color:** \`${member.displayHexColor}\``,
          `🎮 **Discord Badges:** ${badges.length ? badges.join(", ") : "none"}`,
          "",
          "**Bot Informations:**",
          `🚨 **Suspicious?** ${boolIcon(auto.suspicious)}`,
          `${E.noDM} **Warn Points:** \`${auto.warnPoints}\``,
          `${E.alarm} **Active Strikes:** \`${auto.activeStrikes}\``,
          `🌡️ **Current Heat:** \`${Number(auto.heat || 0).toFixed(1)}%\``,
          `📌 **Whitelisted?**`,
          `${E.VC_Space}${E.rightDoubleArrow} Spam: ${boolIcon(auto.whitelist.spam)}`,
          `${E.VC_Space}${E.rightDoubleArrow} Ping: ${boolIcon(auto.whitelist.ping)}`,
          `${E.VC_Space}${E.rightDoubleArrow} Advertising: ${boolIcon(auto.whitelist.advertising)}`,
          `${E.VC_Space}${E.rightDoubleArrow} Quarantine: ${boolIcon(antiNukeExempt)}`,
          `${E.VC_Space}${E.rightDoubleArrow} Public Roles: ${boolIcon(antiNukeExempt)}`,
          "",
          "**Dangerous User:**",
          `💥 This user has dangerous permissions! ${boolIcon(dgPerms.length > 0)}`,
          dgPerms.length ? `${E.VC_Space}${E.rightDoubleArrow}${dgPerms.join("  ${E.VC_right_arrow}  ")}` : `${E.VC_Space}${E.rightDoubleArrow} none`,
          "",
          "**Bot Permissions:**",
          `🤖 This user has Bot permissions ${boolIcon(wkPerms.length > 0)}`,
          wkPerms.length ? `${E.VC_Space}${E.rightDoubleArrow}${wkPerms.join("  ${E.VC_right_arrow}  ")}` : `${E.VC_Space}${E.rightDoubleArrow} none`,
          "",
          "**Account Accessories:**",
          `☷ **Roles:** ${rolesPreview(member)}`,
          `🪝 **Webhooks:** ${boolIcon([IDs.bots.Wick, IDs.bots.Dyno, IDs.bots.Xenon].includes(member.id))}`,
        ].join("\n"),
      );

    const strikeItems=Array.isArray(auto.strikeReasons)?auto.strikeReasons.map((x?) => String(x||"").trim()).filter(Boolean):[];
    const strikePages = chunk(strikeItems, 5);
    const totalPages = 1 + strikePages.length;

    const buildPageEmbed=(pageIndex?) => {if(pageIndex<=0)return embed;const strikePageIndex=pageIndex-1;const strikeRows=(strikePages[strikePageIndex]||[]).map((item?,i?) => `\`${strikePageIndex*5+i+1}\` ${item}`,
      );
      const strikeEmbed=new EmbedBuilder(embed.data).setDescription(["**Active Strikes:**",...(strikeRows.length?strikeRows:["Nessuno strike disponibile."]),"",`Page: ${pageIndex + 1}/${totalPages}`,
          ].join("\n"),
        );
      return strikeEmbed;
    };

    const payload: Record<string, any>={embeds:[buildPageEmbed(0)],allowedMentions:{repliedUser:false,users:[]},};

    if (totalPages > 1) {
      payload.components = [buildStrikeButtons(message.author.id, member.id, 0, totalPages)];
      payload.content = `<@${message.author.id}>`;
      await safeMessageReply(message, payload);
      return;
    }

    await safeMessageReply(message, payload);
  },
};