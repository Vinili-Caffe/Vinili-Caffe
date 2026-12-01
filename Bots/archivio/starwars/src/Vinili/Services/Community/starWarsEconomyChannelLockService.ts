/**
 * Sblocca/blocca #economy evento SW in base a economyOn del calendario.
 * Ruoli fazione già in overwrite sul canale: ViewChannel + SendMessages quando l'economia è attiva.
 */
"use strict";

const __path = require("path") as typeof import("path");
const __eventCoreVinili = (rel: string) => __path.join(__path.resolve(__dirname, "../../../../../../src/Vinili"), rel);

const { PermissionsBitField } = require("discord.js") as typeof import("discord.js");
const IDs = require(__eventCoreVinili("Config/ids"));
const { getGuildChannelCached } = require(__eventCoreVinili("../shared/discord/interactionEntityCache")) as typeof import("../../../../../../src/shared/discord/interactionEntityCache");
const { resolveFeatureStateNow } = require("../../Utils/Eventi/starWarsEventCalendar") as typeof import("../../Utils/Eventi/starWarsEventCalendar");
const { isPastStarWarsEventEnd, resolveStarWarsEventConfig } = require("../../Utils/Eventi/starWarsEventConfig") as typeof import("../../Utils/Eventi/starWarsEventConfig");

const Flags = PermissionsBitField.Flags;
const DEFAULT_CHANNEL_ID = "1568057847336542345";
/** Slot fazione (stesso id per tutte le epoche: Republic↔Rebellion↔New Republic, Separatists↔Empire↔First Order). */
const DEFAULT_FACTION_ROLE_IDS = Object.freeze(["1567308320899997708", "1567308282031243386"]);
const POLL_MS = 60_000;
const BOOT_DELAY_MS = 8_000;

const startedClients = new WeakSet();

function normalizeId(v?) {
  return String(v || "").trim();
}

function resolveChannelId(client?) {
  const fromCfg = normalizeId(client?.config?.starWarsEvent?.economyChannelId);
  if (/^\d{17,22}$/.test(fromCfg)) return fromCfg;
  return DEFAULT_CHANNEL_ID;
}

function resolveMutedRoleId() {
  return normalizeId(IDs.roles?.Muted || "1442568884833095832");
}

function resolveFactionRoleIds(client?) {
  const raw = client?.config?.starWarsEvent?.economyWriterRoleIds;
  if (Array.isArray(raw) && raw.length) {
    const ids = raw.map(normalizeId).filter((id) => /^\d{17,22}$/.test(id));
    if (ids.length) return ids;
  }
  return [...DEFAULT_FACTION_ROLE_IDS];
}

function isEconomyChannelOpen(client?, now = new Date()) {
  if (isPastStarWarsEventEnd(client, now)) return false;
  const cfg = resolveStarWarsEventConfig(client);
  if (!cfg?.enabled) return false;
  const st = resolveFeatureStateNow(now);
  return Boolean(st?.economyOn);
}

function writerUnlockBits() {
  return {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: true,
    SendMessagesInThreads: true,
    AddReactions: true,
    EmbedLinks: true,
    AttachFiles: true,
    UseExternalEmojis: true,
    UseExternalStickers: true,
  };
}

function writerLockBits() {
  return {
    ViewChannel: false,
    SendMessages: false,
    SendMessagesInThreads: false,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
    AddReactions: false,
  };
}

function everyoneLockBits() {
  return {
    ViewChannel: false,
    SendMessages: false,
    SendMessagesInThreads: false,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
  };
}

function roleUnlocked(channel?, roleId?) {
  const ow = channel.permissionOverwrites?.cache?.get?.(String(roleId));
  if (!ow) return false;
  return Boolean(ow.allow?.has?.(Flags.ViewChannel) && ow.allow?.has?.(Flags.SendMessages));
}

function roleLocked(channel?, roleId?) {
  const ow = channel.permissionOverwrites?.cache?.get?.(String(roleId));
  if (!ow) return false;
  return Boolean(ow.deny?.has?.(Flags.ViewChannel));
}

