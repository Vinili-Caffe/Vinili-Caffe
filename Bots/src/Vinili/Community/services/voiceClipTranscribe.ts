const fs = require("fs") as typeof import("fs");
const { spawn } = require("child_process") as typeof import("child_process");
const ffmpegStatic = require("ffmpeg-static") as typeof import("ffmpeg-static");

/* Groq on_demand whisper: 20 RPM. Una richiesta ogni ~3.2s, coda condivisa. */
const GROQ_MIN_GAP_MS = 3_200;
let groqCooldownUntil = 0;
let lastGroqStartAt = 0;
let groqChain = Promise.resolve();
let lastRateLimitLogAt = 0;

function resolveTranscriptionProvider(preferred?) {
  const openaiKey = String(process.env.OPENAI_API_KEY || process.env.VOICE_TRANSCRIBE_API_KEY || "").trim();
  const groqKey = String(process.env.GROQ_API_KEY || "").trim();
  const pref = String(preferred || "auto").toLowerCase();
  if (pref === "openai" && openaiKey) return { kind: "openai", apiKey: openaiKey };
  if (pref === "groq" && groqKey) return { kind: "groq", apiKey: groqKey };
  /* Con solo Groq free, OpenAI prima se c’è: limiti più alti. */
  if (pref === "auto" && openaiKey) return { kind: "openai", apiKey: openaiKey };
  if (groqKey) return { kind: "groq", apiKey: groqKey };
  if (openaiKey) return { kind: "openai", apiKey: openaiKey };
  return null;
}

function sleep(ms?) {
  return new Promise((r) => setTimeout(r, Math.max(0, Number(ms) || 0)));
}

function markGroqCooldown(ms?) {
  const wait = Math.max(1500, Math.min(60_000, Number(ms) || 3500));
  groqCooldownUntil = Math.max(groqCooldownUntil, Date.now() + wait);
}

function parseRetryAfterMs(body?) {
  const m = String(body || "").match(/try again in (\d+(?:\.\d+)?)s/i);
  if (m) return Math.ceil(Number(m[1]) * 1000) + 250;
  return 3500;
}

function isRateLimitError(err?) {
  const msg = String(err?.message || err || "");
  return /rate_limit_exceeded|429|requests per minute|RPM|groq_slot_timeout/i.test(msg);
}

function logRateLimitOnce(detail?) {
  const now = Date.now();
  if (now - lastRateLimitLogAt < 60_000) return;
  lastRateLimitLogAt = now;
  global.logger?.warn?.("[clip] STT rate limit:", String(detail || "").slice(0, 140));
}

/** Serializza Groq: max ~18/min, niente raffiche 429. */
async function acquireGroqSlot(maxWaitMs = 12_000) {
  const run = async () => {
    const start = Date.now();
    while (true) {
      const now = Date.now();
      const wait = Math.max(0, groqCooldownUntil - now, lastGroqStartAt + GROQ_MIN_GAP_MS - now);
      if (wait <= 0) {
        lastGroqStartAt = Date.now();
        return;
      }
      if (now - start + wait > maxWaitMs) {
        throw new Error("groq_slot_timeout");
      }
      await sleep(Math.min(wait, 400));
    }
  };
  const next = groqChain.then(run, run);
  groqChain = next.catch(() => {});
  return next;
}

