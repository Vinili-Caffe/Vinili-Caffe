const { MessageFlags, EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { E } = require("../../../../shared/emojis/emojiCatalog") as typeof import("../../../../shared/emojis/emojiCatalog");
const {
  resolveTraduciLang,
  traduciLangLabel,
  supportedTraduciLangHint,
} = require("../../utils/traduciLang") as typeof import("../../utils/traduciLang");
const {
  translateAuto,
} = require("../../../site/http/siteTranslateApi") as typeof import("../../../site/http/siteTranslateApi");

const EPHEMERAL = MessageFlags.Ephemeral;
const PREFIX = "traduci_m:";
const IN_LANG = "traduci_lang";
const MAX_EMBED = 3900;

function extractMessageText(message?) {
  const content = String(message?.content || "").trim();
  if (content) return content;
  const embeds = Array.isArray(message?.embeds) ? message.embeds : [];
  for (const emb of embeds) {
    const parts = [emb?.description, emb?.title, emb?.footer?.text]
      .map((x) => String(x || "").trim())
      .filter(Boolean);
    if (parts.length) return parts.join("\n");
  }
  return "";
}

function clip(text?, max = MAX_EMBED) {
  const s = String(text || "");
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

async function handleTraduciModal(interaction?) {
  const customId = String(interaction?.customId || "");
  if (!customId.startsWith(PREFIX)) return false;
  if (!interaction.guild) {
    await interaction.reply({
      content: `${E.VC_Cross} Disponibile solo nel server.`,
      flags: EPHEMERAL,
    });
    return true;
  }

  const parts = customId.split(":");
  const actorId = parts[1];
  const channelId = parts[2];
  const messageId = parts[3];
  if (String(interaction.user?.id || "") !== String(actorId || "")) {
    await interaction.reply({
      content: `${E.VC_Cross} Questa richiesta non è tua.`,
      flags: EPHEMERAL,
    });
    return true;
  }

  const langRaw = String(interaction.fields?.getTextInputValue?.(IN_LANG) || "").trim();
  const lang = resolveTraduciLang(langRaw);
  if (!lang) {
    await interaction.reply({
      content: `${E.VC_Cross} Lingua non riconosciuta.\nUsa: ${supportedTraduciLangHint()}`,
      flags: EPHEMERAL,
    });
    return true;
  }

  await interaction.deferReply({ flags: EPHEMERAL });

  let message = null;
  try {
    const channel =
      interaction.guild.channels.cache.get(channelId) ||
      (await interaction.guild.channels.fetch(channelId).catch(() => null));
    if (channel?.isTextBased?.()) {
      message = await channel.messages.fetch(messageId).catch(() => null);
    }
  } catch {
    message = null;
  }
  if (!message) {
    await interaction.editReply({
      content: `${E.VC_Cross} Non riesco più a leggere quel messaggio.`,
    });
    return true;
  }

  const sourceText = extractMessageText(message);
  if (!sourceText) {
    await interaction.editReply({
      content: `${E.VC_Cross} Il messaggio non ha più testo traducibile.`,
    });
    return true;
  }

  const result = await translateAuto(sourceText.slice(0, 4500), lang);
  if (!result?.translation) {
    await interaction.editReply({
      content: `${E.VC_Cross} Traduzione non disponibile al momento. Riprova tra poco.`,
    });
    return true;
  }

  const detected = traduciLangLabel(result.detected);
  const target = traduciLangLabel(lang);
  const jump = message.url || null;

  const embed = new EmbedBuilder()
    .setColor(0xffcb05)
    .setTitle(`${E.vegax || ""} Traduzione`.trim())
    .setDescription(clip(result.translation))
    .addFields(
      { name: "Rilevata", value: detected, inline: true },
      { name: "Verso", value: target, inline: true },
    )
    .setFooter({
      text: `Richiesta da ${interaction.user?.username || "utente"}`,
    });
  if (jump) embed.setURL(jump);

  await interaction.editReply({ embeds: [embed] });
  return true;
}

export = { handleTraduciModal };
