/** Minigiochi: stato condiviso dei giochi in corso (mappe per canale, chiusura dei round, domande recenti). */
const { minigameStateDeleteOne } = require("../../../shared/botState/domainStatesStore") as typeof import("../../../shared/botState/domainStatesStore");
const { warnMinigame } = require("./minigameLog") as typeof import("./minigameLog");
const { getChannelCached, pickRandomItem } = require("./minigameUtils") as typeof import("./minigameUtils");
const { shuffleArray } = require("./minigameText") as typeof import("./minigameText");
const { getRecentQuestionKey } = require("./minigameActivity") as typeof import("./minigameActivity");

const activeGames = new Map();
const channelWinClosing = new Set();
/** Scadenza lock chiusura (ms epoch): evita claim eterni dopo crash, senza sbloccare a ogni messaggio. */
const channelWinClosingUntil = new Map();
const CHANNEL_WIN_CLOSE_TTL_MS = 60_000;
const treasureHuntReactLocks = new Set();
const channelNoRehydrateUntil = new Map();
const MINIGAME_NO_REHYDRATE_MS = 300_000;

function blockMinigameRehydrate(channelId?, ms = MINIGAME_NO_REHYDRATE_MS) {
  const id = String(channelId || "").trim();
  if (!id) return;
  channelNoRehydrateUntil.set(id, Date.now() + Math.max(0, Number(ms) || MINIGAME_NO_REHYDRATE_MS));
}

function isMinigameRehydrateBlocked(channelId?) {
  const id = String(channelId || "").trim();
  const until = channelNoRehydrateUntil.get(id) || 0;
  if (until <= Date.now()) {
    if (channelNoRehydrateUntil.has(id)) channelNoRehydrateUntil.delete(id);
    return false;
  }
  return true;
}
const pendingGames = new Map();
const standbyChannels = new Set();
const lastNoParticipationEndAtByChannel = new Map();
const lastPlayedGameTypesByChannel = new Map();
const lastPlayedAtByChannelAndType = new Map();
const startingChannels = new Set();
const recentQuestionKeysByChannel = new Map();

function recordNoParticipationIfNeeded(channelId?, game?) {
  if (!channelId || !game) return;
  if (game.hadParticipation) return;
  lastNoParticipationEndAtByChannel.set(channelId, Date.now());
}

function clearNoParticipationDelay(channelId?) {
  if (channelId) lastNoParticipationEndAtByChannel.delete(channelId);
}

async function clearActiveGame(client?, cfg?, gameHint = null) {
  const channelId = cfg?.channelId;
  if (!channelId) return;
  /* partita davvero aperta (contata una sola volta anche se si chiude da più punti) */
  const closingGame: any = activeGames.get(channelId) || gameHint;
  const countClose = Boolean(closingGame && typeof closingGame === "object" && !closingGame._closeCounted);
  if (countClose) closingGame._closeCounted = true;
  activeGames.delete(channelId);
  blockMinigameRehydrate(channelId);
  /* partita finita: se c'era la modalità lenta del minigioco, si rimette com'era */
  try {
    const { releaseMinigameSlowmode } = require("./minigameCooldowns") as typeof import("./minigameCooldowns");
    void releaseMinigameSlowmode(client, channelId);
  } catch (_) {}
  let guildId = cfg?.guildId || null;
  if (!guildId) {
    const channel = await getChannelCached(client, channelId);
    guildId = channel?.guild?.id || null;
  }
  if (!guildId) return;
  await minigameStateDeleteOne({ guildId, channelId }).catch(() => { });
  /* una partita in meno da saltare per chi è in pausa */
  if (countClose) {
    try {
      const { noteMinigameRoundClosed } = require("./minigameWinLimits") as typeof import("./minigameWinLimits");
      void noteMinigameRoundClosed(guildId);
    } catch (_) {}
  }
  if (!activeGames.has(channelId) && !pendingGames.has(channelId)) {
    try {
      const { scheduleRepostRouletteAfterMinigame } = require("../../Community/services/repostRouletteService") as typeof import("../../Community/services/repostRouletteService");
      scheduleRepostRouletteAfterMinigame(client, guildId, channelId);
    } catch (err) {
      warnMinigame(err);
    }
  }
}

function clearMinigameRoundTimers(game?) {
  if (!game || typeof game !== "object") return;
  if (game.timeout) {
    clearTimeout(game.timeout);
    game.timeout = null;
  }
  if (game.hintTimeout) {
    clearTimeout(game.hintTimeout);
    game.hintTimeout = null;
  }
  if (game.revealTimeout) {
    clearTimeout(game.revealTimeout);
    game.revealTimeout = null;
  }
  if (Array.isArray(game.censorRevealTimeouts)) {
    game.censorRevealTimeouts.forEach((t?) => clearTimeout(t));
    game.censorRevealTimeouts = [];
  }
  if (game.flashTimeout) {
    clearTimeout(game.flashTimeout);
    game.flashTimeout = null;
  }
}

function markMinigameRoundClosed(game?) {
  if (!game || typeof game !== "object") return;
  game._roundClosed = true;
}

async function beginMinigameWinClose(client?, cfg?, game = null) {
  const channelId = String(cfg?.channelId || "").trim();
  if (!channelId) return false;
  if (!tryClaimMinigameChannelClose(channelId)) return false;
  try {
    const live = activeGames.get(channelId) || game;
    markMinigameRoundClosed(live);
    clearMinigameRoundTimers(live);
    /* winRace1: NON cancellare lo state in DB qui. Prima si cancellava prima di react+premio:
       un SIGINT a metà lasciava la react e zero ricompensa, e al riavvio non c’era più nulla da recuperare.
       Il DB si pulisce dopo il premio (finally dei handler). Qui solo claim in memoria. */
    activeGames.delete(channelId);
    void client;
    void cfg;
    return true;
  } catch (err) {
    warnMinigame(err);
    endMinigameWinClose(channelId);
    return false;
  }
}

