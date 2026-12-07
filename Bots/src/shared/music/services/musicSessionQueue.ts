/** Musica: sessione/coda, avanzamento brani, handler fine traccia, snapshot restore. */
const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { applyDefaultFooterToEmbeds } = require("../../embeds/defaultFooter") as typeof import("../../embeds/defaultFooter");
const { logMusic } = require("./musicSearch") as typeof import("./musicSearch");
const { readSnapshotWithMeta } = require("../../recovery/snapshotStore") as typeof import("../../recovery/snapshotStore");
const { registerShutdownFlush, armShutdownCheckpoint } = require("../../recovery/shutdownCheckpoint") as typeof import("../../recovery/shutdownCheckpoint");
const { playWithMirrorFallbacks, describeTrack } = require("./musicMirror") as typeof import("./musicMirror");
const {
  guildQueues,
  endListeners,
  lastMusicEndHandledByGuild,
  musicIdleSince,
  MUSIC_QUEUE_SNAPSHOT_PATH,
  serializeEncodedLabelRows,
  persistMusicQueueSnapshotNow,
} = require("./musicVoice") as typeof import("./musicVoice");

const pendingQueueEndedTimers = new Map();
/* perfP2: snapshot coda meno frequente (era 5s) */
const MUSIC_QUEUE_SNAPSHOT_INTERVAL_MS = Math.max(
  5_000,
  Math.min(120_000, Number(process.env.VC_MUSIC_QUEUE_SNAPSHOT_MS || 30_000) || 30_000),
);

function restoreSessionSnapshotRow(row?) {
  if (!row || typeof row !== "object") return null;
  const tracks = Array.isArray(row.tracks)
    ? row.tracks
        .map((t?) => {
          const encoded = typeof t?.encoded === "string" ? t.encoded : null;
          if (!encoded) return null;
          const info = t?.info && typeof t.info === "object" ? t.info : null;
          const label = String(t?.label || "").trim();
          return {
            encoded,
            ...(info ? { info } : {}),
            ...(label ? { label } : {}),
            ...(t?.vcRequestedByUserId ? { vcRequestedByUserId: String(t.vcRequestedByUserId) } : {}),
            ...(t?.vcRequestedByUserTag ? { vcRequestedByUserTag: String(t.vcRequestedByUserTag) } : {}),
          };
        })
        .filter(Boolean)
    : [];
  const history = serializeEncodedLabelRows(Array.isArray(row.history) ? row.history : []);
  const repeatQueueSnapshot = serializeEncodedLabelRows(
    Array.isArray(row.repeatQueueSnapshot) ? row.repeatQueueSnapshot : [],
  );
  return {
    tracks,
    textChannelId: row?.textChannelId ? String(row.textChannelId) : null,
    nowPlaying: row?.nowPlaying ? String(row.nowPlaying) : null,
    musicSessionOwnerId: row?.musicSessionOwnerId ? String(row.musicSessionOwnerId) : null,
    currentRequesterUserId: row?.currentRequesterUserId ? String(row.currentRequesterUserId) : null,
    currentRequesterUserTag: row?.currentRequesterUserTag ? String(row.currentRequesterUserTag) : null,
    repeatOne: Boolean(row?.repeatOne),
    repeatEncoded: row?.repeatEncoded ? String(row.repeatEncoded) : null,
    repeatQueue: Boolean(row?.repeatQueue),
    repeatQueueSnapshot: repeatQueueSnapshot.length ? repeatQueueSnapshot : null,
    history,
    voiceChannelId: row?.voiceChannelId ? String(row.voiceChannelId) : null,
    playingEncoded: row?.playingEncoded ? String(row.playingEncoded) : null,
    playingPositionMs: Math.max(0, Math.floor(Number(row?.playingPositionMs) || 0)),
    alwaysOn: row?.alwaysOn === true,
    alwaysOnKey: row?.alwaysOnKey ? String(row.alwaysOnKey) : null,
    alwaysOnLabel: row?.alwaysOnLabel ? String(row.alwaysOnLabel) : null,
  };
}

