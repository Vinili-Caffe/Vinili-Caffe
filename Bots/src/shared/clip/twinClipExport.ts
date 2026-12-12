"use strict";

const fs = require("fs") as typeof import("fs");
const path = require("path") as typeof import("path");
const os = require("os") as typeof import("os");
const {
  enqueueClipPublishJob,
  waitClipPublishResult,
} = require("./clipPublishHandoff") as typeof import("./clipPublishHandoff");

const exportingByGuild = new Set();

function rmDirSafe(dir?) {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
  }
}

function loadCapture() {
  return require("../../Vinili/Community/services/voiceContinuousCaptureService") as typeof import("../../Vinili/Community/services/voiceContinuousCaptureService");
}

function loadVoiceClip() {
  return require("../../Vinili/Community/services/voiceClipService") as typeof import("../../Vinili/Community/services/voiceClipService");
}

async function ensureTwinCapture(guild?, voiceChannel?, client?) {
  const capture = loadCapture();
  const guildId = String(guild?.id || "");
  if (!guildId || !voiceChannel?.isVoiceBased?.()) {
    return { ok: false as const, message: "Devi essere in un canale vocale." };
  }

  if (
    capture.isVoiceCaptureActive(guildId) &&
    String(capture.getVoiceCaptureInfo(guildId)?.voiceChannelId || "") === String(voiceChannel.id)
  ) {
    return { ok: true as const };
  }

  const started = await capture.startVoiceContinuousCapture({
    guildId,
    voiceChannel,
    client,
    botUserId: client?.user?.id,
    allowNativeJoin: true,
  });
  if (!started?.ok) {
    return {
      ok: false as const,
      message:
        "Non riesco ad avviare la registrazione vocale. Riprova tra qualche secondo (la musica su questo bot in questa call va riavviata dopo).",
    };
  }
  /* Lascia riempire un po' il buffer dopo join nativo. */
  await new Promise((r?) => setTimeout(r, 800));
  return { ok: true as const };
}

async function exportTwinClipForPublish(ctx: {
  guild?;
  requester?;
  voiceChannel?;
  client?;
  seconds?;
  sourceBot?: "coffee" | "groove";
}) {
  const { guild, requester, voiceChannel, client, seconds } = ctx;
  const guildId = String(guild?.id || "");
  const requesterId = String(requester?.id || requester?.user?.id || "");
  const sourceBot = ctx.sourceBot === "groove" ? "groove" : "coffee";
  if (!guildId || !requesterId) return { ok: false as const, message: "Contesto clip non valido." };
  if (exportingByGuild.has(guildId)) {
    return { ok: false as const, message: "C'è già un clip in elaborazione in questo server." };
  }

  const ensured = await ensureTwinCapture(guild, voiceChannel, client);
  if (ensured.ok === false) return { ok: false as const, message: ensured.message };

  const capture = loadCapture();
  const voiceClip = loadVoiceClip();
  if (!capture.isVoiceCaptureActive(guildId)) {
    return {
      ok: false as const,
      message: "Registrazione vocale non attiva. Resta in call qualche secondo e riprova.",
    };
  }

  const extracted = capture.extractVoiceCaptureClip(guildId, seconds);
  if (!extracted.ok) {
    if (extracted.reason === "silent") {
      return {
        ok: false as const,
        message:
          "Nessun audio utile negli ultimi secondi richiesti. Dopo un riavvio il buffer riparte da zero: parla un momento in vocale e riprova.",
      };
    }
    if (extracted.reason === "not_capturing") {
      return {
        ok: false as const,
        message:
          "Il bot non sta ancora registrando questo vocale. Resta in call qualche secondo e riprova.",
      };
    }
    if (extracted.reason === "empty") {
      const avail = Math.floor(Number(extracted.availableSec) || 0);
      return {
        ok: false as const,
        message: avail > 0
          ? `Buffer audio ancora troppo corto (${avail}s). Parla un momento e riprova.`
          : "Buffer audio vuoto. Parla un momento in vocale e riprova.",
      };
    }
    return { ok: false as const, message: "Impossibile estrarre il clip dal buffer vocale." };
  }

  const tmpDir = path.join(os.tmpdir(), "vc-twin-clip-export", `${guildId}-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  exportingByGuild.add(guildId);

  try {
    const mp3Path = path.join(tmpDir, "clip.mp3");
    await voiceClip.pcmBufferToMp3(extracted.pcm, mp3Path);

    const cfg = voiceClip.resolveClipConfig(client);
    let transcription = "";
    try {
      const { isTenantClipTranscriptionEnabledSync } = require("../../MultiGuild/core/tenantGuildSettings") as typeof import("../../MultiGuild/core/tenantGuildSettings");
      if (isTenantClipTranscriptionEnabledSync(guildId)) {
        const { transcribeClipAudioFile } = require("../../Vinili/Community/services/voiceClipTranscribe") as typeof import("../../Vinili/Community/services/voiceClipTranscribe");
        const transcribed = await transcribeClipAudioFile(mp3Path, {
          language: cfg.language,
          provider: cfg.provider,
        });
        transcription = transcribed.ok ? transcribed.text : "";
      }
    } catch (err: any) {
      global.logger?.warn?.("[twin-clip] transcribe:", err?.message || err);
    }

    const queued = await enqueueClipPublishJob({
      guildId,
      requesterId,
      sourceMp3Path: mp3Path,
      transcription,
      durationSec: extracted.durationSec,
      voiceChannelName: extracted.voiceChannelName || voiceChannel?.name || "Vocale",
      sourceBot,
    });
    if (!queued.ok) return { ok: false as const, message: queued.message || "Coda pubblicazione non disponibile." };

    const published = await waitClipPublishResult(queued.jobId, { timeoutMs: 45_000, pollMs: 750 });
    if (!published.ok) {
      return { ok: false as const, message: published.message || "Pubblicazione clip fallita." };
    }

    const {
      resolveCommandPrefixForGuild,
    } = require("../../MultiGuild/core/tenantGuildSettings") as typeof import("../../MultiGuild/core/tenantGuildSettings");
    const ackEmbed = voiceClip.buildClipAckEmbed({
      requesterId,
      boardUrl: published.boardUrl,
      voiceChannelName: extracted.voiceChannelName || voiceChannel?.name || "Vocale",
      durationSec: extracted.durationSec,
      prefix: resolveCommandPrefixForGuild(guildId, client),
      guildId,
      count: published.count,
    });

    return {
      ok: true as const,
      ackEmbed,
      boardUrl: published.boardUrl,
      durationSec: extracted.durationSec,
    };
  } catch (err: any) {
    global.logger?.warn?.("[twin-clip] export:", err?.message || err);
    const msg = String(err?.message || err || "") === "silent"
      ? "Nessun audio utile negli ultimi secondi richiesti."
      : "Esportazione clip fallita. Riprova tra qualche secondo.";
    return { ok: false as const, message: msg };
  } finally {
    exportingByGuild.delete(guildId);
    rmDirSafe(tmpDir);
  }
}

export = {
  ensureTwinCapture,
  exportTwinClipForPublish,
};
