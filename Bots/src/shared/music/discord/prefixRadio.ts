"use strict";

const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { safeMessageReply } = require("../../discord/replyRuntime") as typeof import("../../discord/replyRuntime");
const {
  startRadioInVoiceChannel,
  stopManualRadio,
  isSessionRadioActive,
  getTwinRadioPreference,
} = require("../services/musicAlwaysOn") as typeof import("../services/musicAlwaysOn");
const { botHonorsMusicAlwaysOn } = require("../musicBotHooks") as typeof import("../musicBotHooks");
const { buildRadioMenuPayload, currentStationLabel } = require("./radioStationUi") as typeof import("./radioStationUi");

function profileOf(opts: Record<string, any> = {}) {
  const prefix = String(opts.prefix || "+");
  const coffee = Boolean(opts.coffee);
  const brandColor = Number(opts.brandColor) || (coffee ? 0x6f4e37 : 0x826bc2);
  const X = "❌";
  return { prefix, coffee, brandColor, X };
}

async function replyEmbed(message?, color?, description?) {
  return safeMessageReply(message, {
    embeds: [new EmbedBuilder().setColor(color).setDescription(String(description || ""))],
    allowedMentions: { repliedUser: false },
  }).catch(() => null);
}

function isRadioLiveOnThisBot(guildId?) {
  if (isSessionRadioActive(guildId)) return true;
  if (!botHonorsMusicAlwaysOn()) return false;
  try {
    const VR = require("../../../MultiGuild/services/voiceRuntime") as typeof import("../../../MultiGuild/services/voiceRuntime");
    return VR.isMusicAlwaysOnActive(guildId);
  } catch (_) {
    return false;
  }
}

function createRadioCommand(opts: Record<string, any> = {}) {
  const p = profileOf(opts);
  const viniliOnlyMenu = botHonorsMusicAlwaysOn() && !p.coffee;

  return {
    name: "radio",
    description: viniliOnlyMenu
      ? "Apre il menu per cambiare la stazione radio (on/off dalla dashboard)."
      : "Radio: on/off e menu stazioni quando è attiva.",
    usage: viniliOnlyMenu ? `${p.prefix}radio` : `${p.prefix}radio [on|off]`,
    examples: viniliOnlyMenu
      ? [`${p.prefix}radio`]
      : [`${p.prefix}radio on`, `${p.prefix}radio`, `${p.prefix}radio off`],
    allowEmptyArgs: true,
    subcommands: viniliOnlyMenu ? [] : ["on", "off"],
    async execute(message?, args?) {
      if (!message?.guild) {
        return replyEmbed(message, 0xed4245, `${p.X} Solo in un server.`);
      }

      const guildId = message.guild.id;
      const sub = String(args?.[0] || "").trim().toLowerCase();

      if (!sub) {
        if (!isRadioLiveOnThisBot(guildId)) {
          if (viniliOnlyMenu || botHonorsMusicAlwaysOn()) {
            return replyEmbed(
              message,
              0xed4245,
              `${p.X} La radio non è attiva. Accendila dalla **dashboard Vocale**, poi \`${p.prefix}radio\` per cambiare stazione.`,
            );
          }
          return replyEmbed(
            message,
            0xed4245,
            `${p.X} La radio non è attiva. Usa \`${p.prefix}radio on\` nel vocale, poi \`${p.prefix}radio\` per le stazioni.`,
          );
        }
        const payload = buildRadioMenuPayload(guildId, message.author.id, 0, p.brandColor);
        return safeMessageReply(message, {
          ...payload,
          allowedMentions: { repliedUser: false },
        }).catch(() => null);
      }

      /* Vinili: on/off solo dashboard (anche tenant). */
      if (viniliOnlyMenu || botHonorsMusicAlwaysOn()) {
        return replyEmbed(
          message,
          0xed4245,
          `${p.X} Su Vinili la radio on/off si gestisce dalla **dashboard Vocale**. Usa \`${p.prefix}radio\` per cambiare stazione (solo se è già attiva).`,
        );
      }

      if (sub !== "on" && sub !== "off") {
        return replyEmbed(
          message,
          0xed4245,
          `${p.X} Usa \`${p.prefix}radio on\`, \`${p.prefix}radio\` o \`${p.prefix}radio off\`.`,
        );
      }

      if (sub === "off") {
        if (!isSessionRadioActive(guildId)) {
          return replyEmbed(message, 0xed4245, `${p.X} La radio non è attiva su questo bot.`);
        }
        const stopped = await stopManualRadio(message.client, guildId);
        if (!stopped.ok) {
          return replyEmbed(message, 0xed4245, `${p.X} ${stopped.message || "Uscita radio fallita."}`);
        }
        return replyEmbed(message, 0x2ecc71, "📻 Radio spenta: sono uscito dal vocale.");
      }

      /* on — solo Caffè/Groove; stazione locale (non quella di Vinili in dashboard). */
      if (isSessionRadioActive(guildId)) {
        return replyEmbed(
          message,
          0xed4245,
          `${p.X} La radio è già attiva. Usa \`${p.prefix}radio\` per cambiare stazione o \`${p.prefix}radio off\` per spegnerla.`,
        );
      }

      const voiceChannel = message.member?.voice?.channel;
      if (!voiceChannel?.isVoiceBased?.()) {
        return replyEmbed(message, 0xed4245, `${p.X} Entra in un canale vocale, poi \`${p.prefix}radio on\`.`);
      }

      const pref = getTwinRadioPreference(guildId) || { source: "radio", radioId: "rtl1025" };
      const started = await startRadioInVoiceChannel(message.client, guildId, voiceChannel, {
        radioId: pref.radioId,
        source: pref.source,
        textChannelId: message.channel?.id,
        ownerUserId: message.author.id,
      });

      if (!started.ok) {
        return replyEmbed(message, 0xed4245, `${p.X} ${started.message || "Radio non avviata."}`);
      }

      const label = started.label || currentStationLabel(guildId);
      return replyEmbed(
        message,
        0x2ecc71,
        `📻 Entrato in **${voiceChannel.name}** · in onda **${label}**.\nUsa \`${p.prefix}radio\` per cambiare stazione (solo chi l'ha avviata).`,
      );
    },
  };
}

function buildMusicRadioCommands(opts: Record<string, any> = {}) {
  return [createRadioCommand(opts)];
}

export = {
  createRadioCommand,
  buildMusicRadioCommands,
};
