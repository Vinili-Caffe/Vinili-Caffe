/**
 * Radio 24/7 su VoiceConnection @discordjs/voice (stesso socket del capture STT).
 * Lavalink non espone receiver: con gente in chill usiamo questo invece di Shoukaku.
 *
 * TTS: mixer PCM continuo — la radio non viene mai killata/riavviata; sotto voce si abbassa.
 */
const fs = require("fs") as typeof import("fs");
const { spawn } = require("child_process") as typeof import("child_process");
const { Readable } = require("stream") as typeof import("stream");
const {
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  StreamType,
  NoSubscriberBehavior,
  entersState,
} = require("@discordjs/voice") as typeof import("@discordjs/voice");
const ffmpegStatic = require("ffmpeg-static") as typeof import("ffmpeg-static");
const { logMusic } = require("./musicSearch") as typeof import("./musicSearch");

/** Preferisci ffmpeg di sistema: ffmpeg-static su questa VPS SIGSEGV sugli ice cast. */
function resolveFfmpegBin() {
  const fromEnv = String(process.env.FFMPEG_PATH || "").trim();
  if (fromEnv) return fromEnv;
  for (const p of ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg"]) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  return ffmpegStatic || "ffmpeg";
}

const byGuild = new Map();
const VOLUME = Math.min(1, Math.max(0.05, Number(process.env.NATIVE_ALWAYS_ON_VOLUME || 0.7) || 0.7));
/** Gain radio sotto il TTS (mixer PCM): più basso = voce più udibile. */
const DUCK_VOLUME = Math.min(
  1,
  Math.max(0.02, Number(process.env.NATIVE_ALWAYS_ON_TTS_DUCK || 0.04) || 0.04),
);
/** Boost voce TTS nel mix (s16le, poi clamp). Al massimo pratico sopra la radio. */
const TTS_MIX_GAIN = Math.min(
  4,
  Math.max(1, Number(process.env.NATIVE_ALWAYS_ON_TTS_GAIN || 3.6) || 3.6),
);
const NATIVE_CHILL_FALLBACK =
  String(process.env.NATIVE_CHILL_STREAM_URL || "").trim() ||
  "https://ice4.somafm.com/groovesalad-128-mp3";

/** 20ms stereo s16le @ 48kHz */
const FRAME_BYTES = 48000 * 2 * 2 / 50; // 3840

function isDirectPlayableUrl(url?) {
  const u = String(url || "").trim();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/youtube\.com|youtu\.be|googlevideo\.com/i.test(u)) return false;
  return true;
}

