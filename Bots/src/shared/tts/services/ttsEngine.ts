/** TTS: motore (stato per server, collegamento al vocale, coda e riproduzione) e salvataggio della coda. */
const { joinVoiceChannel, getVoiceConnection, createAudioPlayer, createAudioResource, AudioPlayerStatus, entersState, VoiceConnectionStatus, StreamType } = require("@discordjs/voice") as typeof import("@discordjs/voice");
const { isVoiceTransportError, voiceTransportErrorMessage } = require("../../discord/voiceTransportErrors") as typeof import("../../discord/voiceTransportErrors");
const { getTtsVoiceJoinPolicy, voiceJoinRetryWaitMs } = require("../../discord/ttsVoiceJoinPolicy") as typeof import("../../discord/ttsVoiceJoinPolicy");
const { notifyBotPresenceVoiceActivity } = require("../../discord/botPresenceActivity") as typeof import("../../discord/botPresenceActivity");
const fs = require("fs") as typeof import("fs");
const path = require("path") as typeof import("path");
const os = require("os") as typeof import("os");
const prism = require("prism-media") as typeof import("prism-media");
const ffmpegStatic = require("ffmpeg-static") as typeof import("ffmpeg-static");
const { voiceFindOneAndUpdate, voiceDeleteOne } = require("../../botState/domainStatesStore") as typeof import("../../botState/domainStatesStore");
const { getClientGuildCached, getGuildMemberCached } = require("../../discord/interactionEntityCache") as typeof import("../../discord/interactionEntityCache");
const { safeUnlinkTtsFile, logTtsPlayFailure, createTtsBuffer } = require("./ttsProviders") as typeof import("./ttsProviders");
const { persistTtsQueueSnapshotNow, restoreTtsQueueForChannel, startTtsQueueSnapshotLoop } = require("./ttsQueuePersist") as typeof import("./ttsQueuePersist");

const ttsStates = new Map();
const ttsLastJoinAtByGuild = new Map();
const guildLocks = new Map();
const lastSavedChannels = new Map();
const ttsJoinWarnCache = new Map();
const ttsVoiceDisconnectSuppress = new Map();

function getState(voiceChannel?) {
  const key = voiceChannel.id;
  let state = ttsStates.get(key);
  if (!state) {
    const player = createAudioPlayer();
    state = {
      player,
      queue: [],
      connection: null,
      guildId: voiceChannel.guild.id,
      channelId: voiceChannel.id,
      playing: false,
      currentTtsFile: null,
    };
    player.on(AudioPlayerStatus.Idle, () => {
      if (state.currentTtsFile) {
        safeUnlinkTtsFile(state.currentTtsFile);
        state.currentTtsFile = null;
      }
      state.playing = false;
      playNext(state);
    });
    player.on("error", (err?) => {
      global.logger.error("[TTS PLAYER ERROR]", err);
      state.playing = false;
      playNext(state);
    });
    ttsStates.set(key, state);
  }
  return state;
}
function getLockedChannelId(guildId?) {
  if (guildId == null) return null;
  return guildLocks.get(String(guildId)) || null;
}
function setLockedChannel(guildId?, channelId?) {
  if (guildId != null && channelId != null)
    guildLocks.set(String(guildId), String(channelId));
}
function clearLockedChannel(guildId?, channelId?) {
  if (guildId == null) return;
  const locked = guildLocks.get(String(guildId));
  if (locked && String(locked) === String(channelId)) {
    guildLocks.delete(String(guildId));
  }
}
function markTtsVoiceJoinGrace(guildId?) {
  if (guildId == null) return;
  ttsLastJoinAtByGuild.set(String(guildId), Date.now());
}
function clearTtsPostJoinVoiceGrace(guildId?) {
  if (guildId == null) return;
  ttsLastJoinAtByGuild.delete(String(guildId));
}

function markTtsVoiceDisconnectSuppress(guildId?, ttlMs = 2800) {
  if (guildId == null) return;
  ttsVoiceDisconnectSuppress.set(String(guildId), Date.now() + ttlMs);
}

function shouldIgnoreTtsVoiceDisconnectFinalize(guildId?) {
  const until = ttsVoiceDisconnectSuppress.get(String(guildId));
  return typeof until === "number" && Date.now() < until;
}

