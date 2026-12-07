/** TTS spot su Lavalink: interrompe il brano, riproduce il mp3, riprende posizione/stream. */
const http = require("http") as typeof import("http");
const fs = require("fs") as typeof import("fs");
const path = require("path") as typeof import("path");
const { encodedFromPlayerTrack, playEncodedFromStart } = require("./musicMirror") as typeof import("./musicMirror");
const { guildQueues } = require("./musicVoice") as typeof import("./musicVoice");
const { logMusic, tracksFromResolve } = require("./musicSearch") as typeof import("./musicSearch");

type SpotSnapshot = {
  encoded: string | null;
  positionMs: number;
  paused: boolean;
  volume: number | null;
  isLive: boolean;
  streamUrl: string | null;
  nowPlaying: string | null;
};

function playerTrackInfo(player?) {
  const t = player?.track;
  if (!t) return null;
  if (t.info && typeof t.info === "object") return t.info;
  if (t.track?.info && typeof t.track.info === "object") return t.track.info;
  return null;
}

function looksLikeLive(info?, encoded?) {
  if (info?.isStream === true) return true;
  if (info?.isSeekable === false) return true;
  const len = Number(info?.length);
  if (Number.isFinite(len) && len >= 2_147_483_000) return true;
  if (!encoded && info && (!Number.isFinite(len) || len <= 0)) return true;
  return false;
}

