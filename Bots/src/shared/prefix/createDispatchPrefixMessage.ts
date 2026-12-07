const { PermissionFlagsBits } = require("discord.js") as typeof import("discord.js");

const USER_MENTION_PREFIX_REGEX = /^<@!?\d+>/;
const STAFF_BYPASS_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
];

/**
 * Guild prefix entry: mention→prefix normalize + official handler.
 * @param {object} options
 * @param {(ctx) => any} options.handleOfficialPrefixMessage
 * @param {object} options.ids
 * @param {(guild, userId) => Promise<any>} [options.getCachedOrFetchMember]
 * @param {number} [options.defaultPrefixFallback]
 */
function createDispatchPrefixMessage(options: Record<string, any> = {}) {
  const handleOfficialPrefixMessage = options.handleOfficialPrefixMessage;
  const getCachedOrFetchMember = options.getCachedOrFetchMember || null;

  function hasAnyStaffBypassPermission(permissions?) {
    if (!permissions || typeof permissions.has !== "function") return false;
    return STAFF_BYPASS_PERMISSIONS.some((perm?) => permissions.has(perm));
  }

  function getBotMentionPrefixRegex(client?) {
    const botId = String(client?.user?.id || "");
    if (!/^\d+$/.test(botId)) return null;
    return new RegExp(`^<@!?${botId}>`);
  }

  /* dismesso: non rispondiamo più ai comandi col prefix sbagliato */
  async function maybeSendWrongPrefixHint() {
    return false;
  }

  async function dispatchPrefixMessage(message?, client?) {
    if (!message?.guild || message.author?.bot) return false;
    const content = (message.content || "").trim();
    if (!content) return false;
    const safePrefix =
      String(client?.config?.prefix || options.defaultPrefixFallback || "-").trim() || "-";

    let startsWithPrefix = content.startsWith(safePrefix);
    const botMentionPrefixRegex = getBotMentionPrefixRegex(client);
    const startsWithBotMention = Boolean(botMentionPrefixRegex?.test(content));

    if (!startsWithPrefix && USER_MENTION_PREFIX_REGEX.test(content) && !startsWithBotMention) {
      return false;
    }
    if (!startsWithPrefix && !startsWithBotMention) {
      return false;
    }
    if (!startsWithPrefix && startsWithBotMention) {
      try {
        message.content = content
          .replace(botMentionPrefixRegex, safePrefix)
          .replace(/\s+/g, " ")
          .trim();
      } catch (e) {
        global.logger?.warn?.("[PREFIX] mention normalize failed:", e?.message || e);
        return false;
      }
    }

    try {
      await handleOfficialPrefixMessage({
        message,
        resolvedClient: client,
        defaultPrefix: safePrefix,
        overrideCommand: null,
        maybeSendWrongPrefixHint,
        getCachedOrFetchMember,
        hasAnyStaffBypassPermission,
      });
    } catch (err) {
      global.logger?.error?.("[PREFIX] handleOfficialPrefixMessage:", err);
    }
    return true;
  }

  return { dispatchPrefixMessage, maybeSendWrongPrefixHint, hasAnyStaffBypassPermission };
}

export = { createDispatchPrefixMessage };