function attachTtsVoiceConnectionErrorHandler(connection?, guildId?, channelId = "") {
  if (!connection || connection.__vcTtsErrorHook) return;
  connection.__vcTtsErrorHook = true;
  connection.on("error", (err?) => {
    const errMessage = voiceTransportErrorMessage(err);
    if (!isVoiceTransportError(err)) {
      global.logger?.warn?.("[TTS] voice connection error:", errMessage || err);
      return;
    }
    if (shouldLogTtsJoinWarning(guildId, channelId, errMessage)) {
      global.logger?.warn?.("[TTS] voice transport:", errMessage);
    }
  });
}

function attachTtsVoiceConnectionDisconnectHandler(connection?, voiceChannel?) {
  const guildId = String(voiceChannel?.guild?.id || "");
  if (!guildId || !connection || connection.__vcTtsDisconnectHook) return;
  connection.__vcTtsDisconnectHook = true;
  attachTtsVoiceConnectionErrorHandler(connection, guildId, String(voiceChannel?.id || ""));
  connection.on("stateChange", (_oldState?, newState?) => {
    if (newState.status !== VoiceConnectionStatus.Disconnected) return;
    const delayMs = 1000;
    setTimeout(() => {
      void (async () => {
        try {
          if (shouldIgnoreTtsVoiceDisconnectFinalize(guildId)) return;
          const client = voiceChannel.client;
          const guild = await getClientGuildCached(client, guildId).catch(() => null);
          if (!guild || !client?.user?.id) return;
          await guild.members.fetch({ user: client.user.id, force: true }).catch(() => null);
          const me = guild.members.me;
          if (me?.voice?.channelId) return;
          const hasLock = Boolean(getLockedChannelId(guildId) || findLockedChannelIdByGuild(guildId));
          if (hasLock) {
            await leaveTtsGuild(guildId, client);
          } else {
            await clearVoiceState(guildId, String(client.user.id));
            cleanupAllTtsStateForGuild(guildId);
          }
        } catch (_) {}
      })();
    }, delayMs);
  });
}
function sleep(ms?) {
  return new Promise((r?) => setTimeout(r, ms));
}

function destroyVoiceConnectionSafe(connection?, logPrefix = "[TTS] connection destroy:") {
  if (!connection) return false;
  const suppressGid = connection.joinConfig?.guildId;
  if (suppressGid) markTtsVoiceDisconnectSuppress(suppressGid);
  const status = String(connection?.state?.status || "");
  if (status === String(VoiceConnectionStatus.Destroyed)) return false;
  try {
    connection.destroy();
    return true;
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (/already been destroyed/i.test(msg)) return false;
    global.logger?.warn?.(logPrefix, msg || err);
    return false;
  }
}

function getMusicVoiceCoordination() {
  try {
    return require("../../music/services/lavalinkMusicService");
  } catch {
    return null;
  }
}

function resolveMusicBlocksTtsForGuild(client?, guildId?) {
  const { resolveMusicBlocksTts } = require("../../discord/musicTtsVoiceGuard") as typeof import("../../discord/musicTtsVoiceGuard");
  return resolveMusicBlocksTts(client, guildId, getMusicVoiceCoordination());
}

function musicOwnsGuildVoice(guildId?, client = null) {
  return resolveMusicBlocksTtsForGuild(client, guildId).blocked;
}

function shouldLogTtsJoinWarning(guildId?, channelId?, errMessage?, ttlMs = 30000) {
  const key = `${String(guildId || "")}:${String(channelId || "")}:${String(errMessage || "")}`;
  const now = Date.now();
  const lastAt = Number(ttsJoinWarnCache.get(key) || 0);
  if (now - lastAt < ttlMs) return false;
  ttsJoinWarnCache.set(key, now);
  return true;
}
async function destroyGuildVoiceConnection(guildId?, opts: Record<string, any> = {}) {
  const gid = String(guildId || "");
  if (!gid) return false;
  markTtsVoiceDisconnectSuppress(gid);
  const policy = getTtsVoiceJoinPolicy();
  const existing = getVoiceConnection(gid);
  let destroyed = false;
  if (existing) {
    destroyed = destroyVoiceConnectionSafe(existing, "[TTS] destroy existing voice connection:");
  }
  const settleMs =
    opts.settleMs != null
      ? Math.max(0, Number(opts.settleMs) || 0)
      : destroyed
        ? policy.destroySettleMs
        : policy.emptyDestroySettleMs;
  if (settleMs > 0) await sleep(settleMs);
  return destroyed;
}
function releaseRadioDuckIfNeeded(state?) {
  if (!state?._radioDuck) return;
  const gid = String(state.guildId || "").trim();
  state._radioDuck = false;
  if (!gid) return;
  try {
    const { unduckAfterTts } = require("../../music/services/nativeAlwaysOnRadio") as typeof import("../../music/services/nativeAlwaysOnRadio");
    unduckAfterTts(gid);
  } catch (_) {}
}

