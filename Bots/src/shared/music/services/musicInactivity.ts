/** Musica: uscita automatica per inattività (coda vuota / VC vuoto). */
const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { applyDefaultFooterToEmbeds } = require("../../embeds/defaultFooter") as typeof import("../../embeds/defaultFooter");
const { guildQueues, endListeners, musicIdleSince, leaveMusicVoiceChannelMarked, musicLeaveTts, persistMusicQueueSnapshotNow } = require("./musicVoice") as typeof import("./musicVoice");

const _musicIdleRawMs = Number(process.env.MUSIC_INACTIVITY_IDLE_MS || 180_000);
const MUSIC_INACTIVITY_MS_FALLBACK = Math.max(
  60_000,
  Number.isFinite(_musicIdleRawMs) && _musicIdleRawMs > 0 ? _musicIdleRawMs : 180_000,
);
/** Caffè/Groove: radio da soli → esci dopo pochi secondi (Vinili 24/7 no). */
const _twinRadioAloneRawMs = Number(process.env.TWIN_RADIO_ALONE_LEAVE_MS || 10_000);
const TWIN_RADIO_ALONE_LEAVE_MS = Math.max(
  5_000,
  Math.min(60_000, Number.isFinite(_twinRadioAloneRawMs) && _twinRadioAloneRawMs > 0 ? _twinRadioAloneRawMs : 10_000),
);
const twinRadioAloneSince = new Map();

function resolveInactivityMs(guildId?) {
  try {
    const { resolveMusicInactivityMs } = require("../../../MultiGuild/services/voiceRuntime") as typeof import("../../../MultiGuild/services/voiceRuntime");
    const n = Number(resolveMusicInactivityMs(guildId));
    if (Number.isFinite(n) && n >= 60_000) return Math.floor(n);
  } catch (_) {}
  return MUSIC_INACTIVITY_MS_FALLBACK;
}

function isMusicSessionQueueIdle(guildId?) {
  const session = guildQueues.get(String(guildId || "").trim());
  const np = String(session?.nowPlaying || "").trim();
  const pending = Array.isArray(session?.tracks) ? session.tracks.length : 0;
  return !np && pending === 0;
}

async function sendMusicInactivityLeaveEmbed(client?, textChannelId?, guildId?, idleMs?) {
  const cid = String(textChannelId || "").trim();
  const gid = String(guildId || "").trim();
  if (!cid || !client) return;
  try {
    const ch = client.channels.cache.get(cid) || (await client.channels.fetch(cid).catch(() => null));
    if (!ch?.isTextBased?.() || ch.isDMBased?.()) return;
    const guild =
      gid ? client.guilds.cache.get(gid) || (await client.guilds.fetch(gid).catch(() => null)) : ch.guild || null;
    const mins = Math.max(1, Math.round(Number(idleMs || resolveInactivityMs(gid)) / 60_000));
    const minLabel = mins === 1 ? "1 minuto" : `${mins} minuti`;
    const embed = new EmbedBuilder()
      .setColor(0xed4245)
      .setDescription(
        `Non è in riproduzione alcun brano oppure non c'è nessuno nel canale vocale da ${minLabel}: esco 👋`,
      );
    const payload = applyDefaultFooterToEmbeds({ embeds: [embed] }, guild || ch.guild);
    await ch.send(payload).catch(() => {});
  } catch (_) {}
}

async function leaveTwinRadioAlone(client?, guildId?, textChannelId?) {
  const gid = String(guildId || "").trim();
  if (!gid || !client) return;
  twinRadioAloneSince.delete(gid);
  musicIdleSince.delete(gid);
  try {
    const { stopManualRadio } = require("./musicAlwaysOn") as typeof import("./musicAlwaysOn");
    await stopManualRadio(client, gid);
  } catch (_) {
    const sh = client.shoukaku;
    guildQueues.delete(gid);
    endListeners.delete(gid);
    persistMusicQueueSnapshotNow(client);
    try {
      const pl = sh?.players?.get(gid);
      if (pl) await pl.destroy();
    } catch (_) {}
    await leaveMusicVoiceChannelMarked(client, gid);
  }
  if (textChannelId) {
    try {
      const ch =
        client.channels.cache.get(String(textChannelId)) ||
        (await client.channels.fetch(String(textChannelId)).catch(() => null));
      if (ch?.isTextBased?.() && !ch.isDMBased?.()) {
        const embed = new EmbedBuilder()
          .setColor(0xed4245)
          .setDescription("Sono rimasto solo in vocale con la radio: esco 👋");
        const payload = applyDefaultFooterToEmbeds({ embeds: [embed] }, ch.guild);
        await ch.send(payload).catch(() => {});
      }
    } catch (_) {}
  }
  await musicLeaveTts(gid, client).catch(() => {});
}