function channelMatchesDesired(channel?, everyoneId?, writerIds?, open?) {
  const everyone = channel.permissionOverwrites?.cache?.get?.(String(everyoneId));
  if (!everyone?.deny?.has?.(Flags.ViewChannel)) return false;
  for (const roleId of writerIds) {
    if (open) {
      if (!roleUnlocked(channel, roleId)) return false;
    } else if (!roleLocked(channel, roleId)) {
      return false;
    }
  }
  return true;
}

async function syncStarWarsEconomyChannel(client?, { force = false } = {}) {
  const guildId = normalizeId(client?.config?.mainGuildId || IDs.guilds?.main);
  const channelId = resolveChannelId(client);
  const writerIds = resolveFactionRoleIds(client);
  const mutedId = resolveMutedRoleId();
  if (!guildId || !channelId || !writerIds.length) {
    return { ok: false, reason: "missing_ids" };
  }

  const open = isEconomyChannelOpen(client);
  const guild =
    client.guilds.cache.get(guildId) ||
    (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) return { ok: false, reason: "guild_missing", open };

  const channel =
    guild.channels.cache.get(channelId) ||
    (await getGuildChannelCached(guild, channelId).catch(() => null)) ||
    (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel?.permissionOverwrites?.edit) {
    return { ok: false, reason: "channel_missing", open };
  }
  if (!channel.manageable) {
    return { ok: false, reason: "not_manageable", open };
  }

  const everyoneId = guild.id;
  if (!force && channelMatchesDesired(channel, everyoneId, writerIds, open)) {
    return { ok: true, channelId, open, already: true };
  }

  const reason = open
    ? "SW economy unlock: fazioni view+write"
    : "SW economy lock: fazioni deny view";

  await channel.permissionOverwrites
    .edit(everyoneId, everyoneLockBits(), { reason: `${reason} (@everyone)` })
    .catch((err?) => {
      throw new Error(`everyone overwrite: ${err?.message || err}`);
    });

  /* Muted resta sempre bloccato se ha overwrite. */
  if (mutedId && channel.permissionOverwrites.cache.has(mutedId)) {
    await channel.permissionOverwrites
      .edit(
        mutedId,
        {
          ViewChannel: false,
          SendMessages: false,
          SendMessagesInThreads: false,
          CreatePublicThreads: false,
          CreatePrivateThreads: false,
        },
        { reason: `${reason} (Muted)` },
      )
      .catch(() => null);
  }

  const bits = open ? writerUnlockBits() : writerLockBits();
  for (const roleId of writerIds) {
    if (roleId === everyoneId || roleId === mutedId) continue;
    /* Se non c'è ancora overwrite, crealo comunque (ruoli fazione). */
    await channel.permissionOverwrites.edit(roleId, bits, { reason }).catch((err?) => {
      throw new Error(`role ${roleId}: ${err?.message || err}`);
    });
  }

  global.logger?.warn?.(
    open
      ? `[SW ECONOMY] Canale <#${channelId}> sbloccato per ruoli fazione (${writerIds.join(", ")}).`
      : `[SW ECONOMY] Canale <#${channelId}> bloccato (economia off).`,
  );
  return { ok: true, channelId, open, already: false, writerIds };
}

function startStarWarsEconomyChannelLockLoop(client?) {
  if (!client || startedClients.has(client)) return;
  startedClients.add(client);

  const schedule = (ms?) => {
    const timer = setTimeout(run, Math.max(1000, Number(ms) || POLL_MS));
    timer.unref?.();
    client._starWarsEconomyChannelLockTimer = timer;
  };

  const run = async () => {
    try {
      const result = await syncStarWarsEconomyChannel(client);
      if (result?.ok) {
        client._starWarsEconomyChannelOpen = Boolean(result.open);
        schedule(POLL_MS);
        return;
      }
      global.logger?.warn?.("[SW ECONOMY] sync canale non riuscito:", result?.reason || "unknown");
      schedule(30_000);
    } catch (err) {
      global.logger?.warn?.("[SW ECONOMY] sync canale:", err?.message || err);
      schedule(30_000);
    }
  };

  const boot = () => schedule(BOOT_DELAY_MS);
  if (client.isReady?.()) boot();
  else client.once("ready", boot);
}

export = {
  startStarWarsEconomyChannelLockLoop,
  syncStarWarsEconomyChannel,
  isEconomyChannelOpen,
};
