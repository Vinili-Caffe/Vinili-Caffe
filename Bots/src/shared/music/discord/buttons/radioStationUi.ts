"use strict";

const {
  parseRadioCustomId,
  resolveStationValue,
  buildRadioMenuPayload,
  totalPages,
} = require("../radioStationUi") as typeof import("../radioStationUi");
const {
  switchManualRadioStation,
  notifyAlwaysOnConfigChanged,
  getRadioOwnerUserId,
  isSessionRadioActive,
} = require("../../services/musicAlwaysOn") as typeof import("../../services/musicAlwaysOn");
const {
  botHonorsMusicAlwaysOn,
  isCoffeeStyleProfile,
  getMusicBotHooks,
} = require("../../musicBotHooks") as typeof import("../../musicBotHooks");

function brandColorForClient(client?) {
  try {
    const profile = getMusicBotHooks()?.profile;
    if (isCoffeeStyleProfile(profile)) {
      return profile === "groove" ? 0xe255ff : 0xe255ff;
    }
  } catch (_) {}
  return 0x826bc2;
}

function isRadioLiveOnThisBot(guildId?) {
  if (isSessionRadioActive(guildId)) return true;
  if (!botHonorsMusicAlwaysOn()) return false;
  try {
    const VR = require("../../../../MultiGuild/services/voiceRuntime") as typeof import("../../../../MultiGuild/services/voiceRuntime");
    return VR.isMusicAlwaysOnActive(guildId);
  } catch (_) {
    return false;
  }
}

async function persistStationViniliOnly(guildId?, source?, radioId?) {
  if (!botHonorsMusicAlwaysOn()) return;
  const VR = require("../../../../MultiGuild/services/voiceRuntime") as typeof import("../../../../MultiGuild/services/voiceRuntime");
  const prev = await VR.getConfig(guildId, true);
  const always = { ...(prev.music?.alwaysOn || {}), source, radioId };
  await VR.saveConfig(guildId, { music: { alwaysOn: always } });
}

function canChangeStation(interaction?) {
  const guildId = interaction?.guild?.id;
  if (!isRadioLiveOnThisBot(guildId)) {
    return { ok: false as const, message: "La radio non è attiva su questo bot." };
  }
  /* Vinili: chiunque. Twin: solo chi ha fatto radio on. */
  if (botHonorsMusicAlwaysOn()) return { ok: true as const };
  const ownerId = getRadioOwnerUserId(guildId);
  const uid = String(interaction?.user?.id || "").trim();
  if (ownerId && uid && ownerId === uid) return { ok: true as const };
  if (!ownerId) return { ok: true as const };
  return {
    ok: false as const,
    message: "Su questo bot può cambiare stazione solo chi ha fatto entrare la radio.",
  };
}

export = {
  name: "radioStationUi",
  order: 41,
  match(interaction?) {
    if (!(interaction?.isButton?.() || interaction?.isStringSelectMenu?.())) return false;
    return Boolean(parseRadioCustomId(interaction.customId));
  },
  async execute(interaction?) {
    const parsed = parseRadioCustomId(interaction.customId);
    if (!parsed || !interaction.guild) {
      return interaction.reply({ content: "Menu radio non valido.", ephemeral: true }).catch(() => null);
    }

    const guildId = interaction.guild.id;
    const color = brandColorForClient(interaction.client);
    const pages = totalPages();

    if (!isRadioLiveOnThisBot(guildId)) {
      return interaction
        .reply({ content: "La radio non è più attiva su questo bot.", ephemeral: true })
        .catch(() => null);
    }

    if (parsed.action === "prev" || parsed.action === "next") {
      const nextPage =
        parsed.action === "prev"
          ? Math.max(0, parsed.page - 1)
          : Math.min(pages - 1, parsed.page + 1);
      const payload = buildRadioMenuPayload(guildId, parsed.authorId || interaction.user.id, nextPage, color);
      if (interaction.deferred || interaction.replied) {
        return interaction.editReply(payload).catch(() => null);
      }
      return interaction.update(payload).catch(() => null);
    }

    if (parsed.action === "pick" && interaction.isStringSelectMenu?.()) {
      const gate = canChangeStation(interaction);
      if (!gate.ok) {
        return interaction.reply({ content: gate.message, ephemeral: true }).catch(() => null);
      }

      const station = resolveStationValue(interaction.values?.[0]);
      if (!station) {
        return interaction.reply({ content: "Stazione non valida.", ephemeral: true }).catch(() => null);
      }

      await interaction.deferUpdate().catch(() => null);
      await persistStationViniliOnly(guildId, station.source, station.id).catch(() => null);

      let note = `Stazione impostata: **${station.label}**.`;
      const switched = await switchManualRadioStation(
        interaction.client,
        guildId,
        station.id,
        station.source,
      ).catch(() => null);

      if (switched?.ok && switched.switched) {
        note = `Ora in onda: **${station.label}**.`;
      } else if (botHonorsMusicAlwaysOn()) {
        try {
          const VR = require("../../../../MultiGuild/services/voiceRuntime") as typeof import("../../../../MultiGuild/services/voiceRuntime");
          if (VR.isMusicAlwaysOnActive(guildId)) {
            notifyAlwaysOnConfigChanged(interaction.client, guildId);
            note = `Stazione aggiornata: **${station.label}** (radio 24/7).`;
          }
        } catch (_) {}
      }

      const payload = buildRadioMenuPayload(guildId, parsed.authorId || interaction.user.id, parsed.page, color);
      const embed = payload.embeds[0];
      embed.setFooter({ text: note.replace(/\*\*/g, "").slice(0, 200) });
      await interaction.editReply(payload).catch(() => null);
      return;
    }
  },
};
