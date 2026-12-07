/**
 * Automod vocale — SOLO voce umana in chill (vocaleLounge1).
 * Niente testo chat, niente altre vocali, niente lounge 2/3.
 * STT sul ring per-utente → hate → Sanziona reg. 1.2.
 */
const fs = require("fs") as typeof import("fs");
const os = require("os") as typeof import("os");
const path = require("path") as typeof import("path");
const { Collection } = require("discord.js") as typeof import("discord.js");

const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const {
  CAPTURE_MAX_SEC,
  PCM_SAMPLE_RATE,
  PCM_CHANNELS,
  extractVoiceCaptureUserClip,
  listVoiceCaptureUserStates,
  startVoiceContinuousCapture,
  stopVoiceContinuousCapture,
  isVoiceCaptureActive,
  isVoiceCaptureConnectionLive,
} = require("../../Community/services/voiceContinuousCaptureService") as typeof import("../../Community/services/voiceContinuousCaptureService");
const {
  transcribeClipAudioFile,
  resolveTranscriptionProvider,
  isSttGloballyRateLimited,
} = require("../../Community/services/voiceClipTranscribe") as typeof import("../../Community/services/voiceClipTranscribe");
const { findHateSpeechMatchForVoice } = require("../utils/automodHateSpeechMatch") as typeof import("../utils/automodHateSpeechMatch");
const {
  countPreviousRuleCases,
  resolveStaffRegolaSanction,
  buildDefaultReason,
  buildDynoArgs,
} = require("../utils/staffRegolamentoSteps") as typeof import("../utils/staffRegolamentoSteps");
const { executeDynoModerationCommand } = require("../utils/dynoModerationCommands") as typeof import("../utils/dynoModerationCommands");
const { isAutoModRoleExemptMember } = require("./automodExempt") as typeof import("./automodExempt");

const RULE_DOT = "1.2";
const PROTECTED_ROLE_KEYS = [
  "Staff",
  "Helper",
  "Mod",
  "SeniorModerator",
  "HighStaff",
  "Director",
  "Admin",
  "Manager",
  "Founder",
];
const TICK_MS = 400;
/* Finestra più lunga = Whisper capisce meglio il contesto. */
const WINDOW_SEC = 4.0;
const SILENCE_END_MS = 400;
/* Coda Groq ~3.2s: force solo su parlato continuo lungo. */
const FORCE_CHECK_WHILE_SPEAKING_MS = 7_000;
const COOLDOWN_CLEAN_MS = 800;
const COOLDOWN_HIT_MS = 90_000;
const COOLDOWN_ERR_MS = 5_000;
const COOLDOWN_RATE_LIMIT_MS = 3_500;
const MIN_PCM_BYTES = PCM_SAMPLE_RATE * PCM_CHANNELS * 2 * 0.45;
const MIN_PCM_RMS = 110;
const WAV_RATE = 16_000;
const MAX_STT_IN_FLIGHT = 1;
const GROQ_STT_MODEL = "whisper-large-v3";
const STT_JUNK_RE =
  /^(?:\.{1,}|…+|grazie\.?|grazie a tutti\.?|thanks\.?|thank you\.?|il video|sottotitoli .+|music|\[.*\]|\(.*\))$/iu;

const userGate = new Map();
let transcriptionMissingLogged = false;
let emptyChillSince = 0;
let joinFailCooldownUntil = 0;
let sttInFlight = 0;
let lastAlwaysOnNudgeAt = 0;

function envDisabled() {
  return String(process.env.VOICE_AUTOMOD_STT || "1").trim() === "0";
}

function targetVoiceChannelId() {
  return String(IDs?.channels?.vocaleLounge1 || "1442569101225496819").trim();
}

function mainGuildId() {
  return String(IDs?.guilds?.main || "").trim();
}

function getGate(userId?) {
  const uid = String(userId || "");
  let row = userGate.get(uid);
  if (!row) {
    row = {
      inFlight: false,
      cooldownUntil: 0,
      lastAudioSeen: 0,
      lastCheckAt: 0,
      lastTranscript: "",
    };
    userGate.set(uid, row);
  }
  return row;
}