function runFfmpegToMp3(inputPath?, outputPath?) {
  return new Promise((resolve?, reject?) => {
    const ffmpeg = ffmpegStatic || "ffmpeg";
    const args = ["-y", "-i", inputPath, "-ac", "1", "-ar", "16000", "-b:a", "64k", outputPath];
    const proc = spawn((ffmpeg as any), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    proc.stderr?.on("data", (chunk?) => {
      err += String(chunk || "");
    });
    proc.on("error", reject);
    proc.on("close", (code?) => {
      if (code === 0 && fs.existsSync(outputPath)) resolve(outputPath);
      else reject(new Error(err.trim() || `ffmpeg exit ${code}`));
    });
  });
}

async function prepareAudioForTranscription(sourcePath?) {
  const lower = String(sourcePath || "").toLowerCase();
  if (lower.endsWith(".mp3") || lower.endsWith(".wav") || lower.endsWith(".m4a")) {
    return sourcePath;
  }
  const mp3Path = sourcePath.replace(/\.[^.]+$/, "") + ".transcribe.mp3";
  await runFfmpegToMp3(sourcePath, mp3Path);
  return mp3Path;
}

function italianSttPrompt() {
  /* Default vuoto: le istruzioni venivano echoate. La continuità la passa voiceAutomod come prompt. */
  return "";
}

function audioMimeAndName(filePath?) {
  const lower = String(filePath || "").toLowerCase();
  if (lower.endsWith(".wav")) return { mime: "audio/wav", name: "clip.wav" };
  if (lower.endsWith(".m4a")) return { mime: "audio/mp4", name: "clip.m4a" };
  if (lower.endsWith(".flac")) return { mime: "audio/flac", name: "clip.flac" };
  return { mime: "audio/mpeg", name: "clip.mp3" };
}

async function postTranscriptionRequest({ provider, apiKey, filePath, language, prompt, model }) {
  const form = new FormData();
  const { mime, name } = audioMimeAndName(filePath);
  const blob = new Blob([fs.readFileSync(filePath)], { type: mime });
  form.append("file", blob, name);
  form.append("response_format", "json");
  form.append("temperature", "0");
  if (language) form.append("language", language);
  if (prompt) form.append("prompt", String(prompt).slice(0, 800));

  if (provider === "groq") {
    /* large-v3 > turbo sulla fedeltà IT; stesso tetto RPM free. */
    const groqModel = String(model || "").trim() || "whisper-large-v3";
    form.append("model", groqModel);
    await acquireGroqSlot(12_000);
    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 429 || /rate_limit/i.test(body)) {
        markGroqCooldown(parseRetryAfterMs(body));
      }
      throw new Error(body || `groq transcribe ${res.status}`);
    }
    const data: any = await res.json();
    return String(data?.text || "").trim();
  }

  form.append("model", String(model || "whisper-1").trim() || "whisper-1");
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(body || `openai transcribe ${res.status}`);
  }
  const data: any = await res.json();
  return String(data?.text || "").trim();
}

function pickProviders(preferred?) {
  const primary = resolveTranscriptionProvider(preferred);
  if (!primary) return [];
  const out = [primary];
  if (primary.kind === "groq") {
    const openai = resolveTranscriptionProvider("openai");
    if (openai) out.push(openai);
  } else if (primary.kind === "openai") {
    const groq = resolveTranscriptionProvider("groq");
    if (groq) out.push(groq);
  }
  return out;
}

async function transcribeClipAudioFile(filePath?, opts: Record<string, any> = {}) {
  const providers = pickProviders(opts.provider);
  if (!providers.length) return { ok: false, text: "", reason: "transcription_not_configured" };
  let prepared = "";
  try {
    prepared = await prepareAudioForTranscription(filePath);
    const language = String(opts.language || "it").trim().toLowerCase().split("-")[0] || "it";
    const prompt =
      opts.prompt != null
        ? String(opts.prompt)
        : language === "it"
          ? italianSttPrompt()
          : "";

    let lastErr = null;
    for (const provider of providers) {
      try {
        const text = await postTranscriptionRequest({
          provider: provider.kind,
          apiKey: provider.apiKey,
          filePath: prepared,
          language,
          prompt,
          model: provider.kind === "groq" ? opts.model : undefined,
        });
        return { ok: true, text, provider: provider.kind };
      } catch (err) {
        lastErr = err;
        if (provider.kind === "groq" && isRateLimitError(err)) {
          logRateLimitOnce(err?.message || err);
          continue;
        }
        break;
      }
    }

    if (isRateLimitError(lastErr)) {
      return { ok: false, text: "", reason: "rate_limited" };
    }
    if (lastErr) {
      global.logger?.warn?.("[clip] transcribe:", lastErr?.message || lastErr);
    }
    return { ok: false, text: "", reason: "transcription_failed" };
  } catch (err) {
    if (isRateLimitError(err)) {
      logRateLimitOnce(err?.message || err);
      return { ok: false, text: "", reason: "rate_limited" };
    }
    global.logger?.warn?.("[clip] transcribe:", err?.message || err);
    return { ok: false, text: "", reason: "transcription_failed" };
  } finally {
    if (prepared && prepared !== filePath) {
      try {
        fs.unlinkSync(prepared);
      } catch {
      }
    }
  }
}

function isSttGloballyRateLimited() {
  return Date.now() < groqCooldownUntil && !resolveTranscriptionProvider("openai");
}

export = {
  transcribeClipAudioFile,
  resolveTranscriptionProvider,
  isSttGloballyRateLimited,
};
