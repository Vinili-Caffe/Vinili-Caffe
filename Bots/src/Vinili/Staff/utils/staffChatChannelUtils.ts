const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getStaffChatThreadIds } = require("../../Community/services/globalSettingsBucket") as typeof import("../../Community/services/globalSettingsBucket");
const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
const {
  ensureStaffCmdsThreadIdsHydrated,
  isStaffCmdsManagedCommandsThread,
  staffCmdsChannelId,
  partnerCmdsChannelId,
} = require("./staffCmdsChannelUtils") as typeof import("./staffCmdsChannelUtils");

function staffChatChannelId() {
  return String(IDs.channels?.staffChat || "").trim();
}

function partnersChatChannelId() {
  return String(IDs.channels?.partnersChat || "").trim();
}

function bloggersChatChannelId() {
  return String(IDs.channels?.bloggersChat || "").trim();
}

function isChannelOrThreadUnderStaffChat(channel?) {
  const chat = staffChatChannelId();
  if (!channel) return false;
  const id = String(channel.id);
  if (chat && id === chat) return true;
  if (typeof channel.isThread === "function" && channel.isThread()) {
    const parent = String(channel.parentId || "");
    if (chat && parent === chat) return true;
  }
  return false;
}

async function resolveTextChannelById(client?, channelId?) {
  const id = String(channelId || "").trim();
  if (!id) return null;
  const resolved =
    client?.channels?.cache?.get(id) || (await client?.channels?.fetch(id).catch(() => null));
  return resolved?.isTextBased?.() ? resolved : null;
}

/** Chat Partner Manager: canale dedicato (fallback legacy thread BotState). */
async function resolveStaffChatPmThread(client?) {
  const channelId = partnersChatChannelId();
  if (channelId) {
    const ch = await resolveTextChannelById(client, channelId);
    if (ch) return ch;
  }
  const ids = await getStaffChatThreadIds();
  const threadId = String(ids?.pm || "").trim();
  if (!threadId) return null;
  return resolveTextChannelById(client, threadId);
}

/** Chat Blogger: canale dedicato (fallback legacy thread BotState). */
async function resolveStaffChatBloggerChannel(client?) {
  const channelId = bloggersChatChannelId();
  if (channelId) {
    const ch = await resolveTextChannelById(client, channelId);
    if (ch) return ch;
  }
  const ids = await getStaffChatThreadIds();
  const threadId = String(ids?.blogger || "").trim();
  if (!threadId) return null;
  return resolveTextChannelById(client, threadId);
}

async function staffChatCommandsDeniedReplyContent(channel?) {
  if (!isChannelOrThreadUnderStaffChat(channel)) return null;
  await ensureStaffCmdsThreadIdsHydrated().catch(() => {});
  if (await isStaffCmdsManagedCommandsThread(channel)) return null;
  const partnerCmds = partnerCmdsChannelId();
  const staffCmdsId = staffCmdsChannelId();
  const staffChatId = staffChatChannelId();
  const hint = partnerCmds
    ? ` Usa <#${partnerCmds}> per i comandi Partner Manager, o un thread **Comandi** High sotto <#${staffCmdsId || "staff-cmds"}>.`
    : staffCmdsId
      ? ` Usa un thread **Comandi** sotto <#${staffCmdsId}>.`
      : " Usa un thread **Comandi** sotto #staff-cmds.";
  const chatHint = staffChatId ? ` (non nei thread **Chat** sotto <#${staffChatId}>).` : ".";
  return (
    `${E.vegax} I comandi staff vanno usati solo nei canali/thread **Comandi**,` +
    chatHint +
    hint
  );
}

export = {
  staffChatChannelId,
  partnersChatChannelId,
  bloggersChatChannelId,
  isChannelOrThreadUnderStaffChat,
  resolveStaffChatPmThread,
  resolveStaffChatBloggerChannel,
  staffChatCommandsDeniedReplyContent,
};