function filterPlayableUrls(urls?) {
  const out: string[] = [];
  for (const raw of urls || []) {
    const u = String(raw || "").trim();
    if (isDirectPlayableUrl(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

/** Se la config è chill/YouTube, usa uno stream HTTP diretto ascoltabile in nativo. */
function resolveNativePlayableUrls(urls?, { allowChillFallback = true } = {}) {
  const playable = filterPlayableUrls(urls);
  if (playable.length) return playable;
  if (allowChillFallback && isDirectPlayableUrl(NATIVE_CHILL_FALLBACK)) {
    return [NATIVE_CHILL_FALLBACK];
  }
  return [];
}

/**
 * Readable PCM: radio continua + TTS opzionale mixato sopra.
 * Non termina mai da solo (finché non shutdown): così il player non va Idle a ogni clip TTS.
 */
class PcmDuckMixer extends Readable {
  radioBuf: Buffer;
  ttsBuf: Buffer;
  radioGain: number;
  /** true da duckForTts fino a unduck — forza gain basso anche tra clip TTS. */
  duckHold: boolean;
  ttsPlaying: boolean;
  ttsInputEnded: boolean;
  dead: boolean;
  _ttsDoneResolve: ((v: { ok: boolean }) => void) | null;

  constructor() {
    super({ highWaterMark: FRAME_BYTES * 30 });
    this.radioBuf = Buffer.alloc(0);
    this.ttsBuf = Buffer.alloc(0);
    this.radioGain = 1;
    this.duckHold = false;
    this.ttsPlaying = false;
    this.ttsInputEnded = false;
    this.dead = false;
    this._ttsDoneResolve = null;
  }

  setRadioGain(level?) {
    const n = Number(level);
    this.radioGain = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1));
  }

  setDuckHold(on?) {
    this.duckHold = Boolean(on);
    if (this.duckHold) this.setRadioGain(DUCK_VOLUME);
    else this.setRadioGain(1);
  }

  /** Gain effettivo: durante duck/TTS sempre DUCK_VOLUME, mai “dimenticato”. */
  _effectiveRadioGain() {
    if (this.duckHold || this.ttsPlaying) return DUCK_VOLUME;
    return this.radioGain > 0 ? this.radioGain : 1;
  }

  pushRadio(chunk?) {
    if (this.dead || !chunk?.length) return;
    this.radioBuf = Buffer.concat([this.radioBuf, chunk]);
    /* Buffer corto: meno latenza quando parte il TTS. */
    const max = FRAME_BYTES * (this.ttsPlaying || this.duckHold ? 8 : 20); // ~160ms / ~400ms
    if (this.radioBuf.length > max) {
      this.radioBuf = this.radioBuf.subarray(this.radioBuf.length - max);
    }
    this._drain();
  }

  beginTts() {
    this.ttsPlaying = true;
    this.ttsInputEnded = false;
    this.ttsBuf = Buffer.alloc(0);
    this.duckHold = true;
    this.setRadioGain(DUCK_VOLUME);
    /* Scarta coda radio accumulata: altrimenti 0.5–1s di sola radio prima della voce. */
    if (this.radioBuf.length > FRAME_BYTES * 2) {
      this.radioBuf = this.radioBuf.subarray(this.radioBuf.length - FRAME_BYTES * 2);
    }
    return new Promise<{ ok: boolean }>((resolve) => {
      this._ttsDoneResolve = resolve;
    });
  }

  pushTts(chunk?) {
    if (this.dead || !this.ttsPlaying || !chunk?.length) return;
    this.ttsBuf = Buffer.concat([this.ttsBuf, chunk]);
    const max = FRAME_BYTES * 100;
    if (this.ttsBuf.length > max) {
      this.ttsBuf = this.ttsBuf.subarray(this.ttsBuf.length - max);
    }
    this._drain();
  }

  endTtsInput() {
    this.ttsInputEnded = true;
    this._drain();
    /* Se la radio non sta spingendo frame, chiudi comunque il TTS (no deadlock 120s). */
    if (this.ttsPlaying && this.ttsInputEnded && this.ttsBuf.length === 0) {
      this._finishTts();
    }
  }

  _finishTts() {
    if (!this.ttsPlaying) return;
    this.ttsPlaying = false;
    this.ttsInputEnded = false;
    this.ttsBuf = Buffer.alloc(0);
    /* duckHold resta true fino a unduckAfterTts */
    const resolve = this._ttsDoneResolve;
    this._ttsDoneResolve = null;
    resolve?.({ ok: true });
  }

  _drain() {
    if (this.dead) return;
    /*
     * Prima: solo radio → aspetta FRAME radio.
     * Con TTS: se manca radio, pad silenzio così la voce non resta bloccata
     * (radioBuf vuoto a fine clip → altrimenti timeout 120s / lag enorme).
     */
    while (true) {
      const haveRadio = this.radioBuf.length >= FRAME_BYTES;
      const haveTtsFrame = this.ttsPlaying && this.ttsBuf.length >= FRAME_BYTES;
      const flushTtsTail =
        this.ttsPlaying && this.ttsInputEnded && this.ttsBuf.length > 0 && this.ttsBuf.length < FRAME_BYTES;
      const ttsDoneIdle =
        this.ttsPlaying && this.ttsInputEnded && this.ttsBuf.length === 0;

      if (ttsDoneIdle && !haveRadio) {
        this._finishTts();
        break;
      }
      if (!haveRadio && !haveTtsFrame && !flushTtsTail) break;
      if (!haveRadio && !this.ttsPlaying) break;

      let radioFrame: Buffer;
      if (haveRadio) {
        radioFrame = this.radioBuf.subarray(0, FRAME_BYTES);
        this.radioBuf = this.radioBuf.subarray(FRAME_BYTES);
      } else {
        radioFrame = Buffer.alloc(FRAME_BYTES);
      }

      let ttsFrame: Buffer | null = null;
      if (this.ttsPlaying) {
        if (this.ttsBuf.length >= FRAME_BYTES) {
          ttsFrame = this.ttsBuf.subarray(0, FRAME_BYTES);
          this.ttsBuf = this.ttsBuf.subarray(FRAME_BYTES);
        } else if (this.ttsInputEnded && this.ttsBuf.length > 0) {
          ttsFrame = Buffer.alloc(FRAME_BYTES);
          this.ttsBuf.copy(ttsFrame);
          this.ttsBuf = Buffer.alloc(0);
        } else if (this.ttsInputEnded) {
          this._finishTts();
        }
      }

      const out = Buffer.alloc(FRAME_BYTES);
      const gain = this._effectiveRadioGain();
      for (let i = 0; i < FRAME_BYTES; i += 2) {
        let sample = Math.round(radioFrame.readInt16LE(i) * gain);
        if (ttsFrame) sample += Math.round(ttsFrame.readInt16LE(i) * TTS_MIX_GAIN);
        if (sample > 32767) sample = 32767;
        else if (sample < -32768) sample = -32768;
        out.writeInt16LE(sample, i);
      }

      if (!this.push(out)) break;

      if (this.ttsPlaying && this.ttsInputEnded && this.ttsBuf.length === 0) {
        this._finishTts();
      }
    }
  }

  _read() {
    this._drain();
  }

  shutdown() {
    if (this.dead) return;
    this.dead = true;
    try {
      this._finishTts();
    } catch (_) {}
    try {
      this.push(null);
    } catch (_) {}
  }
}

function stopNativeAlwaysOnRadio(guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return false;
  const state = byGuild.get(gid);
  if (!state) return false;
  state.stopping = true;
  try {
    clearTimeout(state.restartTimer);
  } catch (_) {}
  state.restartTimer = null;
  try {
    state.mixer?.shutdown?.();
  } catch (_) {}
  state.mixer = null;
  try {
    state.player?.removeAllListeners?.();
  } catch (_) {}
  try {
    state.player?.stop?.(true);
  } catch (_) {}
  try {
    state.subscription?.unsubscribe?.();
  } catch (_) {}
  try {
    state.ffmpeg?.kill?.("SIGKILL");
  } catch (_) {}
  try {
    state.ffmpeg?.stdin?.destroy?.();
  } catch (_) {}
  try {
    state.ttsFfmpeg?.kill?.("SIGKILL");
  } catch (_) {}
  byGuild.delete(gid);
  return true;
}

function isNativeAlwaysOnRadioActive(guildId?) {
  const state = byGuild.get(String(guildId || "").trim());
  if (!state || state.stopping) return false;
  const st = state.player?.state?.status;
  return st === AudioPlayerStatus.Playing || st === AudioPlayerStatus.Buffering;
}

function isNativeAlwaysOnRadioPresent(guildId?) {
  const state = byGuild.get(String(guildId || "").trim());
  return Boolean(state && !state.stopping);
}

/** True solo se il player radio è ancora sottoscritto alla connection (altrimenti ffmpeg suona nel vuoto). */
function isNativeAlwaysOnRadioAudible(guildId?) {
  const gid = String(guildId || "").trim();
  const state = byGuild.get(gid);
  if (!state || state.stopping || state.ttsDuckHold) return false;
  if (!isNativeAlwaysOnRadioActive(gid)) return false;
  try {
    const subs = state.player?.subscribers;
    if (subs && typeof subs.size === "number") return subs.size > 0;
  } catch (_) {}
  return Boolean(state.subscription && !state.subscription.ended);
}

function getNativeAlwaysOnConnection(guildId?) {
  const state = byGuild.get(String(guildId || "").trim());
  return state?.connection || null;
}

function isTtsDuckHoldActive(guildId?) {
  const state = byGuild.get(String(guildId || "").trim());
  if (!state || state.stopping || !state.ttsDuckHold) return false;
  const heldFor = Date.now() - Number(state.ttsDuckHoldAt || 0);
  if (Number.isFinite(heldFor) && heldFor > 90_000) {
    logMusic("nativeAlwaysOn duck watchdog", { guildId: String(guildId || ""), heldForMs: heldFor });
    unduckAfterTts(guildId);
    return false;
  }
  return true;
}

function setResourceVolume(state?, level?) {
  const vol = Math.min(1, Math.max(0, Number(level) || 0));
  try {
    const resource = state?.player?.state?.resource;
    resource?.volume?.setVolume?.(vol);
  } catch (_) {}
  state.currentVolume = vol;
}

function applyMixerGain(state?, level?, { duckHold = null } = {}) {
  const n = Number(level);
  const vol = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1));
  try {
    if (duckHold === true) state?.mixer?.setDuckHold?.(true);
    else if (duckHold === false) state?.mixer?.setDuckHold?.(false);
    else state?.mixer?.setRadioGain?.(vol);
  } catch (_) {}
  state.currentVolume = vol;
  /* inlineVolume resta a VOLUME: il duck è solo nel mixer (radio vs TTS). */
  setResourceVolume(state, VOLUME);
}

