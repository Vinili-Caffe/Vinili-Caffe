const { PermissionFlagsBits } = require("discord.js") as typeof import("discord.js");
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getGuildMemberCached } = require("../../../shared/discord/interactionEntityCache") as typeof import("../../../shared/discord/interactionEntityCache");
const { isChannelInTicketCategory } = require("../../../MultiGuild/tickets/discord/ticketCategoryUtils") as typeof import("../../../MultiGuild/tickets/discord/ticketCategoryUtils");
const { isAutomodExemptChannel } = require("../utils/automodChannelExemptions") as typeof import("../utils/automodChannelExemptions");

/** Dopo strip invisibili / trim: `# Titolo` … `###### Titolo` (anche nbsp / ideographic space). */
const DISCORD_HEADING_LINE_RE = /^#{1,6}[\t\f\v \u00a0\u3000]+/;
const DISCORD_HEADING_FULLWIDTH_RE = /^＃{1,6}[\t\f\v \u00a0\u3000]+/;
const INVISIBLE_RE = /[\u200B-\u200D\uFEFF\u2060\u180E]/g;
const PATRON_ROLE_ID = String(IDs.roles?.Patron || "").trim();
const BLOGGER_ROLE_ID = String(IDs.roles?.Blogger || "").trim();

function stripTripleBacktickFences(text?) {
  return String(text || "").replace(/```[\s\S]*?```/g, "");
}

function normalizeHeadingSource(content?) {
  return stripTripleBacktickFences(String(content || "").replace(/\r\n/g, "\n").replace(INVISIBLE_RE, ""));
}

function discordMessageUsesHeadingMarkdown(content?) {
  const raw = normalizeHeadingSource(content);
  if (!raw) return false;
  for (const line of raw.split("\n")) {
    const t = line.trimStart();
    if (DISCORD_HEADING_LINE_RE.test(t) || DISCORD_HEADING_FULLWIDTH_RE.test(t)) return true;
  }
  return false;
}

function memberHasRole(member?, roleId?) {
  const id = String(roleId || "").trim();
  if (!id || !member?.roles?.cache) return false;
  if (member.roles.cache.has(id)) return true;
  try {
    return Boolean(member.roles.resolve?.(id));
  } catch {
    return false;
  }
}

function memberHasPatronRole(member?) {
  return memberHasRole(member, PATRON_ROLE_ID);
}

function memberHasBloggerRole(member?) {
  return memberHasRole(member, BLOGGER_ROLE_ID);
}

function memberHasAdministrator(member?) {
  try {
    return Boolean(member?.permissions?.has?.(PermissionFlagsBits.Administrator));
  } catch {
    return false;
  }
}

async function resolveMemberForHeadingGate(message?) {
  const guild = message.guild;
  const userId = message.author?.id;
  if (!guild || !userId) return null;
  // preferFresh: ruoli aggiornati (Patron appena tolto/messo)
  const fresh = await getGuildMemberCached(guild, userId, { preferFresh: true }).catch(() => null);
  if (fresh) return fresh;
  if (message.member) return message.member;
  return getGuildMemberCached(guild, userId).catch(() => null);
}

async function maybeBlockDiscordHeadingMarkdown(message?) {
  if (!message?.guild || message.system) return false;
  if (String(message.guild.id) === String(IDs.guilds?.test || "")) return false;
  if (message.author?.bot || message.webhookId) return false;
  // edit parziale senza content: non decidere
  if (message.content == null) return false;
  const channel = message.channel;
  if (!channel?.isTextBased?.()) return false;
  if (isChannelInTicketCategory(channel)) return false;
  /* approvals + altri canali automod-exempt (anche post forum via parentId) */
  if (isAutomodExemptChannel(channel, message.guild, message.client)) return false;
  if (!discordMessageUsesHeadingMarkdown(message.content)) return false;

  const member = await resolveMemberForHeadingGate(message);
  // Patron / Admin / Blogger (post approvals con # titoli)
  if (
    member &&
    (memberHasPatronRole(member) ||
      memberHasAdministrator(member) ||
      memberHasBloggerRole(member))
  ) {
    return false;
  }

  const deleted = await message.delete().catch((err?) => {
    global.logger?.warn?.("[HEADING BLOCK] delete failed", {
      guildId: String(message.guild?.id || ""),
      channelId: String(message.channelId || ""),
      userId: String(message.author?.id || ""),
      code: err?.code,
      message: String(err?.message || err || ""),
    });
    return null;
  });
  return Boolean(deleted);
}

export = {
  maybeBlockDiscordHeadingMarkdown,
};