function musicSessionHasPlayableResume(session?) {
  if (!session || typeof session !== "object") return false;
  if (String(session.playingEncoded || "").trim() && String(session.voiceChannelId || "").trim()) return true;
  if (Array.isArray(session.tracks) && session.tracks.length > 0) return true;
  if (session.repeatOne && String(session.repeatEncoded || session.playingEncoded || "").trim()) return true;
  if (session.repeatQueue && Array.isArray(session.repeatQueueSnapshot) && session.repeatQueueSnapshot.length) return true;
  return false;
}

function restoreMusicQueueSnapshot() {
  try {
    const raw = readSnapshotWithMeta({
      filePath: MUSIC_QUEUE_SNAPSHOT_PATH,
      walPath: `${MUSIC_QUEUE_SNAPSHOT_PATH}.wal`,
      key: "vinyls_music_queue",
      version: 1,
      fallback: { sessions: {} },
    });
    const sessions = raw?.sessions && typeof raw.sessions === "object" ? raw.sessions : {};
    let pruned = 0;
    for (const [guildId, row] of Object.entries(sessions)) {
      const gid = String(guildId || "").trim();
      if (!gid) continue;
      const restored = restoreSessionSnapshotRow(row);
      if (!restored) continue;
      /* history-only / sessione già vuota → non riprendere brani finiti */
      if (!musicSessionHasPlayableResume(restored)) {
        pruned += 1;
        continue;
      }
      guildQueues.set(gid, restored);
    }
    /* pruned silenzioso: rumore a ogni boot */
  } catch (err) {
    global.logger?.warn?.("[MUSIC] queue snapshot restore failed:", err?.message || err);
  }
}

function startMusicQueueSnapshotLoop(client?) {
  if (client._musicQueueSnapshotTimer) return;
  armShutdownCheckpoint();
  if (!client._musicQueueSnapshotFlushRegistered) {
    client._musicQueueSnapshotFlushRegistered = true;
    registerShutdownFlush("vinyls_music_queue", () => persistMusicQueueSnapshotNow(client));
  }
  client._musicQueueSnapshotTimer = setInterval(() => {
    persistMusicQueueSnapshotNow(client);
  }, MUSIC_QUEUE_SNAPSHOT_INTERVAL_MS);
  client._musicQueueSnapshotTimer.unref?.();
}

function trackForManualQueue(track?) {
  if (!track) return null;
  const encoded =
    typeof track.encoded === "string"
      ? track.encoded
      : typeof track === "string"
        ? track
        : null;
  if (!encoded) return null;
  const out: Record<string, any> = { encoded };
  if (track.info && typeof track.info === "object") out.info = track.info;
  if (track.label) out.label = String(track.label).slice(0, 200);
  if (track.vcRequestedByUserId) out.vcRequestedByUserId = String(track.vcRequestedByUserId);
  if (track.vcRequestedByUserTag) out.vcRequestedByUserTag = String(track.vcRequestedByUserTag);
  if (Array.isArray(track._mirrorCandidates) && track._mirrorCandidates.length) {
    out._mirrorCandidates = track._mirrorCandidates;
  }
  return out;
}

function shiftNextQueueTrack(session?, skipEncoded = null) {
  const list = session?.tracks;
  if (!Array.isArray(list)) return null;
  const skip = skipEncoded ? String(skipEncoded) : "";
  while (list.length) {
    const raw = list.shift();
    const row = trackForManualQueue(raw);
    if (!row?.encoded) continue;
    if (skip && row.encoded === skip) continue;
    return row;
  }
  return null;
}

function isNaturalTrackEndReason(reasonRaw?) {
  const r = String(reasonRaw || "").toLowerCase();
  return r === "finished" || r === "ended" || r === "finish" || r === "end";
}

function isFailedStartEndReason(reasonRaw?) {
  const r = String(reasonRaw || "").toLowerCase();
  return (
    r === "loadfailed" ||
    r === "load_failed" ||
    r === "cleanup" ||
    r === "replaced" ||
    r === "stopped" ||
    r === "stop"
  );
}