/** Riattacca il player radio alla connection corrente (no-op se duck TTS attivo). */
function reclaimNativeAlwaysOnSubscription(guildId?, connection?) {
  const gid = String(guildId || "").trim();
  const state = byGuild.get(gid);
  if (!state || state.stopping) return { ok: false as const, reason: "inactive" };
  if (state.ttsDuckHold) return { ok: false as const, reason: "duck_hold" };
  const conn = connection || state.connection;
  if (!conn) return { ok: false as const, reason: "no_connection" };
  try {
    state.subscription?.unsubscribe?.();
  } catch (_) {}
  try {
    state.subscription = conn.subscribe(state.player);
    state.connection = conn;
  } catch (err) {
    return { ok: false as const, reason: err?.message || "subscribe_failed" };
  }
  applyMixerGain(state, 1, { duckHold: false });
  if (!isNativeAlwaysOnRadioActive(gid) && !state.restartTimer) {
    scheduleRestart(state, 250);
  }
  return { ok: Boolean(state.subscription), reason: state.subscription ? null : "subscribe_null" };
}

/** Marca duck: abbassa gain mixer, radio ffmpeg resta vivo. */
function duckForTts(guildId?) {
  const gid = String(guildId || "").trim();
  const state = byGuild.get(gid);
  if (!state || state.stopping) return { ok: false as const, reason: "inactive" };
  const already = Boolean(state.ttsDuckHold);
  state.ttsDuckHold = true;
  state.ttsDuckHoldAt = Date.now();
  applyMixerGain(state, DUCK_VOLUME, { duckHold: true });
  try {
    if (state.connection) {
      state.subscription = state.connection.subscribe(state.player);
    }
  } catch (_) {}
  return { ok: true as const, connection: state.connection, already };
}