async function tickMusicInactivity(client?) {
  const sh = client.shoukaku;
  if (!sh?.connections?.size) {
    musicIdleSince.clear();
    twinRadioAloneSince.clear();
    return;
  }
  const now = Date.now();
  for (const [guildId, conn] of sh.connections) {
    const gid = String(guildId || "").trim();
    if (!gid || !conn?.channelId) continue;
    try {
      const { botHonorsMusicAlwaysOn } = require("../../music/musicBotHooks") as typeof import("../../music/musicBotHooks");
      /* Vinili 24/7: non uscire mai da solo se always-on dashboard è attivo. */
      if (botHonorsMusicAlwaysOn()) {
        const { getConfig } = require("../../../MultiGuild/services/voiceRuntime") as typeof import("../../../MultiGuild/services/voiceRuntime");
        const voiceCfg = await getConfig(gid, false);
        if (voiceCfg?.music?.alwaysOn?.enabled && voiceCfg.music.alwaysOn.voiceChannelId) {
          musicIdleSince.delete(gid);
          twinRadioAloneSince.delete(gid);
          continue;
        }
      }
    } catch (_) {}
    const { isGuildClipRecording } = require("../../../Vinili/Community/services/voiceClipService") as typeof import("../../../Vinili/Community/services/voiceClipService");
    if (isGuildClipRecording(gid)) {
      musicIdleSince.delete(gid);
      twinRadioAloneSince.delete(gid);
      continue;
    }
    const guild = client.guilds.cache.get(gid) || (await client.guilds.fetch(gid).catch(() => null));
    if (!guild) continue;
    const vc =
      guild.channels.cache.get(String(conn.channelId)) ||
      (await guild.channels.fetch(String(conn.channelId)).catch(() => null));
    if (!vc?.isVoiceBased?.()) continue;
    let humans = 0;
    for (const m of vc.members.values()) {
      if (!m.user?.bot) humans += 1;
    }
    const player = sh.players.get(gid);
    const session = guildQueues.get(gid);
    const emptyVc = humans === 0;

    /* Caffè/Groove: radio attiva + soli in call → esci dopo pochi secondi. */
    try {
      const { isCoffeeStyleProfile, getMusicBotHooks } = require("../../music/musicBotHooks") as typeof import("../../music/musicBotHooks");
      if (isCoffeeStyleProfile(getMusicBotHooks()?.profile) && session?.alwaysOn && emptyVc) {
        if (!twinRadioAloneSince.has(gid)) {
          twinRadioAloneSince.set(gid, now);
          continue;
        }
        if (now - Number(twinRadioAloneSince.get(gid) || now) < TWIN_RADIO_ALONE_LEAVE_MS) continue;
        await leaveTwinRadioAlone(client, gid, session?.textChannelId || null);
        continue;
      }
      twinRadioAloneSince.delete(gid);
    } catch (_) {
      twinRadioAloneSince.delete(gid);
    }

    const queueIdle = isMusicSessionQueueIdle(gid);
    /* playlistRaceFix1: tra un brano e l'altro / mirror probe non contare idle */
    const hasQueueWork = Boolean(
      session &&
        (session.nowPlaying ||
          (Array.isArray(session.tracks) && session.tracks.length) ||
          session._mirrorProbing ||
          session._playAdvanceLock),
    );
    const trackPlaying = Boolean(player?.track) && !player.paused;
    const trulyIdle = !trackPlaying && !hasQueueWork && queueIdle;
    if (!emptyVc && !trulyIdle) {
      musicIdleSince.delete(gid);
      continue;
    }
    if (!musicIdleSince.has(gid)) {
      musicIdleSince.set(gid, now);
      continue;
    }
    const since = musicIdleSince.get(gid) || now;
    const idleMs = resolveInactivityMs(gid);
    if (now - since < idleMs) continue;
    musicIdleSince.delete(gid);
    const textChannelId = session?.textChannelId || null;
    guildQueues.delete(gid);
    endListeners.delete(gid);
    /* senza flush lo snapshot ripristina canzoni già finite / sessione chiusa */
    persistMusicQueueSnapshotNow(client);
    try {
      const pl = sh.players.get(gid);
      if (pl) await pl.destroy();
    } catch (_) {}
    await leaveMusicVoiceChannelMarked(client, gid);
    if (textChannelId) {
      await sendMusicInactivityLeaveEmbed(client, textChannelId, gid, idleMs);
    }
    await musicLeaveTts(gid, client).catch(() => {});
  }
}

function startMusicInactivityWatcher(client?) {
  if (client._musicInactivityTickTimer) return;
  client._musicInactivityTickTimer = setInterval(() => {
    void tickMusicInactivity(client).catch((e?) => {
      global.logger?.warn?.("[MUSIC] inactivity tick:", e?.message || e);
    });
  }, 15_000);
  client._musicInactivityTickTimer.unref?.();
}

export = { startMusicInactivityWatcher };