function shouldSuppressQueueEndedEmbed(session?, reasonRaw?) {
  if (!session) return false;
  const until = Number(session._suppressQueueEndedUntil || 0);
  if (until && Date.now() < until) return true;
  if (isFailedStartEndReason(reasonRaw)) return true;
  const freshAt = Number(session._freshPlayAt || 0);
  if (freshAt && Date.now() - freshAt < 2800 && isNaturalTrackEndReason(reasonRaw)) {
    return true;
  }
  return false;
}

function clearSessionCurrentRequester(session?) {
  if (!session) return;
  session.currentRequesterUserId = null;
  session.currentRequesterUserTag = null;
}

function encodedFromEvTrack(rawT?) {
  if (typeof rawT === "string") return rawT;
  if (rawT?.encoded && typeof rawT.encoded === "string") return rawT.encoded;
  return null;
}

function getSession(guildId?) {
  let s = guildQueues.get(guildId);
  if (!s) {
    s = {
      tracks: [],
      textChannelId: null,
      nowPlaying: null,
      voiceChannelId: null,
      playingEncoded: null,
      playingPositionMs: 0,
      musicSessionOwnerId: null,
      currentRequesterUserId: null,
      currentRequesterUserTag: null,
      repeatOne: false,
      repeatEncoded: null,
      repeatQueue: false,
      repeatQueueSnapshot: null,
      history: [],
    };
    guildQueues.set(guildId, s);
    return s;
  }
  if (typeof s.repeatOne !== "boolean") s.repeatOne = false;
  if (s.repeatEncoded === undefined) s.repeatEncoded = null;
  if (typeof s.repeatQueue !== "boolean") s.repeatQueue = false;
  if (s.repeatQueueSnapshot === undefined) s.repeatQueueSnapshot = null;
  if (!Array.isArray(s.history)) s.history = [];
  if (s.currentRequesterUserId === undefined) s.currentRequesterUserId = null;
  if (s.currentRequesterUserTag === undefined) s.currentRequesterUserTag = null;
  if (s.musicSessionOwnerId === undefined) s.musicSessionOwnerId = null;
  if (s.voiceChannelId === undefined) s.voiceChannelId = null;
  if (s.playingEncoded === undefined) s.playingEncoded = null;
  if (s.playingPositionMs === undefined) s.playingPositionMs = 0;
  return s;
}

async function sendMusicQueueEndedEmbed(client?, textChannelId?, guildId?) {
  const cid = String(textChannelId || "").trim();
  const gid = String(guildId || "").trim();
  if (!cid || !client) return;
  try {
    const ch = client.channels.cache.get(cid) || (await client.channels.fetch(cid).catch(() => null));
    if (!ch?.isTextBased?.() || ch.isDMBased?.()) return;
    const guild =
      gid ? client.guilds.cache.get(gid) || (await client.guilds.fetch(gid).catch(() => null)) : ch.guild || null;
    const embed = new EmbedBuilder()
      .setColor(0xed4245)
      .setDescription("Coda finita — nessun altro brano in attesa.");
    const payload = applyDefaultFooterToEmbeds({ embeds: [embed] }, guild || ch.guild);
    await ch.send(payload).catch(() => {});
  } catch (_) {}
}

function cancelPendingQueueEndedEmbed(guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return;
  const t = pendingQueueEndedTimers.get(gid);
  if (t) {
    clearTimeout(t);
    pendingQueueEndedTimers.delete(gid);
  }
}

function scheduleMusicQueueEndedEmbed(client?, textChannelId?, guildId?) {
  const gid = String(guildId || "").trim();
  const cid = String(textChannelId || "").trim();
  if (!gid || !cid || !client) return;
  cancelPendingQueueEndedEmbed(gid);
  const timer = setTimeout(() => {
    pendingQueueEndedTimers.delete(gid);
    void (async () => {
      const session = guildQueues.get(gid);
      if (session?.nowPlaying || session?.playingEncoded || session?.tracks?.length) return;
      if (shouldSuppressQueueEndedEmbed(session, "finished")) return;
      const player = client?.shoukaku?.players?.get?.(gid);
      if (player?.track) return;
      await sendMusicQueueEndedEmbed(client, cid, gid);
    })();
  }, 1600);
  pendingQueueEndedTimers.set(gid, timer);
}