function isJunkTranscript(text?) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t) return true;
  if (t.length < 2) return true;
  if (STT_JUNK_RE.test(t)) return true;
  /* Solo punteggiatura / emoji */
  if (!/[\p{L}\p{N}]/u.test(t)) return true;
  return false;
}

function rmDirSafe(dir?) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
  }
}

function pcmRms(pcm?) {
  if (!pcm?.length || pcm.length < 4) return 0;
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const s = pcm.readInt16LE(i);
    sum += s * s;
    n += 1;
  }
  return n ? Math.sqrt(sum / n) : 0;
}

/** 48k mono PCM → WAV 16k (media a blocchi, niente decimazione grezza). */
function pcmBufferToWav16k(pcmBuffer?, outPath?) {
  const frameBytes = PCM_CHANNELS * 2;
  let pcm = pcmBuffer;
  if (!pcm?.length || pcm.length < frameBytes) throw new Error("silent");
  const remainder = pcm.length % frameBytes;
  if (remainder) pcm = pcm.subarray(0, pcm.length - remainder);
  if (pcm.length < MIN_PCM_BYTES) throw new Error("silent");
  if (pcmRms(pcm) < MIN_PCM_RMS) throw new Error("silent");

  const step = Math.max(1, Math.round(PCM_SAMPLE_RATE / WAV_RATE));
  const inSamples = Math.floor(pcm.length / 2);
  const outSamples = Math.floor(inSamples / step);
  if (outSamples < Math.floor(WAV_RATE * 0.4)) throw new Error("silent");
  const data = Buffer.alloc(outSamples * 2);
  for (let i = 0; i < outSamples; i += 1) {
    let sum = 0;
    let n = 0;
    const base = i * step;
    for (let k = 0; k < step; k += 1) {
      const idx = (base + k) * 2;
      if (idx + 1 >= pcm.length) break;
      sum += pcm.readInt16LE(idx);
      n += 1;
    }
    const sample = n ? Math.round(sum / n) : 0;
    data.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(WAV_RATE, 24);
  header.writeUInt32LE(WAV_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  fs.writeFileSync(outPath, Buffer.concat([header, data]));
}

function resolveSanctionChannel(guild?) {
  const sid = String(IDs?.channels?.sanzioniUtenti || "").trim();
  const stid = String(IDs?.channels?.staffCmds || "").trim();
  const sanz = sid ? guild?.channels?.cache?.get(sid) : null;
  if (sanz?.isTextBased?.()) return sanz;
  const staff = stid ? guild?.channels?.cache?.get(stid) : null;
  if (staff?.isTextBased?.()) return staff;
  return null;
}

function createBotSanctionProxy(guild?, client?, channel?) {
  const me = guild?.members?.me || null;
  return {
    id: `voice-automod-${Date.now()}`,
    channel,
    channelId: channel?.id,
    invokeChannel: channel,
    invokeChannelId: channel?.id,
    guild,
    author: client.user,
    member: me,
    client,
    mentions: { users: new Collection(), channels: new Collection(), roles: new Collection() },
    fromSanzionaAppCommand: true,
    fromVoiceAutomod: true,
    forceModCase: true,
    deletable: false,
    async reply(payload?) {
      if (typeof channel?.send === "function") return channel.send(payload).catch(() => null);
      return null;
    },
  };
}

function shouldInspectUser(gate?, lastAudioAt?, now?) {
  if (!lastAudioAt || lastAudioAt <= 0) return false;
  if (gate.inFlight) return false;
  if (now < Number(gate.cooldownUntil || 0)) return false;
  const newAudio = lastAudioAt > Number(gate.lastAudioSeen || 0);
  if (!newAudio) return false;
  const quietFor = now - lastAudioAt;
  /* Fine enunciato: silenzio breve dopo audio nuovo → 1 STT (non brucia RPM). */
  if (quietFor >= SILENCE_END_MS) return true;
  /* Parlato continuo lunghissimo */
  if (now - Number(gate.lastCheckAt || 0) >= FORCE_CHECK_WHILE_SPEAKING_MS) return true;
  return false;
}

function chillHumanIds(voiceChannel?) {
  const ids = new Set();
  for (const m of voiceChannel?.members?.values?.() || []) {
    if (!m?.user || m.user.bot) continue;
    ids.add(String(m.id));
  }
  return ids;
}

function protectedRoleIdSet(guildId?) {
  const ids = new Set(
    PROTECTED_ROLE_KEYS.map((k?) => String(IDs?.roles?.[k] || "").trim()).filter(Boolean),
  );
  try {
    const { getTenantModerationExtrasSync } = require("../../../MultiGuild/core/tenantModerationSettings") as typeof import("../../../MultiGuild/core/tenantModerationSettings");
    for (const raw of getTenantModerationExtrasSync(guildId)?.protectedRoleIds || []) {
      const id = String(raw || "").trim();
      if (id) ids.add(id);
    }
  } catch (_) {}
  return ids;
}

function memberHasProtectedRole(member?, guild?) {
  if (!member?.roles?.cache) return false;
  if (String(guild?.ownerId || "") === String(member.id || "")) return true;
  const protectedIds = protectedRoleIdSet(guild?.id);
  for (const roleId of protectedIds) {
    if (member.roles.cache.has(roleId)) return true;
  }
  return false;
}

function shouldSkipVoiceAutomodTarget(member?, guild?) {
  if (!member || !guild) return true;
  if (member.user?.bot) return true;
  if (memberHasProtectedRole(member, guild)) return true;
  if (isAutoModRoleExemptMember(guild, member)) return true;
  return false;
}

async function ensureChillCapture(client?, guild?) {
  const targetId = targetVoiceChannelId();
  const voiceChannel = guild.channels.cache.get(targetId) || (await guild.channels.fetch(targetId).catch(() => null));
  if (!voiceChannel?.isVoiceBased?.()) return false;

  const humans = chillHumanIds(voiceChannel);
  if (!humans.size) {
    if (!emptyChillSince) emptyChillSince = Date.now();
    /* Aspetta 45s vuota prima di mollare: evita leave/join se qualcuno rientra subito. */
    if (Date.now() - emptyChillSince < 45_000) {
      return isVoiceCaptureActive(guild.id) && isVoiceCaptureConnectionLive(guild.id);
    }
    if (isVoiceCaptureActive(guild.id)) {
      const snap = listVoiceCaptureUserStates(guild.id);
      if (snap && String(snap.voiceChannelId) === targetId) {
        await stopVoiceContinuousCapture(guild.id, client).catch(() => false);
      }
    }
    return false;
  }
  emptyChillSince = 0;

  const nudgeAlwaysOnRadio = () => {
    const nowNudge = Date.now();
    if (nowNudge - lastAlwaysOnNudgeAt < 12_000) return;
    lastAlwaysOnNudgeAt = nowNudge;
    try {
      const { ensureAlwaysOnForGuild } = require("../../../shared/music/services/musicAlwaysOn") as typeof import("../../../shared/music/services/musicAlwaysOn");
      void ensureAlwaysOnForGuild(client, guild.id, { force: true }).catch(() => {});
    } catch (_) {}
  };

  if (isVoiceCaptureActive(guild.id) && isVoiceCaptureConnectionLive(guild.id)) {
    const snap = listVoiceCaptureUserStates(guild.id);
    if (snap && String(snap.voiceChannelId) === targetId) {
      nudgeAlwaysOnRadio();
      return true;
    }
  }

  if (Date.now() < joinFailCooldownUntil) {
    return isVoiceCaptureActive(guild.id) && isVoiceCaptureConnectionLive(guild.id);
  }

  const started = await startVoiceContinuousCapture({
    guildId: guild.id,
    voiceChannel,
    client,
    botUserId: client?.user?.id,
    allowNativeJoin: true,
  }).catch(() => null);
  if (!started?.ok) {
    joinFailCooldownUntil = Date.now() + 30_000;
    return false;
  }
  joinFailCooldownUntil = 0;
  nudgeAlwaysOnRadio();
  return true;
}

async function applyRuleSanction({ guild, client, userId, match, transcript }) {
  const member =
    guild.members.cache.get(userId) ||
    (await guild.members.fetch(userId).catch(() => null));
  if (shouldSkipVoiceAutomodTarget(member, guild)) {
    return { ok: false, reason: "protected" };
  }

  const previousCount = await countPreviousRuleCases(guild.id, userId, RULE_DOT);
  const resolved = resolveStaffRegolaSanction(RULE_DOT, previousCount);
  if (!resolved) return { ok: false, reason: "unresolved" };

  const term = String(match?.term || match?.source || "blacklist").slice(0, 80);
  const quote = String(transcript || "").replace(/\s+/g, " ").trim().slice(0, 140);
  const extra = quote
    ? `Automod vocale chill («${term}»): «${quote}»`
    : `Automod vocale chill («${term}»)`;
  const reason = buildDefaultReason(RULE_DOT, resolved.stepIndex, extra);
  const dyno = buildDynoArgs(userId, resolved, reason);
  if (!dyno?.cmd || !dyno.args?.length) return { ok: false, reason: "unsupported" };

  const channel = resolveSanctionChannel(guild);
  if (!channel) return { ok: false, reason: "no_channel" };

  const proxy = createBotSanctionProxy(guild, client, channel);
  await executeDynoModerationCommand(dyno.cmd, proxy, dyno.args, client);
  return { ok: true, cmd: dyno.cmd, stepIndex: resolved.stepIndex };
}

async function inspectUser({ client, guild, userId }) {
  const gate = getGate(userId);
  if (sttInFlight >= MAX_STT_IN_FLIGHT) return;
  gate.inFlight = true;
  sttInFlight += 1;
  const now = Date.now();
  try {
    const member =
      guild.members.cache.get(userId) ||
      (await guild.members.fetch(userId).catch(() => null));
    const extracted = extractVoiceCaptureUserClip(guild.id, userId, WINDOW_SEC, { minSec: 0.45 });
    gate.lastCheckAt = now;
    if (shouldSkipVoiceAutomodTarget(member, guild)) {
      gate.lastAudioSeen = Math.max(Number(gate.lastAudioSeen || 0), Number(extracted?.lastAudioAt || now));
      gate.cooldownUntil = now + COOLDOWN_HIT_MS;
      return;
    }

    if (!extracted?.ok) {
      /* Non avanzare lastAudioSeen: ritenta lo stesso enunciato dopo cooldown. */
      gate.cooldownUntil = now + COOLDOWN_CLEAN_MS;
      return;
    }
    if (String(extracted.voiceChannelId || "") !== targetVoiceChannelId()) {
      gate.cooldownUntil = now + COOLDOWN_CLEAN_MS;
      return;
    }

    const audioAt = Number(extracted.lastAudioAt || 0);
    const tmpDir = path.join(os.tmpdir(), "vc-voice-automod", `${guild.id}-${userId}-${now}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const wavPath = path.join(tmpDir, "utterance.wav");
    try {
      pcmBufferToWav16k(extracted.pcm, wavPath);
      /* Prompt = coda trascrizione precedente (uso ufficiale Whisper, niente istruzioni). */
      const continuity = String(gate.lastTranscript || "").replace(/\s+/g, " ").trim().slice(-240);
      const transcribed = await transcribeClipAudioFile(wavPath, {
        language: "it",
        provider: "auto",
        model: GROQ_STT_MODEL,
        prompt: continuity || "",
      });
      if (!transcribed?.ok || !String(transcribed.text || "").trim()) {
        if (transcribed?.reason === "rate_limited") {
          /* ritenta stesso audio quando lo slot Groq si libera */
          gate.cooldownUntil = now + COOLDOWN_RATE_LIMIT_MS;
          return;
        }
        gate.lastAudioSeen = Math.max(Number(gate.lastAudioSeen || 0), audioAt);
        gate.cooldownUntil = now + COOLDOWN_CLEAN_MS;
        return;
      }
      const text = String(transcribed.text || "").replace(/\s+/g, " ").trim();
      gate.lastAudioSeen = Math.max(Number(gate.lastAudioSeen || 0), audioAt);
      if (isJunkTranscript(text)) {
        gate.cooldownUntil = now + COOLDOWN_CLEAN_MS;
        return;
      }
      /* Evita echo del prompt di continuità. */
      if (continuity && text.toLowerCase() === continuity.toLowerCase()) {
        gate.cooldownUntil = now + COOLDOWN_CLEAN_MS;
        return;
      }
      gate.lastTranscript = text.slice(0, 280);
      const match = findHateSpeechMatchForVoice(text);
      if (!match) {
        gate.cooldownUntil = now + COOLDOWN_CLEAN_MS;
        return;
      }
      const out = await applyRuleSanction({
        guild,
        client,
        userId,
        match,
        transcript: text,
      });
      gate.cooldownUntil = now + (out?.ok ? COOLDOWN_HIT_MS : COOLDOWN_ERR_MS);
    } finally {
      rmDirSafe(tmpDir);
    }
  } catch (_) {
    gate.cooldownUntil = Date.now() + COOLDOWN_ERR_MS;
  } finally {
    gate.inFlight = false;
    sttInFlight = Math.max(0, sttInFlight - 1);
  }
}

async function tick(client?) {
  if (envDisabled()) return;
  if (!resolveTranscriptionProvider("auto")) {
    if (!transcriptionMissingLogged) {
      transcriptionMissingLogged = true;
      global.logger?.warn?.("[voiceAutomod] STT non configurato (GROQ_API_KEY / OPENAI_API_KEY): skip.");
    }
    return;
  }

  const gid = mainGuildId();
  if (!gid) return;
  const guild = client?.guilds?.cache?.get(gid) || (await client?.guilds?.fetch?.(gid).catch(() => null));
  if (!guild) return;

  const ready = await ensureChillCapture(client, guild);
  if (!ready) return;
  if (isSttGloballyRateLimited()) return;

  const snap = listVoiceCaptureUserStates(guild.id);
  if (!snap || String(snap.voiceChannelId) !== targetVoiceChannelId()) return;
  if (!isVoiceCaptureConnectionLive(guild.id)) return;

  const chill =
    guild.channels.cache.get(targetVoiceChannelId()) ||
    (await guild.channels.fetch(targetVoiceChannelId()).catch(() => null));
  if (!chill?.isVoiceBased?.()) return;
  const humansInChill = chillHumanIds(chill);

  const now = Date.now();
  /* Chi ha parlato per ultimo prima: con più voci non si resta bloccati sul primo. */
  const ranked = [...(snap.users || [])]
    .map((row?) => ({
      userId: String(row?.userId || "").trim(),
      lastAudioAt: Number(row?.lastAudioAt || 0),
    }))
    .filter((row?) => row.userId && humansInChill.has(row.userId))
    .sort((a?, b?) => b.lastAudioAt - a.lastAudioAt);

  /* Una sola coda STT: prende il parlato più recente a fine frase. */
  for (const row of ranked) {
    if (sttInFlight >= MAX_STT_IN_FLIGHT) break;
    const gate = getGate(row.userId);
    if (!shouldInspectUser(gate, row.lastAudioAt, now)) continue;
    void inspectUser({ client, guild, userId: row.userId });
    break;
  }
}

function startVoiceAutomodListenLoop(client?) {
  if (!client || client._voiceAutomodListenStarted) return;
  if (envDisabled()) return;
  client._voiceAutomodListenStarted = true;
  const run = () => {
    tick(client).catch(() => {});
  };
  run();
  const timer = setInterval(run, TICK_MS);
  timer.unref?.();
  client._voiceAutomodListenInterval = timer;
}

export = {
  startVoiceAutomodListenLoop,
  targetVoiceChannelId,
};