/** Ripristina gain radio; non restart se lo stream è ancora vivo. */
function unduckAfterTts(guildId?) {
  const gid = String(guildId || "").trim();
  const state = byGuild.get(gid);
  if (!state || state.stopping) return { ok: false as const };
  state.ttsDuckHold = false;
  state.ttsDuckDepth = 0;
  state.ttsDuckHoldAt = 0;
  state.ttsMixActive = false;
  try {
    state.ttsFfmpeg?.kill?.("SIGKILL");
  } catch (_) {}
  state.ttsFfmpeg = null;
  applyMixerGain(state, 1, { duckHold: false });
  try {
    const { getVoiceConnection } = require("@discordjs/voice") as typeof import("@discordjs/voice");
    const live = getVoiceConnection(gid);
    if (live) state.connection = live;
  } catch (_) {}
  try {
    if (state.connection) {
      state.subscription = state.connection.subscribe(state.player);
    }
  } catch (_) {}
  const ffAlive = Boolean(state.ffmpeg && !state.ffmpeg.killed && state.ffmpeg.exitCode == null);
  if (!ffAlive && !state.restartTimer) {
    scheduleRestart(state, 350);
  }
  return { ok: true as const, stillHeld: false as const };
}

function scheduleRestart(state?, delayMs = 1200) {
  if (state.stopping || state?.ttsMixActive) return;
  /* Single-flight: non accavallare Idle + ffmpeg close (era kill/restart ogni ~2s). */
  if (state.restartTimer) return;
  const fails = Math.min(8, Math.max(0, Number(state.restartFails || 0)));
  const backoff = Math.max(Number(delayMs) || 1200, 800 * Math.pow(1.6, fails));
  state.restartTimer = setTimeout(() => {
    state.restartTimer = null;
    if (state.stopping || state.ttsMixActive || byGuild.get(state.guildId) !== state) return;
    void playNextUrl(state).catch(() => {});
  }, Math.min(30_000, backoff));
  state.restartTimer.unref?.();
}