function getIdealMusicNode(client?) {
  const sh = client?.shoukaku;
  if (!sh?.nodes?.size) return null;
  return (
    sh.nodes.get(process.env.LAVALINK_NODE_NAME || "main") ||
    (typeof sh.getIdealNode === "function" ? sh.getIdealNode() : null) ||
    sh.nodes.values().next().value ||
    null
  );
}

/** Nodo Lavalink collegato? Se no, un brano che non parte non è colpa del brano. */
function musicNodeReady(node?) {
  if (!node) return false;
  let connected: unknown = undefined;
  try {
    connected = (require("shoukaku") as any)?.Constants?.State?.CONNECTED;
  } catch (_) {}
  if (connected !== undefined && node.state === connected) return true;
  return String(node.state || "").toUpperCase() === "CONNECTED";
}

/** Avvisa nel canale dei brani saltati perché non si riescono a riprodurre. */
async function sendSkippedTracksNotice(client?, session?, guildId?, labels: string[] = []) {
  const cid = String(session?.textChannelId || "").trim();
  if (!cid || !client || !labels.length) return;
  try {
    const ch = client.channels.cache.get(cid) || (await client.channels.fetch(cid).catch(() => null));
    if (!ch?.isTextBased?.() || ch.isDMBased?.()) return;
    const shown = labels.slice(0, 5).map((l) => `• ${String(l).slice(0, 90)}`);
    if (labels.length > 5) shown.push(`…e altri ${labels.length - 5}`);
    const embed = new EmbedBuilder()
      .setColor(0xfaa61a)
      .setDescription([`**${labels.length === 1 ? "Brano saltato" : `${labels.length} brani saltati`}**: non si riesce a riprodurli.`, ...shown].join("\n"));
    const guild = client.guilds.cache.get(String(guildId || "")) || ch.guild || null;
    await ch.send(applyDefaultFooterToEmbeds({ embeds: [embed] }, guild)).catch(() => {});
  } catch (_) {}
}

/** Lavalink giù: la coda resta com'è e lo si dice nel canale. */
async function sendNodeDownNotice(client?, session?) {
  const cid = String(session?.textChannelId || "").trim();
  if (!cid || !client) return;
  try {
    const ch = client.channels.cache.get(cid) || (await client.channels.fetch(cid).catch(() => null));
    if (!ch?.isTextBased?.() || ch.isDMBased?.()) return;
    const embed = new EmbedBuilder()
      .setColor(0xfaa61a)
      .setDescription("Il server della musica si sta riavviando: la coda è ferma ma non l'ho persa. Tra poco usa `+skip` o `+play` per ripartire.");
    await ch.send(applyDefaultFooterToEmbeds({ embeds: [embed] }, ch.guild || null)).catch(() => {});
  } catch (_) {}
}

/**
 * Avvia un brano in coda con gli stessi mirror della prima play.
 * Se lo stream non parte, prova i brani successivi invece di lasciare la coda bloccata.
 */