function endMinigameWinClose(channelId?) {
  const id = String(channelId || "").trim();
  if (!id) return;
  channelWinClosing.delete(id);
  channelWinClosingUntil.delete(id);
}

/** True se il canale è in chiusura vittoria/timeout (TTL: lock stantio si autopulisce). */
function isMinigameChannelClosing(channelId?) {
  const id = String(channelId || "").trim();
  if (!id || !channelWinClosing.has(id)) return false;
  const until = Number(channelWinClosingUntil.get(id) || 0);
  if (until > 0 && until <= Date.now()) {
    endMinigameWinClose(id);
    return false;
  }
  return true;
}

function recentLimitForBank(list = [], fallback = 40) {
  const n = Array.isArray(list) ? list.length : 0;
  if (n <= 0) return Math.max(10, Number(fallback) || 40);
  return Math.max(Number(fallback) || 40, Math.min(140, Math.floor(n * 0.78)));
}

function hydrateRecentQuestionKeys(channelId?, recentByType?) {
  const ch = String(channelId || "").trim();
  if (!ch || !recentByType || typeof recentByType !== "object") return;
  for (const [type, keys] of Object.entries(recentByType)) {
    if (!type || !Array.isArray(keys) || !keys.length) continue;
    const cleaned = keys.map((k?) => getRecentQuestionKey(k)).filter(Boolean).slice(-140);
    if (cleaned.length) recentQuestionKeysByChannel.set(`${ch}:${type}`, cleaned);
  }
}

function snapshotRecentQuestionKeys(channelId?) {
  const ch = String(channelId || "").trim();
  if (!ch) return {};
  const out: Record<string, string[]> = {};
  const prefix = `${ch}:`;
  for (const [mapKey, keys] of recentQuestionKeysByChannel.entries()) {
    if (!String(mapKey).startsWith(prefix)) continue;
    const type = String(mapKey).slice(prefix.length);
    if (!type || !Array.isArray(keys) || !keys.length) continue;
    out[type] = keys.slice(-140);
  }
  return out;
}

function isQuestionKeyRecent(channelId?, type?, questionKey?, recentLimit = 40) {
  if (!channelId || !type) return false;
  const key = `${channelId}:${type}`;
  const recent = recentQuestionKeysByChannel.get(key) || [];
  const k = getRecentQuestionKey(questionKey);
  return k && recent.includes(k);
}

function pushQuestionKeyToRecent(channelId?, type?, questionKey?, recentLimit = 40) {
  if (!channelId || !type) return;
  const k = getRecentQuestionKey(questionKey);
  if (!k) return;
  const key = `${channelId}:${type}`;
  const recent = recentQuestionKeysByChannel.get(key) || [];
  const next = recent.filter((x?) => x !== k);
  next.push(k);
  while (next.length > Math.max(8, Number(recentLimit || 40))) next.shift();
  recentQuestionKeysByChannel.set(key, next);
}

function pickQuestionAvoidRecent(channelId?, type?, list = [], keySelector?, recentLimit = 40) {
  if (!channelId || !type || !Array.isArray(list) || !list.length) {
    return pickRandomItem(shuffleArray(list));
  }
  const effectiveLimit = recentLimitForBank(list, recentLimit);
  const key = `${channelId}:${type}`;
  const recent = recentQuestionKeysByChannel.get(key) || [];
  const seen = new Set(recent);
  const shuffled = shuffleArray(list);
  const pool = shuffled.filter((item?) => { const k = getRecentQuestionKey(keySelector?.(item)); if (!k) return true; return !seen.has(k); });
  const picked = pickRandomItem(pool.length ? pool : shuffled);
  if (!picked) return null;
  const pickedKey = getRecentQuestionKey(keySelector?.(picked));
  if (pickedKey) pushQuestionKeyToRecent(channelId, type, pickedKey, effectiveLimit);
  return picked;
}

function tryClaimMinigameChannelClose(channelId?) {
  const chId = String(channelId || "").trim();
  if (!chId) return false;
  if (isMinigameChannelClosing(chId)) return false;
  channelWinClosing.add(chId);
  channelWinClosingUntil.set(chId, Date.now() + CHANNEL_WIN_CLOSE_TTL_MS);
  return true;
}

/** Avvio del gioco successivo: lo registra minigameService (così i moduli dei giochi non lo richiamano direttamente). */
const nextGameHook: { start: null | ((client: any) => Promise<unknown>) } = { start: null };

export = { nextGameHook, activeGames, channelWinClosing, treasureHuntReactLocks, blockMinigameRehydrate, isMinigameRehydrateBlocked, pendingGames, standbyChannels, lastNoParticipationEndAtByChannel, lastPlayedGameTypesByChannel, lastPlayedAtByChannelAndType, startingChannels, recordNoParticipationIfNeeded, clearNoParticipationDelay, clearActiveGame, clearMinigameRoundTimers, beginMinigameWinClose, endMinigameWinClose, isMinigameChannelClosing, isQuestionKeyRecent, pushQuestionKeyToRecent, pickQuestionAvoidRecent, recentLimitForBank, hydrateRecentQuestionKeys, snapshotRecentQuestionKeys, tryClaimMinigameChannelClose };
