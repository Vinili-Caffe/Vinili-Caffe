const { readChannelLines, readGuildCorpus, getMarkovConfig, isMarkovEnabled } = require("./markovMessageCollectorService") as typeof import("./markovMessageCollectorService");
const { isMarkovEligibleChannel } = require("./markovChannelAccess") as typeof import("./markovChannelAccess");
const { filterUnsafeMarkovLines } = require("../../../shared/moderation/markovTextSafety") as typeof import("../../../shared/moderation/markovTextSafety");
const generateCooldowns = new Map();

function parseGeneratorUrl(client?) {
  const raw = String(getMarkovConfig(client).generatorServiceUrl || "").trim();
  if (!raw || raw === "-" || raw.toLowerCase() === "local" || raw.toLowerCase() === "off") return null;
  return raw;
}

function buildMarkovModel(lines?, keySize = 2) {
  const model = new Map();
  const starters = [];
  for (const line of lines) {
    const words = String(line || "").trim().split(/\s+/).filter(Boolean);
    if (words.length <= keySize) continue;
    starters.push(words.slice(0, keySize).join(" "));
    for (let i = 0; i < words.length - keySize; i += 1) {
      const key = words.slice(i, i + keySize).join(" ");
      const next = words[i + keySize];
      if (!model.has(key)) model.set(key, []);
      model.get(key).push(next);
    }
  }
  return { model, starters };
}

function pickRandom(items?) {
  if (!items?.length) return null;
  return items[Math.floor(Math.random() * items.length)];
}

function scoreCandidate(text?, targetLen?) {
  const t = String(text || "").trim();
  if (!t) return -1;
  const words = t.split(/\s+/).filter(Boolean);
  let score = Math.min(t.length, Number(targetLen) || t.length);
  if (/[.!?…]$/.test(t)) score += 24;
  if (words.length >= 8) score += 12;
  if (words.length >= 14) score += 10;
  if (t.length < Math.floor((Number(targetLen) || 120) * 0.45)) score -= 30;
  return score;
}

function walkMarkov(model?, starters?, lines?, keySize?, begin?, targetLen?, hardMax?) {
  let words = begin ? String(begin).split(/\s+/).filter(Boolean) : [];
  if (!words.length) {
    const starterKey = pickRandom(starters);
    if (starterKey) {
      words = String(starterKey).split(/\s+/).filter(Boolean);
    } else {
      const starter = pickRandom(lines);
      if (!starter) return "";
      words = String(starter).split(/\s+/).filter(Boolean).slice(0, keySize);
    }
  }
  while (words.length < keySize) {
    const seed = pickRandom(lines);
    if (!seed) break;
    words = String(seed).split(/\s+/).filter(Boolean).slice(0, keySize);
  }
  if (words.length < keySize) return words.join(" ").trim();

  let text = words.join(" ");
  let guard = 0;
  let activeKeySize = keySize;
  while (text.length < targetLen && guard < hardMax + 40) {
    guard += 1;
    const key = words.slice(-activeKeySize).join(" ");
    let nextWords = model.get(key);
    if (!nextWords?.length && activeKeySize > 1) {
      activeKeySize = 1;
      nextWords = model.get(words[words.length - 1]);
    }
    if (!nextWords?.length) break;
    const next = pickRandom(nextWords);
    const candidate = `${text} ${next}`;
    if (candidate.length > hardMax) break;
    words.push(next);
    text = candidate;
    if (activeKeySize < keySize && text.length < targetLen * 0.7) {
      activeKeySize = keySize;
    }
  }
  return text.trim();
}