async function playSessionTrackNow(client?, player?, session?, guildId?, track?, opts: Record<string, any> = {}) {
  /* playlistRaceFix1: default più alto; non azzerare il resto della playlist a 8 fail */
  const maxAttempts = Math.max(1, Math.min(80, Number(opts.maxAttempts) || 40));
  const node = getIdealMusicNode(client);
  if (!node?.rest || !player || !session) {
    /* il brano non è stato provato: torna in testa alla coda */
    if (session && track?.encoded && Array.isArray(session.tracks)) session.tracks.unshift(track);
    if (session) {
      session.nowPlaying = null;
      session.playingEncoded = null;
    }
    return { ok: false, interrupted: false, reason: "no_node" };
  }
  session._playAdvanceLock = true;
  const skipped: string[] = [];
  let result: Record<string, any> | null = null;
  try {
    let cand = track;
    for (let attempt = 0; attempt < maxAttempts && cand; attempt += 1) {
      /* Lavalink scollegato (riavvio): non è colpa dei brani, non consumare la coda */
      if (!musicNodeReady(getIdealMusicNode(client))) {
        if (Array.isArray(session.tracks)) session.tracks.unshift(cand);
        logMusic("queue paused: lavalink node not ready", { guildId: String(guildId || ""), left: session.tracks?.length || 0 });
        result = { ok: false, interrupted: false, reason: "node_down" };
        break;
      }
      session.nowPlaying = describeTrack(cand);
      session.currentRequesterUserId = cand?.vcRequestedByUserId || session.currentRequesterUserId || null;
      session.currentRequesterUserTag = cand?.vcRequestedByUserTag || session.currentRequesterUserTag || null;
      const started = await playWithMirrorFallbacks(player, session, node, cand);
      if (started.interrupted) return { ok: false, interrupted: true };
      if (started.ok && started.track) {
        session.playingEncoded = started.track.encoded;
        session.playingPositionMs = 0;
        session.nowPlaying = describeTrack(started.track);
        session.earlyPlayFailed = false;
        if (typeof session.suppressQueueEndUntil !== "undefined") {
          session.suppressQueueEndUntil = Date.now() + 4000;
        }
        if (session.repeatOne && started.track.encoded) {
          session.repeatEncoded = started.track.encoded;
        }
        try {
          persistMusicQueueSnapshotNow(client);
        } catch (_) {}
        result = { ok: true, track: started.track };
        break;
      }
      skipped.push(describeTrack(cand));
      logMusic("queue advance after failed start", {
        guildId: String(guildId || ""),
        attempt: attempt + 1,
        label: describeTrack(cand),
        left: Array.isArray(session.tracks) ? session.tracks.length : 0,
      });
      cand = shiftNextQueueTrack(session, null);
    }
    if (!result) {
      result = {
        ok: false,
        interrupted: false,
        reason: "exhausted",
        left: Array.isArray(session.tracks) ? session.tracks.length : 0,
      };
    }
  } finally {
    session._playAdvanceLock = false;
  }
  if (!result.ok && !result.interrupted) {
    /* niente in riproduzione: senza questo il prossimo +play crede che stia ancora suonando e accoda soltanto */
    session.nowPlaying = null;
    session.playingEncoded = null;
    try {
      persistMusicQueueSnapshotNow(client);
    } catch (_) {}
  }
  if (skipped.length) void sendSkippedTracksNotice(client, session, guildId, skipped);
  if (result.reason === "node_down") void sendNodeDownNotice(client, session);
  return result;
}

function sessionPlayingEncoded(guildId?) {
  try {
    return guildQueues.get(String(guildId || "").trim())?.playingEncoded || "";
  } catch (_) {
    return "";
  }
}