/** Player Idle ma ffmpeg ancora vivo (DAVE/underrun): ripristina resource, non uccidere lo stream. */
function recoverPlayerWhileFfmpegAlive(state?) {
  if (!state || state.stopping || state.ttsMixActive) return false;
  const ff = state.ffmpeg;
  const ffAlive = Boolean(ff && !ff.killed && ff.exitCode == null);
  if (!ffAlive) return false;
  try {
    state.mixer?.shutdown?.();
  } catch (_) {}
  state.mixer = new PcmDuckMixer();
  state.mixer.setDuckHold(Boolean(state.ttsDuckHold));
  const resource = createAudioResource(state.mixer, {
    inputType: StreamType.Raw,
    inlineVolume: true,
  });
  try {
    resource.volume?.setVolume(VOLUME);
  } catch (_) {}
  state.currentVolume = state.ttsDuckHold ? DUCK_VOLUME : VOLUME;
  try {
    state.player.play(resource);
  } catch (_) {
    return false;
  }
  state.restartFails = 0;
  return true;
}

function attachFfmpegErrorCapture(ff?) {
  let errBuf = "";
  ff.stderr?.on?.("data", (chunk?) => {
    errBuf += String(chunk || "");
    if (errBuf.length > 800) errBuf = errBuf.slice(-800);
  });
  ff.on("error", (err?) => {
    ff._vcErr = err?.message || String(err || "spawn_error");
  });
  ff.on("close", (code?) => {
    if (code && code !== 0 && !ff._vcErr) {
      ff._vcErr = errBuf.trim() || `ffmpeg_exit_${code}`;
    }
  });
  return ff;
}

function spawnFfmpegPcm(url?) {
  const bin = resolveFfmpegBin();
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    /* Icecast live: meno buffer di probe → meno latenza percepita. */
    "-fflags",
    "nobuffer+discardcorrupt",
    "-flags",
    "low_delay",
    "-analyzeduration",
    "0",
    "-probesize",
    "32768",
    "-reconnect",
    "1",
    "-reconnect_streamed",
    "1",
    "-reconnect_at_eof",
    "1",
    "-reconnect_delay_max",
    "5",
    "-user_agent",
    "Mozilla/5.0 (compatible; ViniliRadio/1.0)",
    "-i",
    String(url),
    "-vn",
    "-dn",
    "-sn",
    "-f",
    "s16le",
    "-ar",
    "48000",
    "-ac",
    "2",
    "pipe:1",
  ];
  return attachFfmpegErrorCapture(
    spawn(String(bin), args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }),
  );
}

