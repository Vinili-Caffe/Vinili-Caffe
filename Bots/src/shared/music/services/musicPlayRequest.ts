/** Musica: richiesta di riproduzione (ricerca, coda, avvio). */
const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { memberDisplayName, userAvatarUrlDynamic } = require("../../discord/guildDiscordIdentity") as typeof import("../../discord/guildDiscordIdentity");
const { getMusicSearchMode, isYoutubeLikeUrl, logMusic, lavalinkErrorHint, isPlainTextMusicQuery, normalizeOpenSpotifyHttpUrl, normalizeAppleMusicHttpUrl, isSpotifyPodcastOnlyInput, isOpenSpotifyMusicUrlInput, isAppleMusicUrlInput } = require("./musicSearch") as typeof import("./musicSearch");
const { safeDiscordLinkLabel, resolveSpotifyWebUrl, formatTrackTitleMarkdownLink } = require("./musicSpotifyLinks") as typeof import("./musicSpotifyLinks");
const { notifyBotPresenceVoiceActivity } = require("../../discord/botPresenceActivity") as typeof import("../../discord/botPresenceActivity");
const { playWithMirrorFallbacks, resolvePlayableTracks, describeTrack, encodedFromPlayerTrack } = require("./musicMirror") as typeof import("./musicMirror");
const { nativeVoiceChannelId, musicHooks, musicPurgeTts, endListeners, guildMusicSessionBlocksOtherVoiceChannels, persistMusicQueueSnapshotNow, getShardIdForGuild, musicJoinVoiceChannelErrorMessage, clearBlockingNativeVoiceForMusic, withMusicVoiceJoinLock, forceClearShoukakuGuildVoice, leaveMusicVoiceChannelMarked, destroyGhostMusicStateIfBotNotInVoice } = require("./musicVoice") as typeof import("./musicVoice");
const { resolveDefaultJoinGlobalVolume, musicStartCapture, trackForManualQueue, clearSessionCurrentRequester, getSession, isLavalinkUsable, cancelPendingQueueEndedEmbed, attachEndHandler, initLavalinkMusicIfEnabled } = require("./musicEngine") as typeof import("./musicEngine");
const { formatTrackDurationMs, formatEstimatedUntilPlayMs } = require("./musicQueueView") as typeof import("./musicQueueView");
const { getNowPlayingEmbedTitle, formatNowPlayingLead } = require("./musicQueueControls") as typeof import("./musicQueueControls");

function musicIsCaptureActive(guildId?) {
  const h = musicHooks();
  if (typeof h.isVoiceCaptureActive === "function") return (h.isVoiceCaptureActive as any)(guildId);
  try {
    const { isVoiceCaptureActive } = require("../../../Vinili/Community/services/voiceContinuousCaptureService") as typeof import("../../../Vinili/Community/services/voiceContinuousCaptureService");
    return isVoiceCaptureActive(guildId);
  } catch (_) {
    return false;
  }
}

function tagTracksWithRequester(tracks?, requesterUser?) {
  const uid = requesterUser?.id ? String(requesterUser.id) : "";
  const tag = requesterUser
    ? String(requesterUser.globalName || requesterUser.username || "").trim()
    : "";
  return tracks
    .map((t?) => {
      const base: any = trackForManualQueue(t);
      if (!base) return null;
      return {
        ...base,
        vcRequestedByUserId: uid || base.vcRequestedByUserId || null,
        vcRequestedByUserTag: tag || base.vcRequestedByUserTag || null,
      };
    })
    .filter(Boolean);
}

function setSessionCurrentRequesterFromUser(session?, requesterUser?) {
  if (!session) return;
  const uid = requesterUser?.id ? String(requesterUser.id) : "";
  const tag = requesterUser
    ? String(requesterUser.globalName || requesterUser.username || "").trim()
    : "";
  session.currentRequesterUserId = uid || null;
  session.currentRequesterUserTag = tag || null;
}

function isMusicPlayingNow(player?, session?) {
  const enc = encodedFromPlayerTrack(player?.track);
  const label = String(session?.nowPlaying || "").trim();
  return Boolean(enc && label);
}