function attachEndHandler(client?, player?, guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid || !player) return;
  if (typeof player.removeAllListeners === "function") {
    player.removeAllListeners("end");
    try {
      player.removeAllListeners("stuck");
    } catch (_) {}
    try {
      player.removeAllListeners("exception");
    } catch (_) {}
    try {
      player.removeAllListeners("closed");
    } catch (_) {}
  }
  endListeners.add(gid);

  const advanceAfterFailure = async (reasonTag?) => {
    const session = guildQueues.get(gid);
    if (!session || session._mirrorProbing || session._playAdvanceLock) return;
    const next = shiftNextQueueTrack(session, session.playingEncoded || null);
    if (!next) return;
    logMusic("force advance after player fault", { guildId: gid, reason: reasonTag });
    try {
      await playSessionTrackNow(client, player, session, gid, next);
    } catch (err) {
      global.logger?.warn?.("[MUSIC] force advance failed:", err?.message || err);
    }
  };

  player.on("stuck", (ev?) => {
    const session = guildQueues.get(gid);
    if (session?._ttsSpotActive) return;
    logMusic("track stuck", {
      guildId: gid,
      thresholdMs: ev?.thresholdMs,
      encoded: String(sessionPlayingEncoded(gid) || "").slice(0, 24),
    });
    void (async () => {
      try {
        if (typeof player.seekTo === "function") {
          await player.seekTo(0);
          return;
        }
      } catch (_) {}
      await advanceAfterFailure("stuck");
    })();
  });

  player.on("exception", (ev?) => {
    logMusic("track exception", {
      guildId: gid,
      message: ev?.exception?.message || ev?.message || "",
    });
    const session = guildQueues.get(gid);
    if (session) session.earlyPlayFailed = true;
    if (session?._mirrorProbing || session?._ttsSpotActive) return;
    void advanceAfterFailure("exception");
  });

  player.on("end", async (ev?) => {
    const reasonRaw = String(ev?.reason ?? ev?.endReason ?? "").toLowerCase();
    if (reasonRaw === "replaced") return;
    const session = guildQueues.get(gid);
    if (!session) return;
    /* TTS spot Lavalink: non avanzare la coda; playTtsOverLavalink ripristina il brano. */
    if (session._ttsSpotActive) return;
    /* playlistRaceFix1: end durante mirror → segnala fail, non shiftare coda */
    if (session._mirrorProbing || session._playAdvanceLock) {
      session.earlyPlayFailed = true;
      logMusic("end deferred during probe/advance", {
        guildId: gid,
        reason: reasonRaw,
        probing: Boolean(session._mirrorProbing),
        advancing: Boolean(session._playAdvanceLock),
      });
      return;
    }
    const endedEncoded = encodedFromEvTrack(ev?.track);
    const now = Date.now();
    const prevEnd = lastMusicEndHandledByGuild.get(gid);
    if (
      endedEncoded &&
      prevEnd?.encoded === endedEncoded &&
      now - Number(prevEnd?.at || 0) < 900
    ) {
      return;
    }
    lastMusicEndHandledByGuild.set(gid, { encoded: endedEncoded || "", at: now });
    const naturalEnd = isNaturalTrackEndReason(reasonRaw);
    if (!session.repeatQueue && session.repeatOne && naturalEnd) {
      const encoded = endedEncoded || session.repeatEncoded;
      if (typeof encoded === "string" && encoded.length) {
        try {
          const replayTrack = {
            encoded,
            info: null,
            _mirrorCandidates: null,
          };
          const replayed = await playSessionTrackNow(client, player, session, gid, replayTrack, {
            maxAttempts: 1,
          });
          if (replayed.ok) return;
          session.repeatOne = false;
          session.repeatEncoded = null;
        } catch (err) {
          logMusic("repeat replay:", err?.message || err);
          session.repeatOne = false;
          session.repeatEncoded = null;
        }
      }
    }
    const endedLabel = String(session.nowPlaying || "").trim() || "Traccia";
    const next = shiftNextQueueTrack(session, endedEncoded);
    if (!next) {
      if (
        session.repeatQueue &&
        Array.isArray(session.repeatQueueSnapshot) &&
        session.repeatQueueSnapshot.length
      ) {
        if (typeof endedEncoded === "string" && endedEncoded.length) {
          session.history.push({ encoded: endedEncoded, label: endedLabel });
          while (session.history.length > 64) session.history.shift();
        }
        const snap = session.repeatQueueSnapshot;
        session.tracks = snap.slice(1).map((e?) => ({ encoded: e.encoded, info: e.info || null }));
        const head = snap[0];
        clearSessionCurrentRequester(session);
        try {
          const looped = await playSessionTrackNow(
            client,
            player,
            session,
            gid,
            { encoded: head.encoded, info: head.info || null },
            { maxAttempts: 1 },
          );
          if (looped.ok) return;
          session.repeatQueue = false;
          session.repeatQueueSnapshot = null;
        } catch (err) {
          logMusic("repeat queue loop:", err?.message || err);
          session.repeatQueue = false;
          session.repeatQueueSnapshot = null;
        }
      }
      if (shouldSuppressQueueEndedEmbed(session, reasonRaw)) {
        logMusic(
          `suppress queue-ended guild=${guildId} reason=${String(reasonRaw || "")} freshMs=${
            Date.now() - Number(session._freshPlayAt || 0)
          }`
        );
        session.earlyPlayFailed = true;
        session.nowPlaying = null;
        session.playingEncoded = null;
        clearSessionCurrentRequester(session);
        /* non wipe tracks se ce ne sono ancora (race / suppress) */
        if (!Array.isArray(session.tracks) || !session.tracks.length) {
          session.tracks = [];
        }
        musicIdleSince.set(guildId, Date.now());
        persistMusicQueueSnapshotNow(client);
        cancelPendingQueueEndedEmbed(gid);
        try {
          const { tryResumeAlwaysOnAfterQueueEmpty } = require("./musicAlwaysOn") as typeof import("./musicAlwaysOn");
          const resumed = await tryResumeAlwaysOnAfterQueueEmpty(client, gid);
          if (resumed) return;
        } catch (_) {}
        return;
      }
      const notifyChannelId = session.textChannelId || null;
      session.nowPlaying = null;
      session.playingEncoded = null;
      clearSessionCurrentRequester(session);
      session.tracks = [];
      session.repeatOne = false;
      session.repeatEncoded = null;
      session.repeatQueue = false;
      session.repeatQueueSnapshot = null;
      /* coda utente finita: sblocca resume radio (owner/takeover residui) */
      session.musicSessionOwnerId = null;
      session._userTakeoverAt = null;
      musicIdleSince.set(guildId, Date.now());
      persistMusicQueueSnapshotNow(client);
      try {
        const { tryResumeAlwaysOnAfterQueueEmpty } = require("./musicAlwaysOn") as typeof import("./musicAlwaysOn");
        const resumed = await tryResumeAlwaysOnAfterQueueEmpty(client, gid);
        if (resumed) {
          cancelPendingQueueEndedEmbed(gid);
          return;
        }
      } catch (_) {}
      scheduleMusicQueueEndedEmbed(client, notifyChannelId, guildId);
      return;
    }
    if (typeof endedEncoded === "string" && endedEncoded.length) {
      session.history.push({ encoded: endedEncoded, label: endedLabel });
      while (session.history.length > 64) session.history.shift();
    }
    try {
      const played = await playSessionTrackNow(client, player, session, gid, next);
      if (played.ok || played.interrupted) return;
      const left = Array.isArray(session.tracks) ? session.tracks.length : 0;
      logMusic("play next exhausted attempts", { guildId: gid, left });
      /* playlistRaceFix1: se restano brani, non buttare tutta la playlist */
      if (left > 0) {
        const retry = shiftNextQueueTrack(session, null);
        if (retry) {
          const again = await playSessionTrackNow(client, player, session, gid, retry, {
            maxAttempts: 40,
          });
          if (again.ok || again.interrupted) return;
        }
      }
      const stillLeft = Array.isArray(session.tracks) ? session.tracks.length : 0;
      const notifyChannelId = session.textChannelId || null;
      session.nowPlaying = null;
      session.playingEncoded = null;
      clearSessionCurrentRequester(session);
      if (stillLeft <= 0) {
        session.tracks = [];
        session.musicSessionOwnerId = null;
        session._userTakeoverAt = null;
        musicIdleSince.set(guildId, Date.now());
        persistMusicQueueSnapshotNow(client);
        try {
          const { tryResumeAlwaysOnAfterQueueEmpty } = require("./musicAlwaysOn") as typeof import("./musicAlwaysOn");
          const resumed = await tryResumeAlwaysOnAfterQueueEmpty(client, gid);
          if (resumed) {
            cancelPendingQueueEndedEmbed(gid);
            return;
          }
        } catch (_) {}
        if (!shouldSuppressQueueEndedEmbed(session, reasonRaw)) {
          scheduleMusicQueueEndedEmbed(client, notifyChannelId, guildId);
        } else {
          cancelPendingQueueEndedEmbed(gid);
        }
      } else {
        logMusic("keep remaining playlist after start failures", { guildId: gid, left: stillLeft });
        musicIdleSince.set(guildId, Date.now());
        persistMusicQueueSnapshotNow(client);
        cancelPendingQueueEndedEmbed(gid);
      }
    } catch (err) {
      global.logger?.warn?.("[MUSIC] play next failed:", err?.message || err);
      /* non distruggere la coda: riprova il prossimo al prossimo end/skip */
      try {
        session.earlyPlayFailed = true;
        session.nowPlaying = null;
        session.playingEncoded = null;
        persistMusicQueueSnapshotNow(client);
      } catch (_) {}
    }
  });
}

export = {
  restoreMusicQueueSnapshot,
  startMusicQueueSnapshotLoop,
  trackForManualQueue,
  clearSessionCurrentRequester,
  getSession,
  cancelPendingQueueEndedEmbed,
  attachEndHandler,
};