function generateLocalMarkov(lines?, options: Record<string, any> = {}) {
  const hardMax = Math.min(Math.max(Number(options.maxSymbols) || 280, 1), 500);
  const minTarget = Math.max(100, Math.floor(hardMax * 0.62));
  const targetLen = Number.isFinite(Number(options.targetSymbols))
    ? Math.min(hardMax, Math.max(minTarget, Number(options.targetSymbols)))
    : minTarget + Math.floor(Math.random() * (hardMax - minTarget + 1));
  const count = Math.min(Math.max(Number(options.count) || 1, 1), 5);
  const keySize = Math.min(Math.max(Number(options.keySize) || 2, 1), 3);
  const begin = String(options.begin || "").trim();
  const usable = (Array.isArray(lines) ? lines : []).map((l?) => String(l || "").trim()).filter((l?) => l.split(/\s+/).length > keySize);
  if (!usable.length) return [];

  const primary = buildMarkovModel(usable, keySize);
  if (!primary.model.size) return [];
  const fallback = keySize > 1 ? buildMarkovModel(usable, 1) : primary;
  // Merge order-1 edges into primary map under single-word keys for backoff walks.
  if (keySize > 1) {
    for (const [k, vals] of fallback.model.entries()) {
      if (!primary.model.has(k)) primary.model.set(k, vals);
    }
  }

  const out = [];
  const attemptsPerLine = 8;
  const minAcceptable = Math.max(70, Math.floor(targetLen * 0.55));
  for (let n = 0; n < count; n += 1) {
    let best = "";
    let bestScore = -1;
    for (let a = 0; a < attemptsPerLine; a += 1) {
      const candidate = walkMarkov(primary.model, primary.starters, usable, keySize, begin, targetLen, hardMax);
      if (!candidate) continue;
      if (candidate.length < minAcceptable && a < attemptsPerLine - 2) continue;
      const score = scoreCandidate(candidate, targetLen);
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (best) out.push(best);
  }
  return out;
}

async function requestRemoteGeneration(client?, channelId?, options: Record<string, any> = {}) {
  const baseUrl = parseGeneratorUrl(client);
  if (!baseUrl) return null;
  const url = new URL(baseUrl);
  url.searchParams.set("channel_id", String(channelId));
  if (options.maxSymbols != null) url.searchParams.set("max_symbols", String(options.maxSymbols));
  if (options.count != null) url.searchParams.set("count", String(options.count));
  if (options.keySize != null) url.searchParams.set("key_size", String(options.keySize));
  if (options.begin) url.searchParams.set("begin", String(options.begin));
  if (options.filterLinks != null) url.searchParams.set("filter_links", options.filterLinks ? "true" : "false");
  const controller = new AbortController();
  const timeoutMs = Number(getMarkovConfig(client).generatorTimeoutMs ?? 2500);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), { method: "GET", signal: controller.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`generator HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ""}`);
    }
    const data: any = await res.json();
    if (!Array.isArray(data)) throw new Error("generator response is not an array");
    return data.map((line?) => String(line || "").trim()).filter(Boolean);
  } finally {
    clearTimeout(timer);
  }
}

async function generateMarkovLines(client?, channel?, options: Record<string, any> = {}) {
  if (!client || !channel) return { ok: false, reason: "missing_channel", lines: [] };
  if (!isMarkovEnabled(client)) return { ok: false, reason: "disabled", lines: [] };
  const guild = channel.guild;
  if (!guild) return { ok: false, reason: "missing_guild", lines: [] };
  const useGuildCorpus = options.corpusScope === "guild";
  if (!useGuildCorpus && !isMarkovEligibleChannel(channel, guild, client.config || {}, client)) {
    return { ok: false, reason: "channel_not_eligible", lines: [] };
  }
  const cfg = getMarkovConfig(client);
  const maxSymbols = options.maxSymbols ?? cfg.defaultMaxSymbols ?? 280;
  const genOptions = {
    maxSymbols,
    targetSymbols: options.targetSymbols ?? Math.min(maxSymbols, Math.max(140, Math.floor(Number(maxSymbols) * 0.9))),
    count: options.count ?? 1,
    keySize: options.keySize ?? cfg.defaultKeySize ?? 2,
    begin: options.begin || "",
    filterLinks: options.filterLinks ?? cfg.filterLinks !== false,
  };
  const channelId = String(channel.id);
  let lines = [];
  let source = "local";
  if (parseGeneratorUrl(client) && !useGuildCorpus) {
    try {
      const remote = await requestRemoteGeneration(client, channelId, genOptions);
      if (remote?.length) {
        lines = remote;
        source = "remote";
      }
    } catch (err) {
      global.logger?.warn?.("[MARKOV] remote generator failed:", err?.message || err);
      if (cfg.fallbackLocalOnRemoteError === false) {
        return { ok: false, reason: "remote_failed", lines: [], error: err?.message || String(err) };
      }
    }
  }
  if (!lines.length) {
    const readOpts = {
      maxLines: Number(cfg.maxLinesPerChannel ?? 10000),
      cleanLinks: genOptions.filterLinks,
    };
    const corpus = Array.isArray(options.corpusLines) && options.corpusLines.length
      ? filterUnsafeMarkovLines(options.corpusLines)
      : filterUnsafeMarkovLines(
          useGuildCorpus
            ? await readGuildCorpus(client, readOpts)
            : await readChannelLines(client, channelId, readOpts),
        );
    if (!corpus.length) return { ok: false, reason: "no_corpus", lines: [] };
    lines = generateLocalMarkov(corpus, genOptions);
    source = useGuildCorpus ? "local-guild" : "local";
  }
  lines = filterUnsafeMarkovLines(lines);
  if (!lines.length) return { ok: false, reason: "generation_failed", lines: [] };
  return { ok: true, reason: null, lines, source };
}

export = { generateMarkovLines, generateLocalMarkov };