function playerTrackInfo(player?) {
  const t = player?.track;
  if (!t) return null;
  if (t.info && typeof t.info === "object") return t.info;
  if (t.track?.info && typeof t.track.info === "object") return t.track.info;
  return null;
}

/** Stream radio/live Lavalink: non “finisce”, non va messo in coda dietro. */
function playerLooksLikeLiveStream(player?) {
  const info = playerTrackInfo(player);
  if (!info) return false;
  if (info.isStream === true) return true;
  if (info.isSeekable === false) return true;
  const len = Number(info.length);
  if (!Number.isFinite(len) || len <= 0) return true;
  /* Lavalink a volte marca gli stream con length enorme */
  if (len >= 2_147_483_000) return true;
  return false;
}

function guildAlwaysOnEnabledSync(guildId?) {
  try {
    const { getConfigSync } = require("../../../MultiGuild/services/voiceRuntime") as typeof import("../../../MultiGuild/services/voiceRuntime");
    const a = getConfigSync(guildId)?.music?.alwaysOn;
    return Boolean(a?.enabled && a?.voiceChannelId);
  } catch (_) {
    return false;
  }
}

/** Prende possesso sulla sessione così watcher/end della radio non la ripristinano durante resolve/+play. */
function claimUserMusicTakeover(session?, requesterUser?) {
  if (!session) return;
  session.alwaysOn = false;
  session.alwaysOnKey = null;
  session.alwaysOnLabel = null;
  session.alwaysOnNative = false;
  session.radioOwnerUserId = null;
  session._userTakeoverAt = Date.now();
  setSessionCurrentRequesterFromUser(session, requesterUser);
  if (requesterUser?.id) session.musicSessionOwnerId = String(requesterUser.id);
}

/** Spegne radio PCM nativa (twin / Vinili duplex) prima del join Lavalink di +play. */
async function stopNativeRadioForPlayTakeover(client?, guildId?, session?) {
  const gid = String(guildId || "").trim();
  if (!gid) return false;
  let nativeUp = Boolean(session?.alwaysOnNative);
  try {
    const {
      isNativeAlwaysOnRadioPresent,
      isNativeAlwaysOnRadioActive,
      stopNativeAlwaysOnRadio,
    } = require("./nativeAlwaysOnRadio") as typeof import("./nativeAlwaysOnRadio");
    nativeUp =
      nativeUp || isNativeAlwaysOnRadioPresent(gid) || isNativeAlwaysOnRadioActive(gid);
    if (nativeUp) stopNativeAlwaysOnRadio(gid);
  } catch (_) {}
  if (!nativeUp) return false;
  try {
    const {
      stopVoiceContinuousCapture,
    } = require("../../../Vinili/Community/services/voiceContinuousCaptureService") as typeof import("../../../Vinili/Community/services/voiceContinuousCaptureService");
    await stopVoiceContinuousCapture(gid).catch(() => null);
  } catch (_) {}
  try {
    const { getVoiceConnection } = require("@discordjs/voice") as typeof import("@discordjs/voice");
    const leftover = getVoiceConnection(gid);
    if (leftover) {
      try {
        leftover.destroy();
      } catch (_) {}
    }
  } catch (_) {}
  if (session) {
    session.alwaysOnNative = false;
    session.alwaysOn = false;
    session.alwaysOnKey = null;
    session.alwaysOnLabel = null;
    session.radioOwnerUserId = null;
  }
  await new Promise((r?) => setTimeout(r, 350));
  return true;
}

/**
 * True solo se c’è già musica UTENTE in corso (coda dietro ok).
 * Radio 24/7 / stream live / alwaysOn → false (si sostituisce).
 */
function isUserMusicPlayingNow(player?, session?) {
  if (!isMusicPlayingNow(player, session)) return false;
  if (
    session?.alwaysOn ||
    session?.alwaysOnKey ||
    session?.alwaysOnLabel ||
    session?.alwaysOnNative
  ) {
    return false;
  }
  if (playerLooksLikeLiveStream(player)) return false;
  const hasRequester =
    Boolean(String(session?.currentRequesterUserId || "").trim()) ||
    Boolean(String(session?.musicSessionOwnerId || "").trim());
  const hasQueue = Array.isArray(session?.tracks) && session.tracks.length > 0;
  /* owner senza coda/requester “vero” su stream = spesso takeover fallito / radio orfana */
  if (!hasQueue && playerLooksLikeLiveStream(player)) return false;
  return hasRequester || hasQueue;
}