function releaseLavalinkDuckIfNeeded(state?) {
  if (!state?._lavalinkDuck) return;
  state._lavalinkDuck = false;
}

async function ensureConnection(state?, voiceChannel?) {
  const musicBlock = resolveMusicBlocksTtsForGuild(voiceChannel.client, voiceChannel.guild.id);
  if (musicBlock.blocked) return null;
  const lockedChannelId = getLockedChannelId(voiceChannel.guild.id);
  if (lockedChannelId && lockedChannelId !== voiceChannel.id) {
    return null;
  }
  const policy = getTtsVoiceJoinPolicy();
  const guildId = voiceChannel.guild.id;

  /* Radio nativa: duck/mix sul player radio — mai steal subscription (taglierebbe la radio). */
  try {
    const {
      isNativeAlwaysOnRadioActive,
      isNativeAlwaysOnRadioPresent,
      getNativeAlwaysOnConnection,
    } = require("../../music/services/nativeAlwaysOnRadio") as typeof import("../../music/services/nativeAlwaysOnRadio");
    const nativeRadio =
      isNativeAlwaysOnRadioActive(guildId) ||
      isNativeAlwaysOnRadioPresent(guildId) ||
      musicBlock.radioDuck;
    if (nativeRadio) {
      const radioConn = getNativeAlwaysOnConnection(guildId) || getVoiceConnection(guildId);
      const radioCh = String(radioConn?.joinConfig?.channelId || "").trim();
      if (radioConn && radioCh && radioCh === String(voiceChannel.id)) {
        /*
         * Non duckare qui: createTtsBuffer può richiedere 0.5–2s.
         * Il duck parte in playTtsMixOnRadio appena l’audio è pronto (niente buco di radio).
         */
        state.connection = radioConn;
        state.guildId = guildId;
        state.channelId = voiceChannel.id;
        state._radioDuck = true;
        state._lavalinkDuck = false;
        setLockedChannel(guildId, voiceChannel.id);
        notifyBotPresenceVoiceActivity(voiceChannel.client);
        return radioConn;
      }
    }
  } catch (_) {}

  /* +play Lavalink: spot interrupt/resume — non join nativo (ruba lo slot a Shoukaku). */
  if (musicBlock.lavalinkDuck) {
    const musicCh = String(musicBlock.channelId || "").trim();
    if (musicCh && musicCh !== String(voiceChannel.id)) return null;
    const player = voiceChannel.client?.shoukaku?.players?.get(guildId);
    if (!player?.track && !voiceChannel.client?.shoukaku?.connections?.get(guildId)) return null;
    state.connection = null;
    state.guildId = guildId;
    state.channelId = voiceChannel.id;
    state._lavalinkDuck = true;
    state._radioDuck = false;
    setLockedChannel(guildId, voiceChannel.id);
    notifyBotPresenceVoiceActivity(voiceChannel.client);
    return { __lavalinkDuck: true, guildId, channelId: voiceChannel.id };
  }

  if (state.connection?.joinConfig?.channelId === voiceChannel.id) {
    try {
      await entersState(state.connection, VoiceConnectionStatus.Ready, Math.min(policy.readyTimeoutMs, 8_000));
      attachTtsVoiceConnectionDisconnectHandler(state.connection, voiceChannel);
      notifyBotPresenceVoiceActivity(voiceChannel.client);
      return state.connection;
    } catch {
      destroyVoiceConnectionSafe(state.connection);
      state.connection = null;
    }
  }
  if (state.connection) {
    destroyVoiceConnectionSafe(state.connection);
    state.connection = null;
  }
  markTtsVoiceDisconnectSuppress(voiceChannel.guild.id);
  await destroyGuildVoiceConnection(voiceChannel.guild.id);
  const maxAttempts = policy.maxAttempts;
  const readyTimeoutMs = policy.readyTimeoutMs;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let connection = null;
    try {
      connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: voiceChannel.guild.id,
        adapterCreator: voiceChannel.guild.voiceAdapterCreator,
        selfDeaf: false,
      });
      attachTtsVoiceConnectionErrorHandler(connection, voiceChannel.guild.id, voiceChannel.id);
      state.connection = connection;
      state.guildId = voiceChannel.guild.id;
      state.channelId = voiceChannel.id;
      connection.subscribe(state.player);
      await entersState(connection, VoiceConnectionStatus.Ready, readyTimeoutMs);
      setLockedChannel(voiceChannel.guild.id, voiceChannel.id);
      await saveVoiceState(voiceChannel.guild.id, voiceChannel.id, String(voiceChannel.client?.user?.id || ""));
      markTtsVoiceJoinGrace(voiceChannel.guild.id);
      attachTtsVoiceConnectionDisconnectHandler(connection, voiceChannel);
      notifyBotPresenceVoiceActivity(voiceChannel.client);
      return connection;
    } catch (err) {
      if (connection) {
        destroyVoiceConnectionSafe(connection, "[TTS] connection destroy after error:");
        state.connection = null;
      }
      await destroyGuildVoiceConnection(voiceChannel.guild.id, { settleMs: policy.destroySettleMs });
      if (isVoiceTransportError(err) && attempt < maxAttempts) {
        const waitMs = voiceJoinRetryWaitMs(attempt);
        const errMessage = String(err?.message || err);
        if (
          shouldLogTtsJoinWarning(
            voiceChannel.guild?.id,
            voiceChannel.id,
            `retry:${errMessage}`,
            12_000,
          )
        ) {
          global.logger?.warn?.(
            "[TTS] voice join retry",
            `${attempt}/${maxAttempts}`,
            "in",
            waitMs + "ms:",
            errMessage,
          );
        }
        await sleep(waitMs);
        continue;
      }
      global.logger?.warn?.("[TTS] voice join failed:", err?.message || err);
      throw err;
    }
  }
  return null;
}
async function playNext(state?) {
  if (state.queue.length === 0) {
    state.playing = false;
    persistTtsQueueSnapshotNow();
    releaseRadioDuckIfNeeded(state);
    releaseLavalinkDuckIfNeeded(state);
    return;
  }
  const item = state.queue.shift();
  persistTtsQueueSnapshotNow();
  state.playing = true;
  const tmpPath = path.resolve(os.tmpdir(), `tts_${Date.now()}_${Math.random().toString(36).slice(2)}.mp3`,
  );
  state.currentTtsFile = null;
  try {
    /* Genera TTS in parallelo al join/duck: con radio evitiamo 1–2s di attesa in serie. */
    const bufferPromise = createTtsBuffer(item.text, item.lang);
    const connection = await ensureConnection(state, item.voiceChannel);
    if (!connection) {
      state.playing = false;
      releaseRadioDuckIfNeeded(state);
      releaseLavalinkDuckIfNeeded(state);
      playNext(state);
      return;
    }
    const buffer = await bufferPromise;
    if (!buffer || buffer.length === 0) throw new Error("TTS buffer vuoto");
    fs.writeFileSync(tmpPath, buffer);
    state.currentTtsFile = tmpPath;

    /* Con radio nativa: mix radio abbassata + TTS sullo stesso player (udibile sotto la voce). */
    if (state._radioDuck) {
      const { playTtsMixOnRadio } = require("../../music/services/nativeAlwaysOnRadio") as typeof import("../../music/services/nativeAlwaysOnRadio");
      const mixed = await playTtsMixOnRadio(state.guildId, tmpPath);
      safeUnlinkTtsFile(tmpPath);
      state.currentTtsFile = null;
      state.playing = false;
      if (!mixed?.ok) {
        logTtsPlayFailure(new Error(mixed?.reason || "radio_tts_mix_failed"));
      }
      if (!state.queue.length) releaseRadioDuckIfNeeded(state);
      else playNext(state);
      return;
    }

    /* Con +play Lavalink: spot TTS poi ripresa brano (un solo stream Discord). */
    if (state._lavalinkDuck || connection?.__lavalinkDuck) {
      const { playTtsOverLavalink } = require("../../music/services/playTtsOverLavalink") as typeof import("../../music/services/playTtsOverLavalink");
      const spot = await playTtsOverLavalink(item.voiceChannel.client, state.guildId, tmpPath);
      safeUnlinkTtsFile(tmpPath);
      state.currentTtsFile = null;
      state.playing = false;
      if (!spot?.ok) {
        logTtsPlayFailure(new Error(spot?.reason || "lavalink_tts_spot_failed"));
      }
      if (!state.queue.length) releaseLavalinkDuckIfNeeded(state);
      else playNext(state);
      return;
    }

    const ffmpegArgs = ["-analyzeduration", "0", "-loglevel", "0", "-i", tmpPath, "-f", "s16le", "-ar", "48000", "-ac", "2",];
    const transcoder = new prism.FFmpeg(({ args: ffmpegArgs, shell: false, command: ffmpegStatic || "ffmpeg", } as any));
    const resource = createAudioResource(transcoder, { inputType: StreamType.Raw, inlineVolume: false, });
    try {
      connection.subscribe(state.player);
    } catch (_) {}
    state.player.play(resource);
  } catch (err) {
    logTtsPlayFailure(err);
    safeUnlinkTtsFile(tmpPath);
    state.currentTtsFile = null;
    state.playing = false;
    if (!state.queue.length) {
      releaseRadioDuckIfNeeded(state);
      releaseLavalinkDuckIfNeeded(state);
    }
    playNext(state);
  }
}
function findLockedChannelIdByGuild(guildId?) {
  if (guildId == null) return null;
  const gid = String(guildId);
  for (const [channelId, state] of ttsStates.entries()) {
    if (state?.guildId && String(state.guildId) === gid && state.connection) {
      return channelId;
    }
  }
  return null;
}