function spawnFfmpegTtsPcm(ttsFilePath?) {
  const bin = resolveFfmpegBin();
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    /* File locale corto: niente probe lungo prima del primo PCM. */
    "-analyzeduration",
    "0",
    "-probesize",
    "32768",
    "-i",
    String(ttsFilePath),
    "-vn",
    "-dn",
    "-sn",
    /* Pre-boost + soft limiter: TTS spesso troppo basso vs radio. */
    "-af",
    "volume=2.2,alimiter=limit=0.95:attack=5:release=50",
    "-f",
    "s16le",
    "-ar",
    "48000",
    "-ac",
    "2",
    "pipe:1",
  ];
  return attachFfmpegErrorCapture(
    spawn(String(bin), args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }),
  );
}

/**
 * Inject TTS nel mixer PCM senza killare la radio.
 * Radio resta continua; gain abbassato finché ttsDuckHold.
 */
async function playTtsMixOnRadio(guildId?, ttsFilePath?) {
  const gid = String(guildId || "").trim();
  const file = String(ttsFilePath || "").trim();
  const state = byGuild.get(gid);
  if (!state || state.stopping) return { ok: false as const, reason: "inactive" };
  if (!file || !fs.existsSync(file)) return { ok: false as const, reason: "missing_tts_file" };
  if (!state.mixer || state.mixer.dead) {
    /* Mixer assente: forza ripartenza radio poi riprova una volta. */
    await playNextUrl(state).catch(() => false);
  }
  if (!state.mixer || state.mixer.dead) return { ok: false as const, reason: "no_mixer" };

  state.ttsDuckHold = true;
  state.ttsDuckHoldAt = Date.now();
  state.ttsMixActive = true;
  try {
    clearTimeout(state.restartTimer);
  } catch (_) {}
  state.restartTimer = null;

  try {
    if (state.connection) {
      state.subscription = state.connection.subscribe(state.player);
    }
  } catch (_) {}

  applyMixerGain(state, DUCK_VOLUME, { duckHold: true });

  try {
    state.ttsFfmpeg?.kill?.("SIGKILL");
  } catch (_) {}

  const donePromise = state.mixer.beginTts();
  const ttsFf = spawnFfmpegTtsPcm(file);
  state.ttsFfmpeg = ttsFf;
  if (!ttsFf.stdout) {
    state.ttsMixActive = false;
    state.mixer.endTtsInput();
    return { ok: false as const, reason: "ffmpeg_no_stdout" };
  }

  ttsFf.stdout.on("data", (chunk?) => {
    try {
      state.mixer?.pushTts?.(chunk);
    } catch (_) {}
  });
  ttsFf.on("close", () => {
    try {
      state.mixer?.endTtsInput?.();
    } catch (_) {}
  });
  ttsFf.on("error", () => {
    try {
      state.mixer?.endTtsInput?.();
    } catch (_) {}
  });

  const timed = await Promise.race([
    donePromise,
    new Promise<{ ok: boolean; reason?: string }>((resolve) => {
      /* 45s basta per clip lunghe; 120s lasciava radio abbassata “per sempre” in caso di bug. */
      setTimeout(() => resolve({ ok: false, reason: "tts_mix_timeout" }), 45_000).unref?.();
    }),
  ]);

  try {
    state.ttsFfmpeg?.kill?.("SIGKILL");
  } catch (_) {}
  state.ttsFfmpeg = null;
  state.ttsMixActive = false;

  if (!timed?.ok) {
    logMusic("nativeAlwaysOn tts mix fail", { guildId: gid, err: timed?.reason || "mix_failed" });
    try {
      state.mixer?.endTtsInput?.();
    } catch (_) {}
    try {
      if (state.mixer?.ttsPlaying) state.mixer._finishTts?.();
    } catch (_) {}
    /* Timeout/fail: non lasciare duckHold appeso. */
    unduckAfterTts(gid);
    return { ok: false as const, reason: timed?.reason || "mix_failed" };
  }

  /* Tra un clip e l’altro resta ducked finché unduck. */
  if (state.ttsDuckHold) applyMixerGain(state, DUCK_VOLUME, { duckHold: true });
  else applyMixerGain(state, 1, { duckHold: false });
  return { ok: true as const };
}

