const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getStaffChatThreadIds, getStaffCmdsThreadIds } = require("../../Community/services/globalSettingsBucket") as typeof import("../../Community/services/globalSettingsBucket");
const { applyPronounGenderToTextForMember } = require("../../Community/utils/pronounGenderUtils") as typeof import("../../Community/utils/pronounGenderUtils");
const { resolveStaffChatPmThread, resolveStaffChatBloggerChannel } = require("./staffChatChannelUtils") as typeof import("./staffChatChannelUtils");
const { getGuildChannelCached } = require("../../../shared/discord/interactionEntityCache") as typeof import("../../../shared/discord/interactionEntityCache");
const { siteWorkflowUrl } = require("../../site/http/discordWorkflowUiGate") as typeof import("../../site/http/discordWorkflowUiGate");

const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
function buildHelperStaffWelcomeBody() {
  const staffNews = String(IDs.channels?.staffNews || "").trim();
  const lines = [
    `# Benvenutx nello staff ${E.VC_Staff}`,
    "",
    `> **Per iniziare al meglio controlla:** ${E.VC_id}`,
  ];
  lines.push(`${E.VC_DoubleReply} Guida staff: ${siteWorkflowUrl("guida")}`);
  if (staffNews) lines.push(`${E.VC_DoubleReply} News staff: <#${staffNews}>`);
  lines.push(
    `${E.VC_DoubleReply} Area Staff: ${siteWorkflowUrl("staff")}`,
    "",
    `__Per qualsiasi cosa l'High Staff è disponibile__ ${E.VC_Staff}`,
  );
  return lines.join("\n");
}

function buildStaffWelcomeContent(member?, body?) {
  const user = member?.user || member;
  const mention = user?.id ? `<@${user.id}>` : String(user || "");
  return applyPronounGenderToTextForMember(`${mention}\n${body}`, member);
}

async function buildPartnerManagerWelcomeBody() {
  const partnersChat = String(IDs.channels?.partnersChat || "").trim();
  const partnerCmds = String(IDs.channels?.partnerCmds || "").trim();
  const [chatIds, cmdsIds] = await Promise.all([getStaffChatThreadIds(), getStaffCmdsThreadIds()]);
  const lines = [
    `# Benvenutx nei Partner Manager ${E.VC_PartnerManager}`,
    "",
    `> **Per iniziare al meglio controlla:** ${E.VC_id}`,
  ];
  const chatId = partnersChat || chatIds.pm;
  const cmdsId = partnerCmds || cmdsIds.pm;
  if (chatId) lines.push(`${E.VC_DoubleReply} Chat PM: <#${chatId}>`);
  if (cmdsId) lines.push(`${E.VC_DoubleReply} Comandi PM: <#${cmdsId}>`);
  lines.push(`${E.VC_DoubleReply} Guida staff: ${siteWorkflowUrl("guida")}`);
  lines.push(
    `${E.VC_DoubleReply} Profilo e shop PM sul sito: ${siteWorkflowUrl("staff")}`,
    `${E.VC_Reply} Punti tolti PM: ${siteWorkflowUrl("puntiTolti")}`,
    "",
    `__Per qualsiasi cosa l'High Staff è disponibile__ ${E.VC_Staff}`,
  );
  return lines.join("\n");
}

async function resolvePartnerManagerWelcomeChannel(client?, guild?) {
  const channel = await resolveStaffChatPmThread(client);
  if (channel?.isTextBased?.()) return channel;
  const staffChatId = String(IDs.channels?.staffChat || "").trim();
  if (guild && staffChatId) {
    const parent =
      guild.channels.cache.get(staffChatId) || (await getGuildChannelCached(guild, staffChatId).catch(() => null));
    if (parent?.isTextBased?.()) return parent;
  }
  return null;
}

async function sendPartnerManagerWelcome(clientOrChannel?, member?) {
  const client = clientOrChannel?.client || clientOrChannel;
  const guild = member?.guild;
  const channel = await resolvePartnerManagerWelcomeChannel(client, guild);
  if (!channel?.isTextBased?.()) return;
  const body = await buildPartnerManagerWelcomeBody();
  await channel
    .send({ content: buildStaffWelcomeContent(member, body) })
    .catch(() => null);
}

async function sendHelperWelcome(staffChannel?, member?) {
  if (!staffChannel?.isTextBased?.()) return;
  await staffChannel
    .send({ content: buildStaffWelcomeContent(member, buildHelperStaffWelcomeBody()) })
    .catch(() => null);
}

function buildBloggerWelcomeBody() {
  const forumId = String(IDs.channels?.approvazioneArticoli || IDs.channels?.automodExemptExtra || "").trim();
  const bloggersChat = String(IDs.channels?.bloggersChat || "").trim();
  const lines = [
    `# Benvenutx nei Blogger ${E.VC_Blogger}`,
    "",
    `> **Per iniziare al meglio controlla:** ${E.VC_id}`,
  ];
  if (bloggersChat) lines.push(`${E.VC_DoubleReply} Chat Blogger: <#${bloggersChat}>`);
  if (forumId) lines.push(`${E.VC_DoubleReply} Forum articoli: <#${forumId}>`);
  lines.push(
    `${E.VC_Reply} Guida Blogger: ${siteWorkflowUrl("guida")}`,
    `__Per qualsiasi cosa l'High Staff è disponibile__ ${E.VC_Staff}`,
  );
  return lines.join("\n");
}

async function resolveBloggerWelcomeChannel(client?, guild?) {
  const channel = await resolveStaffChatBloggerChannel(client);
  if (channel?.isTextBased?.()) return channel;
  const staffChatId = String(IDs.channels?.staffChat || "").trim();
  if (guild && staffChatId) {
    const parent =
      guild.channels.cache.get(staffChatId) || (await getGuildChannelCached(guild, staffChatId).catch(() => null));
    if (parent?.isTextBased?.()) return parent;
  }
  return null;
}

async function sendBloggerWelcome(clientOrChannel?, member?) {
  const client = clientOrChannel?.client || clientOrChannel;
  const guild = member?.guild;
  const channel = await resolveBloggerWelcomeChannel(client, guild);
  if (!channel?.isTextBased?.()) return;
  await channel
    .send({ content: buildStaffWelcomeContent(member, buildBloggerWelcomeBody()) })
    .catch(() => null);
}

export = { sendPartnerManagerWelcome, sendHelperWelcome, sendBloggerWelcome };