function cleanupAllTtsStateForGuild(guildId?) {
  if (guildId == null) return;
  const gid = String(guildId);
  for (const [channelId, state] of [...ttsStates.entries()]) {
    if (!state || String(state.guildId) !== gid) continue;
    state.queue = [];
    state.playing = false;
    if (state.currentTtsFile) {
      safeUnlinkTtsFile(state.currentTtsFile);
      state.currentTtsFile = null;
    }
    try {
      state.player.stop();
    } catch (err) {
      global.logger?.warn?.("[TTS] player stop:", err?.message || err);
    }
    const sharedRadio = Boolean(state._radioDuck);
    const sharedLavalink = Boolean(state._lavalinkDuck);
    releaseRadioDuckIfNeeded(state);
    releaseLavalinkDuckIfNeeded(state);
    /* Non destroy della connection radio nativa / sessione Lavalink condivisa. */
    if (state.connection && !sharedRadio && !sharedLavalink) {
      destroyVoiceConnectionSafe(state.connection);
    }
    state.connection = null;
    ttsStates.delete(channelId);
  }
  guildLocks.delete(gid);
  clearTtsPostJoinVoiceGrace(gid);
  persistTtsQueueSnapshotNow();
}

async function leaveTtsGuild(guildId?, client?) {
  const { stopVoiceContinuousCapture } = require("../../../Vinili/Community/services/voiceContinuousCaptureService") as typeof import("../../../Vinili/Community/services/voiceContinuousCaptureService");
  await stopVoiceContinuousCapture(guildId, client).catch(() => null);
  markTtsVoiceDisconnectSuppress(guildId);
  clearTtsPostJoinVoiceGrace(guildId);

  /* findBotVoice: mai destroy della connessione del minigame (anche se empty-VC leave gareggia col join). */
  if (client) {
    try {
      const { shouldDeferTtsLeaveForFindBotVoiceMinigame } = require("../../../Vinili/Minigames/services/minigameService") as typeof import("../../../Vinili/Minigames/services/minigameService");
      const guildEarly = await getClientGuildCached(client, guildId);
      const meEarly =
        guildEarly?.members?.me ??
        (guildEarly && client.user?.id ? await getGuildMemberCached(guildEarly, client.user.id) : null);
      const holdChannelId = String(meEarly?.voice?.channelId || "");
      if (shouldDeferTtsLeaveForFindBotVoiceMinigame(client, guildId, holdChannelId)) {
        return { ok: false, reason: "find_bot_voice_active" };
      }
    } catch (err) {
      global.logger?.warn?.("[TTS] findBotVoice leave guard:", err?.message || err);
    }
  }

  let lockedChannelId = getLockedChannelId(guildId);
  if (!lockedChannelId) {
    lockedChannelId = findLockedChannelIdByGuild(guildId);
    if (lockedChannelId) setLockedChannel(guildId, lockedChannelId);
  }
  if (!lockedChannelId && client) {
    const guild = await getClientGuildCached(client, guildId);
    const me = guild?.members?.me ?? (guild && client.user?.id ? await getGuildMemberCached(guild, client.user.id) : null);
    if (me?.voice?.channelId) {
      try {
        const { shouldDeferTtsLeaveForFindBotVoiceMinigame } = require("../../../Vinili/Minigames/services/minigameService") as typeof import("../../../Vinili/Minigames/services/minigameService");
        if (shouldDeferTtsLeaveForFindBotVoiceMinigame(client, guildId, String(me.voice.channelId))) {
          return { ok: false, reason: "find_bot_voice_active" };
        }
      } catch (_) {}
      try {
        const existing = getVoiceConnection(String(guildId));
        if (existing) {
          destroyVoiceConnectionSafe(existing, "[TTS] disconnect cleanup:");
        } else {
          cleanupAllTtsStateForGuild(guildId);
        }
      } catch (err) {
        global.logger?.warn?.("[TTS] disconnect cleanup:", err?.message || err);
      }
      cleanupAllTtsStateForGuild(guildId);
      await clearVoiceState(guildId, String(client?.user?.id || ""));
      return { ok: true };
    }
    await clearVoiceState(guildId, String(client?.user?.id || ""));
    persistTtsQueueSnapshotNow();
    return { ok: false, reason: "not_connected" };
  }
  if (!lockedChannelId) {
    await clearVoiceState(guildId, String(client?.user?.id || ""));
    persistTtsQueueSnapshotNow();
    return { ok: false, reason: "not_connected" };
  }
  const state = ttsStates.get(lockedChannelId);
  if (state) {
    state.queue = [];
    state.playing = false;
    if (state.currentTtsFile) {
      safeUnlinkTtsFile(state.currentTtsFile);
      state.currentTtsFile = null;
    }
    try {
      state.player.stop();
    } catch (err) {
      global.logger?.warn?.("[TTS] player stop:", err?.message || err);
    }
    if (state.connection) {
      destroyVoiceConnectionSafe(state.connection);
      state.connection = null;
    }
    clearLockedChannel(guildId, lockedChannelId);
    ttsStates.delete(lockedChannelId);
  } else {
    clearLockedChannel(guildId, lockedChannelId);
    cleanupAllTtsStateForGuild(guildId);
  }
  await clearVoiceState(guildId, String(client?.user?.id || ""));
  persistTtsQueueSnapshotNow();
  return { ok: true };
}

