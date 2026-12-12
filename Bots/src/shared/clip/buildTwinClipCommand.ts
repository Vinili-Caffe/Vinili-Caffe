"use strict";

const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { safeMessageReply } = require("../discord/replyRuntime") as typeof import("../discord/replyRuntime");
const { EPHEMERAL_TTL_SHORT_MS, scheduleMessageDeletion } = require("../utils/ephemeralMessageTtl") as typeof import("../utils/ephemeralMessageTtl");
const { TENANT_EMBED_COLOR } = require("../../MultiGuild/utils/tenantEmbedBranding") as typeof import("../../MultiGuild/utils/tenantEmbedBranding");
const { isTenantBoardFeatureEnabledSync } = require("../../MultiGuild/core/tenantGuildSettings") as typeof import("../../MultiGuild/core/tenantGuildSettings");
const { parseClipDurationSec } = require("../../Vinili/Community/services/voiceClipService") as typeof import("../../Vinili/Community/services/voiceClipService");
const { exportTwinClipForPublish } = require("./twinClipExport") as typeof import("./twinClipExport");

const CLIP_DISABLED_MESSAGE = "Le clip sono disattivate su questo server.";
/* Caffè/Groove non possono usare le application emoji di Vinili → unicode */
const X = "❌";

function buildTwinClipCommand(opts: { sourceBot: "coffee" | "groove"; brandColor?: string } = { sourceBot: "coffee" }) {
  const sourceBot = opts.sourceBot === "groove" ? "groove" : "coffee";
  const pendingColor = String(opts.brandColor || TENANT_EMBED_COLOR);

  return {
    name: "clip",
    folder: "Community" as string,
    allowEmptyArgs: true,
    async execute(message?, args?) {
      if (!message?.guild) {
        return safeMessageReply(message, {
          embeds: [
            new EmbedBuilder()
              .setColor("Red")
              .setDescription(`${X} Questo comando funziona solo in un server.`),
          ],
          allowedMentions: { repliedUser: false },
        });
      }

      if (!isTenantBoardFeatureEnabledSync(message.guild.id, "clip")) {
        return safeMessageReply(message, {
          embeds: [
            new EmbedBuilder()
              .setColor("Red")
              .setDescription(`${X} ${CLIP_DISABLED_MESSAGE}`),
          ],
          allowedMentions: { repliedUser: false },
        });
      }

      const voiceChannel = message.member?.voice?.channel;
      if (!voiceChannel) {
        const warn = await safeMessageReply(message, {
          embeds: [
            new EmbedBuilder()
              .setColor("#ED4245")
              .setDescription(`${X} Devi essere in un canale vocale.`),
          ],
          allowedMentions: { repliedUser: false },
        });
        if (warn) scheduleMessageDeletion(warn, EPHEMERAL_TTL_SHORT_MS);
        return;
      }

      const parsed = parseClipDurationSec(args, message.client);
      if (!parsed.ok) {
        const fail = await safeMessageReply(message, {
          embeds: [
            new EmbedBuilder()
              .setColor("#ED4245")
              .setDescription(`${X} ${parsed.message}`),
          ],
          allowedMentions: { repliedUser: false },
        });
        if (fail) scheduleMessageDeletion(fail, EPHEMERAL_TTL_SHORT_MS);
        return;
      }

      const pending = await safeMessageReply(message, {
        embeds: [
          new EmbedBuilder()
            .setColor(pendingColor)
            .setDescription(`🎙️ Estrazione ultimi **${parsed.seconds}s** in corso…`),
        ],
        allowedMentions: { repliedUser: false },
      });

      const result = await exportTwinClipForPublish({
        guild: message.guild,
        requester: message.member || message.author,
        voiceChannel,
        client: message.client,
        seconds: parsed.seconds,
        sourceBot,
      });

      if (!result.ok) {
        const failEmbed = new EmbedBuilder()
          .setColor("#ED4245")
          .setDescription(`${X} ${result.message || "Clip non riuscita."}`);
        if (pending?.editable) {
          await pending.edit({ embeds: [failEmbed], components: [] }).catch(() => null);
          scheduleMessageDeletion(pending, EPHEMERAL_TTL_SHORT_MS);
          return;
        }
        const fail = await safeMessageReply(message, { embeds: [failEmbed], allowedMentions: { repliedUser: false } });
        if (fail) scheduleMessageDeletion(fail, EPHEMERAL_TTL_SHORT_MS);
        return;
      }

      const payload = {
        embeds: [result.ackEmbed as any],
        components: [],
        allowedMentions: { users: [message.author.id] },
      };

      if (pending?.editable) {
        await pending.edit(payload).catch(() => null);
        return;
      }

      await safeMessageReply(message, payload);
    },
  };
}

export = {
  buildTwinClipCommand,
};