async function playNextUrl(state?) {
  if (!state || state.stopping || state.ttsMixActive) return false;
  if (state.playNextBusy) return false;
  state.playNextBusy = true;
  try {
    const urls = state.urls || [];
    if (!urls.length) return false;

    const attempts = urls.length;
    for (let i = 0; i < attempts; i += 1) {
      if (state.stopping) return false;
      const idx = (Number(state.urlIndex || 0) + i) % urls.length;
      const url = urls[idx];
      try {
        try {
          state.ffmpeg?.kill?.("SIGKILL");
        } catch (_) {}
        state.ffmpeg = null;

        if (!state.mixer || state.mixer.dead) {
          state.mixer = new PcmDuckMixer();
          state.mixer.setDuckHold(Boolean(state.ttsDuckHold));
          const resource = createAudioResource(state.mixer, {
            inputType: StreamType.Raw,
            inlineVolume: true,
          });
          try {
            resource.volume?.setVolume(VOLUME);
          } catch (_) {}
          state.currentVolume = state.ttsDuckHold ? DUCK_VOLUME : VOLUME;
          state.player.play(resource);
        } else {
          state.mixer.setDuckHold(Boolean(state.ttsDuckHold));
        }

        const ff = spawnFfmpegPcm(url);
        state.ffmpeg = ff;
        if (!ff.stdout) throw new Error("ffmpeg_no_stdout");

        ff.stdout.on("data", (chunk?) => {
          try {
            state.mixer?.pushRadio?.(chunk);
          } catch (_) {}
        });
        ff.on("close", () => {
          if (state.stopping || state.ttsMixActive) return;
          if (byGuild.get(state.guildId) !== state) return;
          if (state.ffmpeg !== ff) return;
          state.ffmpeg = null;
          state.restartFails = Math.min(8, Number(state.restartFails || 0) + 1);
          scheduleRestart(state, 1200);
        });

        state.urlIndex = idx;
        state.startedAt = Date.now();
        try {
          await entersState(state.player, AudioPlayerStatus.Playing, 8_000);
        } catch (err) {
          const detail = ff._vcErr || err?.message || "not_playing";
          throw new Error(detail);
        }
        state.restartFails = 0;
        return true;
      } catch (err) {
        logMusic("nativeAlwaysOn url fail", {
          guildId: state.guildId,
          url: String(url || "").slice(0, 80),
          err: err?.message || err,
        });
        try {
          state.ffmpeg?.kill?.("SIGKILL");
        } catch (_) {}
        state.ffmpeg = null;
        state.restartFails = Math.min(8, Number(state.restartFails || 0) + 1);
      }
    }
    scheduleRestart(state, 5000);
    return false;
  } finally {
    state.playNextBusy = false;
  }
}