async function saveVoiceState(guildId?, channelId?, botUserId?) {
  const bid = String(botUserId || "").trim();
  if (!guildId || !channelId || !bid) return;
  if (musicOwnsGuildVoice(guildId)) return;
  const dedupeKey = `${guildId}:${bid}`;
  if (lastSavedChannels.get(dedupeKey) === channelId) return;
  lastSavedChannels.set(dedupeKey, channelId);
  try {
    await (voiceFindOneAndUpdate as any)(
      { guildId, botUserId: bid, claimLegacyVoiceRow: true },
      { $set: { channelId, lockedChannelId: channelId, updatedAt: new Date() } },
      { upsert: true, new: true },
    );
  } catch (error) {
    if (
      error?.name === "MongoNotConnectedError" ||
      /Client must be connected before running operations/i.test(String(error?.message || error || ""))
    ) {
      return;
    }
    global.logger?.error?.("[TTS] Failed to save voice state", error);
  }
}

async function clearVoiceState(guildId?, botUserId?) {
  const bid = String(botUserId || "").trim();
  if (!guildId || !bid) return;
  lastSavedChannels.delete(`${guildId}:${bid}`);
  try {
    await voiceDeleteOne({ guildId, botUserId: bid });
  } catch (error) {
    if (
      error?.name === "MongoNotConnectedError" ||
      /Client must be connected before running operations/i.test(String(error?.message || error || ""))
    ) {
      return;
    }
    global.logger?.error?.("[TTS] Failed to clear voice state", error);
  }
}

export = { ttsStates, ttsLastJoinAtByGuild, guildLocks, persistTtsQueueSnapshotNow, restoreTtsQueueForChannel, startTtsQueueSnapshotLoop, safeUnlinkTtsFile, logTtsPlayFailure, createTtsBuffer, getState, getLockedChannelId, setLockedChannel, clearLockedChannel, clearTtsPostJoinVoiceGrace, markTtsVoiceDisconnectSuppress, sleep, destroyVoiceConnectionSafe, getMusicVoiceCoordination, resolveMusicBlocksTtsForGuild, musicOwnsGuildVoice, ensureConnection, playNext, findLockedChannelIdByGuild, cleanupAllTtsStateForGuild, leaveTtsGuild, saveVoiceState, clearVoiceState };