async function playMusicRequest(ctx?, query?) {
  const client = ctx.client;
  const guild = ctx.guild;
  const member = ctx.member;
  const textChannelId = ctx.textChannelId ?? null;
  const requesterUser = ctx.requesterUser ?? null;
  if (!guild || !member) {
    return { ok: false, message: "Usa questo comando in un server." };
  }
  try {
    const MS = require("../../../MultiGuild/core/moduleSwitches") as typeof import("../../../MultiGuild/core/moduleSwitches");
    if (MS.moduleExists(guild.id, "vocale") && !MS.isModuleOn(guild.id, "vocale")) {
      return { ok: false, message: "Il modulo **Vocale** è spento su questo server (dashboard → Moduli)." };
    }
    const { isMusicTextChannelAllowed } = require("../../../MultiGuild/services/voiceRuntime") as typeof import("../../../MultiGuild/services/voiceRuntime");
    if (!isMusicTextChannelAllowed(guild.id, textChannelId)) {
      return { ok: false, message: "In questo canale testo non puoi usare i comandi musica (vedi dashboard → Vocale)." };
    }
  } catch (_) {}
  initLavalinkMusicIfEnabled(client);
  if (client._shoukakuInitPending && !isLavalinkUsable(client)) {
    const waitUntil = Date.now() + 20_000;
    while (client._shoukakuInitPending && Date.now() < waitUntil) {
      await new Promise((r?) => setTimeout(r, 400));
    }
  }
  if (!isLavalinkUsable(client)) {
    const sh = client?.shoukaku;
    const node =
      sh?.nodes?.get(process.env.LAVALINK_NODE_NAME || "main") ||
      (sh?.nodes?.size ? sh.nodes.values().next().value : undefined);
    const state = node?.state;
    global.logger?.warn?.("[MUSIC] play bloccato: nodo Shoukaku non CONNECTED", {
      hasShoukaku: Boolean(sh),
      nodes: sh?.nodes?.size ?? 0,
      state: state != null ? String(state) : "no-node",
      initDone: Boolean(client._shoukakuInitDone),
      initPending: Boolean(client._shoukakuInitPending),
    });
    return {
      ok: false,
      message:
        "La musica non è disponibile in questo momento: riprova tra poco.",
    };
  }
  const voiceChannel = member.voice?.channel;
  if (!voiceChannel || voiceChannel.isVoiceBased?.() === false) {
    return { ok: false, message: "Entra in un canale vocale per riprodurre musica." };
  }

  const guildId = guild.id;
  const { isGuildClipRecording } = require("../../../Vinili/Community/services/voiceClipService") as typeof import("../../../Vinili/Community/services/voiceClipService");
  if (isGuildClipRecording(guildId)) {
    const musicDuringClip = guildMusicSessionBlocksOtherVoiceChannels(client, guildId);
    if (!musicDuringClip.blocked) {
      return {
        ok: false,
        message: "Registrazione clip in corso. Ferma la clip o attendi la fine, poi riprova.",
      };
    }
  }
  /* Radio nativa (stesso canale): spegni PCM prima del clear TTS / join Lavalink. */
  {
    const preSession = getSession(guildId);
    const nativeSameChannel =
      Boolean(preSession?.alwaysOnNative) ||
      (() => {
        try {
          const {
            isNativeAlwaysOnRadioPresent,
            isNativeAlwaysOnRadioActive,
            getNativeAlwaysOnConnection,
          } = require("./nativeAlwaysOnRadio") as typeof import("./nativeAlwaysOnRadio");
          if (!isNativeAlwaysOnRadioPresent(guildId) && !isNativeAlwaysOnRadioActive(guildId)) {
            return false;
          }
          const conn = getNativeAlwaysOnConnection(guildId);
          const ch = String(conn?.joinConfig?.channelId || preSession?.voiceChannelId || "").trim();
          return !ch || ch === String(voiceChannel.id);
        } catch (_) {
          return false;
        }
      })();
    if (nativeSameChannel) {
      await stopNativeRadioForPlayTakeover(client, guildId, preSession);
    }
  }

  /* noVoiceSteal1: se il bot è in un ALTRO canale per il TTS, la musica non lo porta via */
  const ttsChannelId = nativeVoiceChannelId(guildId);
  if (ttsChannelId && ttsChannelId !== String(voiceChannel.id)) {
    return {
      ok: false,
      message: `Il bot è già in <#${ttsChannelId}> per il **TTS**. Entra in quel canale, oppure fai uscire il TTS con **leave**, poi riprova \`+play\`.`,
    };
  }
  if (await clearBlockingNativeVoiceForMusic(guildId, client)) {
    return {
      ok: false,
      message:
        "Il bot ha ancora una sessione **TTS** in vocale: la musica non può avviarsi insieme. Fai uscire il TTS con **leave**, poi riprova `+play`.",
    };
  }

  await destroyGhostMusicStateIfBotNotInVoice(client, guild);

  const shoukaku = client.shoukaku;
  const musicLock = guildMusicSessionBlocksOtherVoiceChannels(client, guildId);
  if (
    musicLock.blocked &&
    musicLock.channelId &&
    String(voiceChannel.id) !== musicLock.channelId
  ) {
    const channelMention = `<#${musicLock.channelId}>`;
    return {
      ok: false,
      message:
        `La musica è attiva in ${channelMention}. Non puoi usare la musica da un altro canale vocale.`,
    };
  }

  const existingConn = shoukaku.connections.get(guildId);
  if (
    !musicLock.blocked &&
    existingConn?.channelId &&
    existingConn.channelId !== voiceChannel.id
  ) {
    await leaveMusicVoiceChannelMarked(client, guildId);
    endListeners.delete(guildId);
  }

  const node =
    shoukaku.nodes.get(process.env.LAVALINK_NODE_NAME || "main") ||
    shoukaku.getIdealNode() ||
    shoukaku.nodes.values().next().value;
  if (!node?.rest) {
    return { ok: false, message: "La musica non è disponibile in questo momento: riprova tra poco." };
  }

  const trimmedInput = String(query || "").trim();
  if (!trimmedInput) {
    return { ok: false, message: "Indica un titolo o un link." };
  }
  const trimmed =
    normalizeOpenSpotifyHttpUrl(trimmedInput) ||
    normalizeAppleMusicHttpUrl(trimmedInput) ||
    trimmedInput;
  if (isSpotifyPodcastOnlyInput(trimmed)) {
    return {
      ok: false,
      message:
        "Su Spotify sono supportati **brani**, **album** e **playlist**; i **podcast** (link *show* / *episode*) no.",
    };
  }
  if (getMusicSearchMode() === "spotify" && isYoutubeLikeUrl(trimmed)) {
    return {
      ok: false,
      message:
        "È attiva la modalità **solo Spotify** (`MUSIC_SEARCH_MODE=spotify`): i link YouTube non sono accettati. Usa link **open.spotify.com** / **spotify:** / **music.apple.com** oppure cerca per titolo.",
    };
  }

  const session = getSession(guildId);
  session.textChannelId = textChannelId;
  session.voiceChannelId = voiceChannel.id;
  /*
   * Claim takeover PRIMA del resolve (può durare molti secondi): altrimenti un end/stuck
   * della radio richiama tryResumeAlwaysOn e riparte lo stream mentre +play sta ancora cercando.
   */
  const earlyPlayer = shoukaku.players.get(guildId);
  const alwaysOnCfgOn = guildAlwaysOnEnabledSync(guildId);
  const earlyHasUserQueue = Array.isArray(session.tracks) && session.tracks.length > 0;
  const earlyUserPlaying = isUserMusicPlayingNow(earlyPlayer, session);
  const hadAlwaysOn = Boolean(
    session.alwaysOn || session.alwaysOnKey || session.alwaysOnLabel || session.alwaysOnNative,
  );
  const earlyRadioLike =
    !earlyUserPlaying &&
    !earlyHasUserQueue &&
    (
      hadAlwaysOn ||
      playerLooksLikeLiveStream(earlyPlayer) ||
      (alwaysOnCfgOn && Boolean(earlyPlayer?.track || encodedFromPlayerTrack(earlyPlayer?.track))) ||
      (
        Boolean(String(session.nowPlaying || "").trim()) &&
        !String(session.currentRequesterUserId || "").trim()
      )
    );
  let replaceLiveStream = false;
  if (earlyRadioLike) {
    claimUserMusicTakeover(session, requesterUser);
    session.nowPlaying = null;
    session.playingEncoded = null;
    replaceLiveStream = true;
    logMusic("play takeover radio/live", { guildId, alwaysOnCfgOn, hadAlwaysOn });
  }

  let resolved;
  let tracks;
  try {
    ({ tracks, resolved } = await resolvePlayableTracks(node, trimmed, {
      metaHint: ctx.metaHint || null,
    }));
  } catch (err) {
    global.logger?.warn?.("[MUSIC] resolve:", err?.message || err);
    return {
      ok: false,
      message: "Non riesco a cercare il brano in questo momento: riprova tra poco.",
    };
  }

  if (!tracks.length) {
    const hint = lavalinkErrorHint(resolved);
    const noResultsEmbed = new EmbedBuilder()
      .setColor(0xff0000)
      .setDescription("**Nessun risultato** ⛔");
    /* il dettaglio tecnico (hint) va nei log, non all'utente */
    if (hint) logMusic("no results", { query: trimmed.slice(0, 120), hint });
    let msg = "Non ho trovato niente per questa ricerca o questo link.";
    if (isOpenSpotifyMusicUrlInput(trimmed)) {
      msg += " Se il link di Spotify non funziona, prova a scrivere **titolo e artista**.";
    } else if (isAppleMusicUrlInput(trimmed)) {
      msg += " Se il link di Apple Music non funziona, prova a scrivere **titolo e artista**.";
    } else if (isPlainTextMusicQuery(trimmed)) {
      msg += " Prova con **titolo e artista**, oppure incolla un link Spotify / Apple Music.";
    }
    return {
      ok: false,
      message: msg,
      embeds: [noResultsEmbed],
    };
  }

  /* refresh takeover dopo resolve (session flags possono essere stati toccati dal watcher) */
  if (
    replaceLiveStream ||
    Boolean(session.alwaysOn) ||
    Boolean(session.alwaysOnKey) ||
    Boolean(session.alwaysOnLabel) ||
    Boolean(session.alwaysOnNative)
  ) {
    claimUserMusicTakeover(session, requesterUser);
    session.nowPlaying = null;
    session.playingEncoded = null;
    replaceLiveStream = true;
  }
  await musicPurgeTts(guildId, client).catch(() => {});

  let player = shoukaku.players.get(guildId);
  if (!player) {
    const joinOnce = () =>
      shoukaku.joinVoiceChannel({
        guildId,
        shardId: getShardIdForGuild(guild),
        channelId: voiceChannel.id,
        /* clipAllVoices3: undeaf obbligatorio per ricevere TUTTE le voci */
        deaf: false,
      });
    const isExistingConnErr = (err?) =>
      /already have an existing connection/i.test(String(err?.message || err || ""));
    try {
      player = await withMusicVoiceJoinLock(guildId, async () => {
        /* connection senza player = join interrotto / timeout → wipe prima di riprovare */
        if (shoukaku.connections?.has(guildId) && !shoukaku.players?.get(guildId)) {
          await forceClearShoukakuGuildVoice(client, guildId);
        }
        try {
          return await joinOnce();
        } catch (firstErr) {
          /* joinRetry1: timeout 60s o connection fantasma → force clear, aspetta nodo, riprova */
          global.logger?.warn?.("[MUSIC] joinVoiceChannel (riprovo):", firstErr?.message || firstErr);
          await forceClearShoukakuGuildVoice(client, guildId);
          const waitUntil = Date.now() + 12_000;
          while (!isLavalinkUsable(client) && Date.now() < waitUntil) {
            await new Promise((r?) => setTimeout(r, 400));
          }
          try {
            return await joinOnce();
          } catch (secondErr) {
            if (!isExistingConnErr(secondErr)) throw secondErr;
            global.logger?.warn?.(
              "[MUSIC] joinVoiceChannel (riprovo existing):",
              secondErr?.message || secondErr,
            );
            await forceClearShoukakuGuildVoice(client, guildId);
            return await joinOnce();
          }
        }
      });
      notifyBotPresenceVoiceActivity(client);
      await musicStartCapture({
        guildId,
        voiceChannel,
        client,
        botUserId: client?.user?.id,
      }).catch((err?) => {
        global.logger?.warn?.("[MUSIC] voice capture start:", err?.message || err);
      });
    } catch (err) {
      global.logger?.warn?.("[MUSIC] joinVoiceChannel:", err?.message || err);
      await forceClearShoukakuGuildVoice(client, guildId).catch(() => {});
      return { ok: false, message: musicJoinVoiceChannelErrorMessage(err) };
    }
    attachEndHandler(client, player, guildId);
    const volume = resolveDefaultJoinGlobalVolume(guildId);
    await player.setGlobalVolume(volume);
  } else {
    attachEndHandler(client, player, guildId);
    const volume = resolveDefaultJoinGlobalVolume(guildId);
    await player.setGlobalVolume(volume).catch(() => {});
    if (player.paused) await player.setPaused(false).catch(() => {});
    if (!musicIsCaptureActive(guildId)) {
      await musicStartCapture({
        guildId,
        voiceChannel,
        client,
        botUserId: client?.user?.id,
      }).catch((err?) => {
        global.logger?.warn?.("[MUSIC] voice capture resume:", err?.message || err);
      });
    }
  }

  /* Radio/live/alwaysOn: mai accodare dietro lo stream — sostituisci. */
  if (
    !replaceLiveStream &&
    (Boolean(session.alwaysOn) ||
      Boolean(session.alwaysOnKey) ||
      Boolean(session.alwaysOnNative) ||
      playerLooksLikeLiveStream(player) ||
      (alwaysOnCfgOn && Boolean(encodedFromPlayerTrack(player?.track)) && !isUserMusicPlayingNow(player, session)))
  ) {
    claimUserMusicTakeover(session, requesterUser);
    session.nowPlaying = null;
    session.playingEncoded = null;
    replaceLiveStream = true;
  }
  const playing = !replaceLiveStream && isUserMusicPlayingNow(player, session);
  if (playing) {
    const beforeLen = session.tracks.length;
    let remainingCurrent = 0;
    const encoded = player.track;
    if (encoded && typeof node.rest.decode === "function") {
      try {
        const cur = await node.rest.decode(encoded);
        const len = Number(cur?.info?.length);
        if (Number.isFinite(len) && len > 0) {
          const pos = Number(player.position) || 0;
          remainingCurrent = Math.max(0, len - pos);
        }
      } catch (err) {
        logMusic("decode current:", err?.message || err);
      }
    }
    let queuedBeforeMs = 0;
    for (let i = 0; i < beforeLen; i += 1) {
      queuedBeforeMs += Number(session.tracks[i]?.info?.length || 0);
    }
    const estimatedMs = remainingCurrent + queuedBeforeMs;
    session.tracks.push(...tagTracksWithRequester(tracks, requesterUser));
    if (session.repeatQueue && Array.isArray(session.repeatQueueSnapshot)) {
      for (const t of tracks) {
        if (t?.encoded) {
          session.repeatQueueSnapshot.push({
            encoded: t.encoded,
            label: describeTrack(t),
          });
        }
      }
    }

    const t0 = tracks[0];
    const label0 = describeTrack(t0);
    const url0 = await resolveSpotifyWebUrl(node, t0);
    const safeLabel = safeDiscordLinkLabel(label0);
    const trackFieldValue = (url0 ? `[${safeLabel}](${url0})` : `**${safeLabel}**`).slice(0, 1024);

    const queueStart = beforeLen + 1;
    const queueEnd = session.tracks.length;
    const posInQueue = tracks.length > 1 ? `${queueStart}–${queueEnd}` : String(queueStart);
    const upcomingLabel = beforeLen === 0 ? "Prossimo" : `Dopo ${beforeLen} brani`;

    const embed = new EmbedBuilder()
      .setColor(0xe255ff)
      .setTitle("Brano aggiunto")
      .addFields(
        { name: "Traccia", value: trackFieldValue, inline: false },
        {
          name: "Tempo stimato alla riproduzione",
          value: formatEstimatedUntilPlayMs(estimatedMs),
          inline: true,
        },
        { name: "Durata della traccia", value: formatTrackDurationMs(t0?.info?.length), inline: true },
        { name: "Tra i prossimi brani", value: upcomingLabel, inline: true },
        { name: "Posizione in coda", value: posInQueue, inline: true },
      );

    const art = String(t0?.info?.artworkUrl || "").trim();
    if (art.startsWith("http://") || art.startsWith("https://")) embed.setThumbnail(art);

    if (tracks.length > 1) {
      embed.setDescription(`*+ ${tracks.length - 1} altre tracce in coda.*`);
    }

    if (requesterUser && typeof requesterUser.displayAvatarURL === "function") {
      const nome = memberDisplayName(member || requesterUser) || "Utente";
      embed.setFooter({
        text: `Richiesto da ${nome}`.slice(0, 2048),
        iconURL: userAvatarUrlDynamic(member || requesterUser, { size: 64 }),
      });
    }

    return {
      ok: true,
      message: `Aggiunte **${tracks.length}** traccia/e in coda — ${label0}`,
      embeds: [embed],
    };
  }

  const normalized = tagTracksWithRequester(tracks, requesterUser);
  if (!normalized.length) {
    return { ok: false, message: "Nessun brano valido da riprodurre." };
  }
  const [first, ...rest] = normalized;
  session.tracks.push(...rest);
  session.nowPlaying = describeTrack(first);
  claimUserMusicTakeover(session, requesterUser);
  session.repeatOne = false;
  session.repeatEncoded = null;
  session.repeatQueue = false;
  session.repeatQueueSnapshot = null;
  session.history = [];
  cancelPendingQueueEndedEmbed(guildId);
  /* ferma lo stream radio prima del mirror: evita end “finished” che riattacca la 24/7 */
  if (replaceLiveStream && player && typeof player.stopTrack === "function") {
    try {
      session.suppressQueueEndUntil = Date.now() + 20_000;
      session._suppressQueueEndedUntil = Date.now() + 20_000;
      await player.stopTrack();
    } catch (_) {}
    /* stopTrack → end handler può azzerare requester/nowPlaying: rivalidiamo il takeover */
    claimUserMusicTakeover(session, requesterUser);
    session.nowPlaying = describeTrack(first);
  }
  const started = await playWithMirrorFallbacks(player, session, node, first);
  if (started.interrupted) {
    return {
      ok: false,
      message: "Riproduzione interrotta da un altro comando.",
    };
  }
  if (!started.ok || !started.track) {
    session.tracks.length = 0;
    session.nowPlaying = null;
    session.playingEncoded = null;
    session.musicSessionOwnerId = null;
    session._userTakeoverAt = null;
    clearSessionCurrentRequester(session);
    /* +play fallito: ridai la radio 24/7 se attiva in dashboard */
    try {
      const { tryResumeAlwaysOnAfterQueueEmpty } = require("./musicAlwaysOn") as typeof import("./musicAlwaysOn");
      await tryResumeAlwaysOnAfterQueueEmpty(client, guildId);
    } catch (_) {}
    return {
      ok: false,
      message:
        "Lo stream non è partito. Riprova con titolo + artista o un link Spotify (metadati → mirror YouTube).",
    };
  }
  const playingTrack = started.track;
  session._suppressQueueEndedUntil = 0;
  /* brano utente partito: il takeover non serve più (altrimenti blocca il resume radio a fine coda) */
  session._userTakeoverAt = null;
  persistMusicQueueSnapshotNow(client);
  session.musicSessionOwnerId = requesterUser?.id ? String(requesterUser.id) : null;
  const label = describeTrack(playingTrack);
  const spotifyUrl = await resolveSpotifyWebUrl(node, playingTrack);
  const linkMd = formatTrackTitleMarkdownLink(label, spotifyUrl);
  const tail = rest.length ? ` (+${rest.length} in coda)` : "";
  const embedDescription = `${linkMd}${tail}`;
  const embedBody = `${formatNowPlayingLead()} ${embedDescription}`;
  return {
    ok: true,
    message: `${formatNowPlayingLead(label)}${tail}`,
    embedTitle: getNowPlayingEmbedTitle(),
    embedDescription,
    embedBody,
  };
}

export = { playMusicRequest };