function bindPlayer(state?) {
  state.player.on(AudioPlayerStatus.Idle, () => {
    if (state.stopping || state.ttsMixActive) return;
    /* Idle con ffmpeg vivo = glitch voice/DAVE: ripristina player, non ruotare URL/kill. */
    if (recoverPlayerWhileFfmpegAlive(state)) return;
    const livedMs = Date.now() - Number(state.startedAt || 0);
    try {
      state.mixer?.shutdown?.();
    } catch (_) {}
    state.mixer = null;
    /* Ruota URL solo se è morto subito (stream rotto), non su Idle sporadici. */
    if (livedMs > 0 && livedMs < 2500) {
      state.urlIndex = (Number(state.urlIndex || 0) + 1) % Math.max(1, state.urls.length);
      state.restartFails = Math.min(8, Number(state.restartFails || 0) + 1);
    }
    scheduleRestart(state, livedMs < 2500 ? 1500 : 2500);
  });
  state.player.on("error", (err?) => {
    if (state.stopping || state.ttsMixActive) return;
    logMusic("nativeAlwaysOn player err", {
      guildId: state.guildId,
      err: err?.message || err,
    });
    if (recoverPlayerWhileFfmpegAlive(state)) return;
    try {
      state.mixer?.shutdown?.();
    } catch (_) {}
    state.mixer = null;
    state.restartFails = Math.min(8, Number(state.restartFails || 0) + 1);
    scheduleRestart(state, 2000);
  });
}

async function ensureNativeAlwaysOnRadio({ guildId, connection, urls, key, label, allowChillFallback = true }) {
  const gid = String(guildId || "").trim();
  if (!gid || !connection) return { ok: false, reason: "invalid" };
  const playable = resolveNativePlayableUrls(urls, { allowChillFallback });
  if (!playable.length) return { ok: false, reason: "no_direct_url" };

  const wantKey = String(key || "").trim() || "radio";
  const existing = byGuild.get(gid);
  /* Non ricreare a ogni ensure: Idle/restartTimer = stream vivo, evita leave/join audio. */
  if (existing && !existing.stopping && existing.key === wantKey) {
    existing.connection = connection;
    if (!existing.ttsDuckHold) {
      reclaimNativeAlwaysOnSubscription(gid, connection);
    }
    if (!existing.ttsDuckHold && !isNativeAlwaysOnRadioActive(gid) && !existing.restartTimer) {
      scheduleRestart(existing, 250);
    }
    return { ok: true, reused: true, label: existing.label };
  }

  if (existing) stopNativeAlwaysOnRadio(gid);

  const player = createAudioPlayer({
    behaviors: { noSubscriber: NoSubscriberBehavior.Play },
  });
  const subscription = connection.subscribe(player);
  if (!subscription) {
    try {
      player.stop(true);
    } catch (_) {}
    return { ok: false, reason: "subscribe_failed" };
  }
  const state = {
    guildId: gid,
    connection,
    player,
    subscription,
    urls: playable,
    urlIndex: 0,
    key: wantKey,
    label: String(label || wantKey),
    ffmpeg: null,
    ttsFfmpeg: null,
    mixer: null,
    restartTimer: null,
    restartFails: 0,
    playNextBusy: false,
    startedAt: 0,
    stopping: false,
    ttsDuckHold: false,
    ttsDuckHoldAt: 0,
    ttsDuckDepth: 0,
    ttsMixActive: false,
    currentVolume: VOLUME,
  };
  byGuild.set(gid, state);
  bindPlayer(state);
  const ok = await playNextUrl(state);
  if (!ok) {
    stopNativeAlwaysOnRadio(gid);
    return { ok: false, reason: "play_failed" };
  }
  return { ok: true, reused: false, label: state.label };
}

export = {
  ensureNativeAlwaysOnRadio,
  stopNativeAlwaysOnRadio,
  isNativeAlwaysOnRadioActive,
  isNativeAlwaysOnRadioPresent,
  isNativeAlwaysOnRadioAudible,
  reclaimNativeAlwaysOnSubscription,
  getNativeAlwaysOnConnection,
  isTtsDuckHoldActive,
  duckForTts,
  unduckAfterTts,
  playTtsMixOnRadio,
  filterPlayableUrls,
  resolveNativePlayableUrls,
  isDirectPlayableUrl,
  NATIVE_CHILL_FALLBACK,
  DUCK_VOLUME,
  TTS_MIX_GAIN,
  VOLUME,
};