function serveTempMp3(filePath?) {
  const file = String(filePath || "").trim();
  if (!file || !fs.existsSync(file)) return null;
  const data = fs.readFileSync(file);
  return new Promise<{ url: string; close: () => void }>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, {
        "Content-Type": "audio/mpeg",
        "Content-Length": data.length,
        "Connection": "close",
      });
      res.end(data);
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      if (!port) {
        try {
          server.close();
        } catch (_) {}
        reject(new Error("no_port"));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${port}/tts.mp3`,
        close: () => {
          try {
            server.close();
          } catch (_) {}
        },
      });
    });
  });
}

function waitPlayerEnd(player?, timeoutMs = 120_000) {
  return new Promise<{ ok: boolean; reason?: string }>((resolve) => {
    let settled = false;
    const done = (payload) => {
      if (settled) return;
      settled = true;
      try {
        player?.off?.("end", onEnd);
      } catch (_) {}
      try {
        player?.off?.("exception", onFail);
      } catch (_) {}
      clearTimeout(timer);
      resolve(payload);
    };
    const onEnd = (ev?) => {
      const reason = String(ev?.reason ?? ev?.endReason ?? "").toLowerCase();
      if (reason === "replaced") return;
      done({ ok: true, reason });
    };
    const onFail = () => done({ ok: false, reason: "exception" });
    const timer = setTimeout(() => done({ ok: false, reason: "timeout" }), timeoutMs);
    timer.unref?.();
    try {
      player.on("end", onEnd);
      player.on("exception", onFail);
    } catch (_) {
      done({ ok: false, reason: "no_listeners" });
    }
  });
}

function captureSnapshot(player?, session?): SpotSnapshot {
  const enc = encodedFromPlayerTrack(player?.track) || String(session?.playingEncoded || "").trim() || null;
  const info = playerTrackInfo(player);
  const isLive = looksLikeLive(info, enc) || Boolean(session?.alwaysOn);
  const uri = String(info?.uri || "").trim();
  return {
    encoded: enc,
    positionMs: Math.max(0, Math.floor(Number(player?.position) || Number(session?.playingPositionMs) || 0)),
    paused: Boolean(player?.paused),
    volume: Number.isFinite(Number(player?.volume)) ? Number(player.volume) : null,
    isLive,
    streamUrl: uri.startsWith("http") ? uri : null,
    nowPlaying: String(session?.nowPlaying || "").trim() || null,
  };
}

async function resumeSnapshot(client?, guildId?, player?, session?, snap?: SpotSnapshot) {
  if (!player || !snap) return false;
  const node = player.node || client?.shoukaku?.nodes?.values?.()?.next?.()?.value;
  try {
    if (snap.isLive) {
      const url = String(snap.streamUrl || "").trim();
      if (url && node?.rest?.resolve) {
        const resolved = await node.rest.resolve(url).catch(() => null);
        const track = tracksFromResolve(resolved)[0];
        const enc = String(track?.encoded || "").trim();
        if (enc) {
          await playEncodedFromStart(player, enc, { position: 0, skipOauth: true });
          if (session) {
            session.playingEncoded = enc;
            if (snap.nowPlaying) session.nowPlaying = snap.nowPlaying;
          }
          if (snap.paused) await player.setPaused(true).catch(() => null);
          return true;
        }
      }
      if (snap.encoded) {
        await playEncodedFromStart(player, snap.encoded, { position: 0, skipOauth: true });
        if (snap.paused) await player.setPaused(true).catch(() => null);
        return true;
      }
      return false;
    }
    if (!snap.encoded) return false;
    await playEncodedFromStart(player, snap.encoded, {
      position: snap.positionMs,
      skipOauth: false,
    });
    if (session) {
      session.playingEncoded = snap.encoded;
      if (snap.nowPlaying) session.nowPlaying = snap.nowPlaying;
      session.playingPositionMs = snap.positionMs;
    }
    if (snap.paused) await player.setPaused(true).catch(() => null);
    return true;
  } catch (err) {
    logMusic("tts spot resume fail", { guildId, err: err?.message || err });
    return false;
  }
}

/**
 * Riproduce un mp3 TTS sul player Lavalink esistente, poi ripristina il brano/stream.
 * Non distrugge la sessione coda.
 */
async function playTtsOverLavalink(client?, guildId?, ttsFilePath?) {
  const gid = String(guildId || "").trim();
  const file = path.resolve(String(ttsFilePath || "").trim());
  if (!gid || !client || !file || !fs.existsSync(file)) {
    return { ok: false as const, reason: "bad_args" };
  }
  const player = client.shoukaku?.players?.get(gid);
  if (!player || typeof player.playTrack !== "function") {
    return { ok: false as const, reason: "no_player" };
  }
  const session = guildQueues.get(gid);
  if (session?._ttsSpotActive) {
    return { ok: false as const, reason: "spot_busy" };
  }

  const snap = captureSnapshot(player, session);
  const served = await serveTempMp3(file).catch(() => null);
  if (!served?.url) return { ok: false as const, reason: "serve_failed" };

  if (session) session._ttsSpotActive = true;
  let ok = false;
  let reason = "play_failed";
  try {
    const node = player.node;
    if (!node?.rest?.resolve) {
      reason = "no_node";
      return { ok: false as const, reason };
    }
    const resolved = await node.rest.resolve(served.url);
    const track = tracksFromResolve(resolved)[0];
    const enc = String(track?.encoded || "").trim();
    if (!enc) {
      reason = "resolve_empty";
      return { ok: false as const, reason };
    }

    /* Volume pieno sul TTS; il brano viene sostituito (spot), non mixato. */
    await playEncodedFromStart(player, enc, { position: 0, skipOauth: true });
    const ended = await waitPlayerEnd(player, 120_000);
    ok = Boolean(ended?.ok);
    reason = ended?.reason || reason;
  } catch (err) {
    reason = String(err?.message || err || "play_error");
    logMusic("tts spot play fail", { guildId: gid, err: reason });
  } finally {
    try {
      served.close();
    } catch (_) {}
    try {
      await resumeSnapshot(client, gid, player, session, snap);
    } catch (_) {}
    if (session) session._ttsSpotActive = false;
  }

  return ok ? { ok: true as const } : { ok: false as const, reason };
}

function isTtsSpotActive(guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return false;
  try {
    return Boolean(guildQueues.get(gid)?._ttsSpotActive);
  } catch (_) {
    return false;
  }
}

export = {
  playTtsOverLavalink,
  isTtsSpotActive,
};
