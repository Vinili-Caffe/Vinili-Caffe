/** Minigiochi: configurazione letta dal bot, giochi disponibili e rotazione giornaliera dei tipi. */
const { minigameRotationFindOneLean, minigameRotationFindOneAndUpdate } = require("../../../shared/botState/domainStatesStore") as typeof import("../../../shared/botState/domainStatesStore");
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getMemoryEmojiBank } = require("../../Minigames/data/minigameBanks") as typeof import("../../Minigames/data/minigameBanks");
const { isHalloweenEventLiveForMinigames, isHalloweenExclusiveMinigamesEnabled, shouldUseHalloweenTheme, getHalloweenExclusiveAvailableTypes } = require("../../Minigames/utils/halloweenMinigameHooks") as typeof import("../../Minigames/utils/halloweenMinigameHooks");
const {
  isStarWarsEventLiveForMinigames,
  shouldUseStarWarsTheme,
  getStarWarsExtraAvailableTypes,
  getStarWarsExclusiveAvailableTypes,
  SW_MINIGAME_WINDOW,
  SW_MINIGAME_INTERVAL_MS,
  SW_MINIGAME_DURATION_MS,
} = require("../../Minigames/utils/starWarsMinigameHooks") as typeof import("../../Minigames/utils/starWarsMinigameHooks");
const { mergeFindBotVoiceExcludedChannelIds } = require("../../Minigames/utils/findBotVoiceChannelEligibility") as typeof import("../../Minigames/utils/findBotVoiceChannelEligibility");
const { randomBetween } = require("./minigameSources") as typeof import("./minigameSources");
const { getChannelCached, getRomeDateKey } = require("./minigameUtils") as typeof import("./minigameUtils");
const { shuffleArray } = require("./minigameText") as typeof import("./minigameText");
const { lastSentAtByChannel } = require("./minigameActivity") as typeof import("./minigameActivity");
const { lastPlayedGameTypesByChannel, lastPlayedAtByChannelAndType, hydrateRecentQuestionKeys, snapshotRecentQuestionKeys } = require("./minigameState") as typeof import("./minigameState");

/** Coda/giorno per canale: globale = al restart/multi-canale si mischiano e si perdono. */
const rotationDateByChannel = new Map();
const rotationQueueByChannel = new Map();
/** Quanti tipi recenti escludere sul pool classico. */
const LAST_PLAYED_ROTATION_SIZE = 8;
/** Cooldown per tipo (classico): 2h ≈ 8 spawn a 15m. */
const GAME_TYPE_COOLDOWN_MS = 2 * 60 * 60 * 1000;
/** Durante SW il pool è piccolo (~9): cooldown più corto ma > 0, altrimenti riparte sempre uguale. */
const SW_GAME_TYPE_COOLDOWN_MS = 45 * 60 * 1000;

function lastPlayedLimitForPool(poolSize?) {
  const n = Math.max(0, Math.floor(Number(poolSize) || 0));
  if (n <= 2) return 1;
  if (n <= 6) return Math.max(2, Math.floor(n / 2));
  if (n <= 12) return Math.min(LAST_PLAYED_ROTATION_SIZE, Math.max(3, Math.floor(n / 2)));
  return LAST_PLAYED_ROTATION_SIZE;
}

function getChannelRotationQueue(channelId?) {
  const id = String(channelId || "");
  if (!id) return [];
  if (!rotationQueueByChannel.has(id)) rotationQueueByChannel.set(id, []);
  return rotationQueueByChannel.get(id);
}

function setChannelRotationQueue(channelId?, queue?) {
  const id = String(channelId || "");
  if (!id) return;
  rotationQueueByChannel.set(id, Array.isArray(queue) ? queue : []);
}

function applyDashboardMinigameScoring(base?) {
  if (!base || typeof base !== "object") return base;
  try {
    const LVL = require("../../../MultiGuild/services/levelsRuntime") as typeof import("../../../MultiGuild/services/levelsRuntime");
    const mainId = String(IDs.guilds?.main || "");
    const scoring = LVL.getMinigameScoringSync(mainId);
    const spawn = typeof LVL.getMinigameSpawnSync === "function" ? LVL.getMinigameSpawnSync(mainId) : null;
    const gameOpts = typeof LVL.getMinigameGameOptionsSync === "function" ? LVL.getMinigameGameOptionsSync(mainId) : null;
    let out: any = { ...base };
    if (spawn && typeof spawn === "object") {
      out = {
        ...out,
        enabled: spawn.enabled !== false,
        intervalMs: spawn.intervalMs,
        noParticipationIntervalMs: spawn.noParticipationIntervalMs,
        activityWindowMs: spawn.activityWindowMs,
        minMessages: spawn.minMessages,
        failsafeMs: spawn.failsafeMs,
        timeWindow: {
          start: { ...(spawn.timeWindow?.start || {}) },
          end: { ...(spawn.timeWindow?.end || {}) },
        },
        spawnFreshActivity: {
          ...(out.spawnFreshActivity || {}),
          ...(spawn.spawnFreshActivity || {}),
        },
        activityThreshold: {
          ...(out.activityThreshold || {}),
          ...(spawn.activityThreshold || {}),
        },
      };
      if (spawn.channelId) out.channelId = String(spawn.channelId);
      if (spawn.roleId) out.roleId = String(spawn.roleId);
    }
    if (gameOpts && typeof gameOpts === "object") {
      const mergeType = (type: string, patch: Record<string, any>) => {
        const prev = out[type] && typeof out[type] === "object" ? out[type] : {};
        out[type] = { ...prev, ...patch };
      };
      if (gameOpts.guessNumber) mergeType("guessNumber", { min: gameOpts.guessNumber.min, max: gameOpts.guessNumber.max });
      if (gameOpts.hangman) {
        /* Vecchio default dashboard = 10 (errori globali); ora vite personali a 5. */
        let mm = Math.max(3, Number(gameOpts.hangman.maxMisses || 5));
        if (mm === 10) mm = 5;
        mergeType("hangman", { maxMisses: mm });
      }
      if (gameOpts.memoryEmoji) mergeType("memoryEmoji", { displayMs: gameOpts.memoryEmoji.displayMs });
      if (gameOpts.drivingQuiz) mergeType("drivingQuiz", { userAnswerCooldownMs: gameOpts.drivingQuiz.userAnswerCooldownMs });
      if (gameOpts.guessPlayer) mergeType("guessPlayer", { onlyFamous: gameOpts.guessPlayer.onlyFamous !== false });
      if (gameOpts.guessSong) mergeType("guessSong", { onlyFamous: gameOpts.guessSong.onlyFamous !== false });
      if (gameOpts.guessAlbum) mergeType("guessAlbum", { onlyFamousArtists: gameOpts.guessAlbum.onlyFamousArtists !== false });
      if (gameOpts.findBotVoice?.excludedChannelIds) {
        const prev = out.findBotVoice && typeof out.findBotVoice === "object" ? out.findBotVoice : {};
        out.findBotVoice = { ...prev, excludedChannelIds: [...gameOpts.findBotVoice.excludedChannelIds] };
      }
      if (gameOpts.treasureHunt) {
        const prev = out.treasureHunt && typeof out.treasureHunt === "object" ? out.treasureHunt : {};
        out.treasureHunt = {
          ...prev,
          ...(Array.isArray(gameOpts.treasureHunt.emojiPairs) ? { emojiPairs: gameOpts.treasureHunt.emojiPairs } : {}),
          ...(Array.isArray(gameOpts.treasureHunt.buckets) ? { buckets: gameOpts.treasureHunt.buckets } : {}),
        };
      }
    }
    if (!scoring) return out;
    out = {
      ...out,
      fastGuess: { ...(out.fastGuess || {}), ...(scoring.fastGuess || {}) },
      streak: { ...(out.streak || {}), ...(scoring.streak || {}) },
    };
    for (const row of Array.isArray(scoring.rewardExpByType) ? scoring.rewardExpByType : []) {
      const type = String(row?.type || "").trim();
      if (!type) continue;
      /* spegne il tipo nella rotazione (getAvailableGameTypes usa !== false) */
      if (row?.enabled === false) {
        out[type] = false;
        continue;
      }
      let rewardExp = Math.max(1, Math.floor(Number(row.rewardExp) || 0));
      const durationMs = Math.max(15_000, Math.min(1_800_000, Math.floor(Number(row.durationMs) || 0) || 180_000));
      /* dashboard: a volte rewardExp e durationMs venivano scambiati (180000 "exp") */
      if (rewardExp >= 15_000) {
        const prevObj = out[type] && typeof out[type] === "object" ? out[type] : {};
        const fallback = Math.max(1, Math.floor(Number(prevObj.rewardExp) || 0));
        rewardExp = fallback > 0 && fallback < 15_000 ? fallback : 150;
      }
      const prev = out[type] && typeof out[type] === "object" ? out[type] : {};
      out[type] = { ...prev, rewardExp, durationMs };
      /* Caccia: se i bucket non arrivano dalla dashboard, scala rispetto al default medio (150). */
      const dashBuckets = Array.isArray(gameOpts?.treasureHunt?.buckets) && gameOpts.treasureHunt.buckets.length;
      if (type === "treasureHunt" && !dashBuckets && Array.isArray(prev.buckets) && prev.buckets.length) {
        const mid = 150;
        const factor = rewardExp / mid;
        out[type] = {
          ...out[type],
          buckets: prev.buckets.map((b: any) => {
            if (!b || typeof b !== "object") return b;
            const baseExp = Math.max(1, Math.floor(Number(b.rewardExp) || mid));
            return { ...b, rewardExp: Math.max(1, Math.round(baseExp * factor)) };
          }),
        };
      }
    }
    return out;
  } catch {
    return base;
  }
}

function getConfig(client?) {
  const cfg = client?.config?.minigames || null;
  if (!cfg) return null;
  /*
   * Chat minigame = sempre canale main.
   * Tema/pool SW sul main SOLO con finestra pubblica (1 dic 12:00+, publicEnabled).
   * testGuildForceLive NON attiva mai SW sulla chat main: lo staging resta sul server test
   * (spawn staff / mainGuildId remappato nei minigame Discord speciali).
   */
  const { isStarWarsPublicWindowOpen } = require("../../../../archivio/starwars/src/Vinili/Utils/Eventi/starWarsEventConfig") as typeof import("../../../../archivio/starwars/src/Vinili/Utils/Eventi/starWarsEventConfig");
  const starWarsEventLive =
    Boolean(isStarWarsPublicWindowOpen(client)) &&
    isStarWarsEventLiveForMinigames(client, Date.now(), IDs.guilds?.main || null);
  const base = applyDashboardMinigameScoring({
    ...cfg,
    halloweenEventLive: isHalloweenEventLiveForMinigames(client),
    halloweenExclusiveDuringEvent: isHalloweenExclusiveMinigamesEnabled(client, cfg),
    starWarsEventLive,
    /* default ID; la dashboard può sovrascrivere con minigameSpawn.channelId/roleId */
    channelId: IDs.channels.chat,
    roleId: IDs.roles.Minigames,
    findBot: {
      ...(cfg.findBot || {}),
      requiredRoleId: IDs.roles.Member,
    },
    findBotVoice: {
      ...(cfg.findBotVoice || {}),
      requiredRoleId: IDs.roles.Member,
      excludedChannelIds: cfg.findBotVoice?.excludedChannelIds || cfg.findBot?.excludedChannelIds || [],
    },
  });
  if (base?.findBotVoice && typeof base.findBotVoice === "object") {
    base.findBotVoice = {
      ...base.findBotVoice,
      excludedChannelIds: mergeFindBotVoiceExcludedChannelIds(client, base.findBotVoice.excludedChannelIds || []),
    };
  }
  if (!starWarsEventLive) return base;
  // Durante SW: 15 min, 3 min durata, finestra 06→02; EXP da dashboard (overlay) se presente
  const swRewardExp = base?.starWarsQuiz?.rewardExp ?? cfg?.starWarsQuiz?.rewardExp ?? 50;
  const swPlanetExp = base?.starWarsGuessPlanet?.rewardExp ?? cfg?.starWarsGuessPlanet?.rewardExp ?? swRewardExp;
  const swQuizDuration = { durationMs: SW_MINIGAME_DURATION_MS, rewardExp: swRewardExp };
  const swPlanetDuration = { durationMs: SW_MINIGAME_DURATION_MS, rewardExp: swPlanetExp };
  const swClassicDuration = { durationMs: SW_MINIGAME_DURATION_MS };
  const out: any = {
    ...base,
    intervalMs: SW_MINIGAME_INTERVAL_MS,
    noParticipationIntervalMs: SW_MINIGAME_INTERVAL_MS,
    timeWindow: {
      start: { ...SW_MINIGAME_WINDOW.start },
      end: { ...SW_MINIGAME_WINDOW.end },
    },
    starWarsQuiz: { ...(cfg.starWarsQuiz || {}), ...swQuizDuration, rewardCredits: cfg?.starWarsQuiz?.rewardCredits ?? 5000, rewardExp: swRewardExp },
    starWarsGuessPlanet: { ...(cfg.starWarsGuessPlanet || {}), ...swPlanetDuration },
    guessNumber: { ...(base.guessNumber || cfg.guessNumber || {}), ...swClassicDuration },
    hangman: { ...(base.hangman || cfg.hangman || {}), ...swClassicDuration },
    fastType: { ...(base.fastType || cfg.fastType || {}), ...swClassicDuration, useDefaultApi: false },
    memoryEmoji: { ...(base.memoryEmoji || cfg.memoryEmoji || {}), ...swClassicDuration },
    completeVerse: { ...(base.completeVerse || cfg.completeVerse || {}), ...swClassicDuration },
    findBot: { ...base.findBot, ...(cfg.findBot || {}), ...swClassicDuration },
    findBotVoice: { ...base.findBotVoice, ...(cfg.findBotVoice || {}), ...swClassicDuration },
  };
  /*
   * Dashboard scoring spesso lascia gli speciali SW su enabled:false (seed).
   * Il calendario evento è la source of truth: se la feature è on, non restano muti.
   */
  try {
    const { getStarWarsSpecialAvailableTypes } = require("../../Minigames/utils/starWarsMinigameHooks") as typeof import("../../Minigames/utils/starWarsMinigameHooks");
    for (const type of getStarWarsSpecialAvailableTypes()) {
      if (out[type] === false) delete out[type];
    }
    if (out.starWarsQuiz === false) delete out.starWarsQuiz;
    if (out.starWarsGuessPlanet === false) delete out.starWarsGuessPlanet;
  } catch (_) {}
  return out;
}

function getGameTypeRotationWeight(cfg?, type?) {
  return 1;
}

function expandGameTypesByRotationWeight(cfg?, types?) {
  const list = Array.isArray(types) ? types : [];
  if (!list.length) return [];
  const out = [];
  for (const type of list) {
    const weight = getGameTypeRotationWeight(cfg, type);
    for (let i = 0; i < weight; i += 1) out.push(type);
  }
  return out;
}

function getGameTypeCooldownMs(type?, cfg?) {
  void type;
  if (cfg?.starWarsEventLive || shouldUseStarWarsTheme(cfg)) return SW_GAME_TYPE_COOLDOWN_MS;
  return GAME_TYPE_COOLDOWN_MS;
}

function getAvailableGameTypes(cfg?) {
  if (shouldUseHalloweenTheme(cfg)) {
    return getHalloweenExclusiveAvailableTypes(cfg);
  }
  if (shouldUseStarWarsTheme(cfg)) {
    return getStarWarsExclusiveAvailableTypes(cfg);
  }
  const types = [];
  if (cfg?.guessNumber !== false) types.push("guessNumber");
  if (cfg?.guessWord?.apiUrl) types.push("guessWord");
  if (cfg?.guessFlag?.apiUrl) types.push("guessFlag");
  if (cfg?.guessPlayer?.apiUrl) types.push("guessPlayer");
  if (cfg?.guessSong) types.push("guessSong");
  if (cfg?.guessCapital !== false) types.push("guessCapital");
  if (cfg?.guessReverseCapital !== false && (cfg?.guessReverseCapital?.apiUrl || cfg?.guessCapital?.apiUrl)) types.push("guessReverseCapital");
  if (cfg?.guessRegionCapital !== false) types.push("guessRegionCapital");
  if (cfg?.fastType !== false) types.push("fastType");
  if (cfg?.guessTeam) types.push("guessTeam");
  if (cfg?.guessSinger) types.push("guessSinger");
  if (cfg?.guessAlbum) types.push("guessAlbum");
  if (cfg?.hangman !== false) types.push("hangman");
  if (cfg?.italianGK !== false) types.push("italianGK");
  if (cfg?.drivingQuiz !== false) types.push("drivingQuiz");
  if (cfg?.mathExpression !== false) types.push("mathExpression");
  if (cfg?.findBot !== false) types.push("findBot");
  if (cfg?.findBotVoice !== false) types.push("findBotVoice");
  if (cfg?.memoryEmoji !== false && getMemoryEmojiBank().length) types.push("memoryEmoji");
  if (cfg?.guessYear !== false) types.push("guessYear");
  if (cfg?.completeVerse !== false) types.push("completeVerse");
  if (cfg?.guessEmoji !== false) types.push("guessEmoji");
  if (cfg?.quoteFilm !== false) types.push("quoteFilm");
  if (cfg?.completeProverb !== false) types.push("completeProverb");
  if (cfg?.synonymAntonym !== false) types.push("synonymAntonym");
  if (cfg?.guessCity !== false) types.push("guessCity");
  if (cfg?.treasureHunt !== false) types.push("treasureHunt");
  for (const t of getStarWarsExtraAvailableTypes(cfg)) {
    if (!types.includes(t)) types.push(t);
  }
  return types;
}

function maxPlayedAtMs(map?) {
  if (!map || typeof map.get !== "function") return 0;
  let max = 0;
  for (const v of map.values()) {
    const t = Number(v);
    if (Number.isFinite(t) && t > max) max = t;
  }
  return max;
}

function hydrateLastPlayedFromDoc(channelId?, doc?) {
  if (!channelId || !doc) return;
  /* Non sovrascrivere memoria più fresca del DB (save in volo → altrimenti riparte lo stesso tipo). */
  const memAt = lastPlayedAtByChannelAndType.get(channelId);
  const memMax = maxPlayedAtMs(memAt);
  let docMax = 0;
  if (doc.lastPlayedAt && typeof doc.lastPlayedAt === "object") {
    for (const v of Object.values(doc.lastPlayedAt)) {
      const t = Number(v);
      if (Number.isFinite(t) && t > docMax) docMax = t;
    }
  }
  if (memMax > docMax + 250) return;

  if (Array.isArray(doc.lastPlayedTypes) && doc.lastPlayedTypes.length) {
    lastPlayedGameTypesByChannel.set(
      channelId,
      doc.lastPlayedTypes.map((t?) => String(t || "")).filter(Boolean).slice(-LAST_PLAYED_ROTATION_SIZE),
    );
  }
  if (doc.lastPlayedAt && typeof doc.lastPlayedAt === "object") {
    const map = new Map();
    for (const [k, v] of Object.entries(doc.lastPlayedAt)) {
      const t = Number(v);
      if (k && Number.isFinite(t) && t > 0) map.set(String(k), t);
    }
    if (map.size) lastPlayedAtByChannelAndType.set(channelId, map);
  }
  if (doc.recentQuestionKeys && typeof doc.recentQuestionKeys === "object") {
    hydrateRecentQuestionKeys(channelId, doc.recentQuestionKeys);
  }
}

/** Già uscito oggi (timestamp): non reiniettare in coda finché non si ricostruisce il ciclo. */
function wasPlayedToday(channelId?, type?, todayKey?) {
  if (!channelId || !type || !todayKey) return false;
  const at = lastPlayedAtByChannelAndType.get(channelId)?.get(type);
  if (typeof at !== "number" || !(at > 0)) return false;
  return getRomeDateKey(new Date(at)) === todayKey;
}

/**
 * Solo tipi davvero nuovi (sblocco a metà giornata), non quelli già pescati/giocati oggi.
 * Reinserire i consumati spezzava la rotazione e ripeteva lo stesso minigioco.
 */
function filterNewUnlockTypes(channelId?, missing?, todayKey?) {
  const list = Array.isArray(missing) ? missing : [];
  if (!list.length) return [];
  const recent = new Set(lastPlayedGameTypesByChannel.get(channelId) || []);
  return list.filter((t?) => {
    if (!t) return false;
    if (recent.has(t)) return false;
    if (wasPlayedToday(channelId, t, todayKey)) return false;
    return true;
  });
}

async function loadRotationState(client?, cfg?, guildIdOverride = null) {
  const channelId = cfg?.channelId;
  if (!channelId) return;
  const guildId = guildIdOverride ?? cfg?.guildId ?? (await getChannelCached(client, channelId))?.guild?.id ?? null;
  if (!guildId) return;
  /* Mongo non pronto: non azzerare la coda in DB (prima catch→null sembrava “nessuna rotazione”). */
  try {
    const { isMongoReady } = require("../../../shared/db/mongoConnect") as typeof import("../../../shared/db/mongoConnect");
    if (!isMongoReady()) return;
  } catch (_) {
    return;
  }
  const dateKey = getRomeDateKey(new Date());
  let doc = null;
  try {
    doc = await minigameRotationFindOneLean({ guildId, channelId });
  } catch (_) {
    return;
  }
  if (doc?.lastSentAt) {
    const t = Number(doc.lastSentAt) || Number(new Date(doc.lastSentAt).getTime());
    if (Number.isFinite(t) && t > 0) lastSentAtByChannel.set(channelId, t);
  }
  hydrateLastPlayedFromDoc(channelId, doc);
  if (doc && Array.isArray(doc.queue) && doc.dateKey === dateKey) {
    rotationDateByChannel.set(channelId, doc.dateKey);
    /* NON reshuffle: altrimenti lo stesso tipo torna in testa dopo pochi pick */
    setChannelRotationQueue(
      channelId,
      doc.queue.map((t?) => String(t || "")).filter(Boolean),
    );
    return;
  }
  rotationDateByChannel.set(channelId, dateKey);
  setChannelRotationQueue(channelId, []);
  /* Solo coda/giorno: non toccare lastPlayed/lastSent (altrimenti al cambio giorno/restart si azzera la rotazione). */
  await (minigameRotationFindOneAndUpdate as any)(
    { guildId, channelId },
    { $set: { dateKey, queue: [] } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).catch(() => { });
}

async function saveRotationState(client?, cfg?, guildIdOverride = null) {
  const channelId = cfg?.channelId;
  if (!channelId) return;
  const guildId = guildIdOverride ?? cfg?.guildId ?? (await getChannelCached(client, channelId))?.guild?.id ?? null;
  if (!guildId) return;
  const existing = await minigameRotationFindOneLean({ guildId, channelId }).catch(() => null);
  const dateKey = rotationDateByChannel.get(channelId) || existing?.dateKey || getRomeDateKey(new Date());
  const memLastPlayed = lastPlayedGameTypesByChannel.get(channelId) || [];
  const existingLastPlayed = Array.isArray(existing?.lastPlayedTypes)
    ? existing.lastPlayedTypes.map((t?) => String(t || "")).filter(Boolean)
    : [];
  /* Mai sovrascrivere con [] se in DB c’è già storia (race getNext/save vs start/save). */
  const lastPlayedTypes = memLastPlayed.length ? memLastPlayed : existingLastPlayed;
  if (lastPlayedTypes.length && !memLastPlayed.length) {
    lastPlayedGameTypesByChannel.set(channelId, lastPlayedTypes.slice(-LAST_PLAYED_ROTATION_SIZE));
  }
  const atMap = lastPlayedAtByChannelAndType.get(channelId) || new Map();
  const mergedAt = { ...(existing?.lastPlayedAt && typeof existing.lastPlayedAt === "object" ? existing.lastPlayedAt : {}) };
  for (const [k, v] of atMap.entries()) {
    const t = Number(v) || 0;
    if (k && t > 0) mergedAt[String(k)] = t;
  }
  if (Object.keys(mergedAt).length && !atMap.size) {
    const map = new Map();
    for (const [k, v] of Object.entries(mergedAt)) {
      const t = Number(v);
      if (k && Number.isFinite(t) && t > 0) map.set(String(k), t);
    }
    if (map.size) lastPlayedAtByChannelAndType.set(channelId, map);
  }
  const memSent = Number(lastSentAtByChannel.get(channelId) || 0);
  const existingSent = Number(existing?.lastSentAt || 0) || 0;
  const lastSentAt = Math.max(memSent, existingSent);
  if (lastSentAt > 0) lastSentAtByChannel.set(channelId, lastSentAt);
  const recentQuestionKeys = snapshotRecentQuestionKeys(channelId);
  const queue = getChannelRotationQueue(channelId);
  await (minigameRotationFindOneAndUpdate as any)(
    { guildId, channelId },
    {
      $set: {
        dateKey,
        queue,
        lastSentAt,
        lastPlayedTypes,
        lastPlayedAt: mergedAt,
        recentQuestionKeys,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).catch(() => { });
}

async function resolveRotationGuildIdAsync(client?, cfg?, channelId?) {
  const fromCfg = String(cfg?.guildId || "").trim();
  if (fromCfg) return fromCfg;
  if (channelId) {
    const ch = await getChannelCached(client, channelId).catch(() => null);
    const gid = String(ch?.guild?.id || "").trim();
    if (gid) return gid;
  }
  return String(IDs.guilds?.main || "").trim() || null;
}

function partitionMissingForInject(missing?) {
  const list = Array.isArray(missing) ? missing : [];
  let isSpecial = (t?) => false;
  try {
    const hooks = require("../../Minigames/utils/starWarsMinigameHooks") as typeof import("../../Minigames/utils/starWarsMinigameHooks");
    isSpecial = (t?) => Boolean(hooks.isStarWarsSpecialDiscordType?.(t));
    const order = Array.isArray(hooks.STAR_WARS_SPECIAL_DISCORD_TYPES)
      ? hooks.STAR_WARS_SPECIAL_DISCORD_TYPES
      : [];
    const specials = order.filter((t?) => list.includes(t));
    const others = list.filter((t?) => !isSpecial(t));
    return { specials, others };
  } catch (_) {
    return { specials: [], others: list };
  }
}

/**
 * Missing in coda: speciali freschi in testa (sblocco 12:00), tipici freschi shuffle,
 * tipi appena giocati / in cooldown in coda — mai in testa (altrimenti riparte lo stesso).
 */
function buildMissingInject(cfg?, channelId?, missing?, now = Date.now()) {
  const list = Array.isArray(missing) ? missing : [];
  if (!list.length) return { head: [] as string[], tail: [] as string[] };
  const excludeLimit = lastPlayedLimitForPool(Math.max(list.length, 1));
  const lastPlayedArr = channelId
    ? (lastPlayedGameTypesByChannel.get(channelId) || []).slice(-excludeLimit)
    : [];
  const excludeSet = new Set(lastPlayedArr);
  const atMap = channelId ? lastPlayedAtByChannelAndType.get(channelId) || new Map() : new Map();
  const isHot = (type?) => {
    if (!type) return false;
    if (excludeSet.has(type)) return true;
    const at = atMap.get(type);
    return typeof at === "number" && now - at < getGameTypeCooldownMs(type, cfg);
  };
  const { specials, others } = partitionMissingForInject(list);
  const specialFresh = specials.filter((t?) => !isHot(t));
  const specialHot = specials.filter((t?) => isHot(t));
  const othersFresh = others.filter((t?) => !isHot(t));
  const othersHot = others.filter((t?) => isHot(t));
  return {
    head: [
      ...expandGameTypesByRotationWeight(cfg, specialFresh),
      ...shuffleArray(expandGameTypesByRotationWeight(cfg, othersFresh)),
    ],
    tail: [
      ...expandGameTypesByRotationWeight(cfg, specialHot),
      ...shuffleArray(expandGameTypesByRotationWeight(cfg, othersHot)),
    ],
  };
}

/** Preferisci il meno recente; con pool > 1 non riprendere l’ultimo tipo giocato. */
function pickLeastRecentGameType(available?, cooldownUntilByType?, skipTypes?, lastExact?) {
  const pool = (Array.isArray(available) ? available : []).filter(
    (t?) => t && !skipTypes?.has(t),
  );
  if (!pool.length) return null;
  const ranked = lastExact && pool.length > 1 ? pool.filter((t?) => t !== lastExact) : pool.slice();
  ranked.sort((a?, b?) => {
    const atA = Number(cooldownUntilByType?.get?.(a) || 0);
    const atB = Number(cooldownUntilByType?.get?.(b) || 0);
    return atA - atB;
  });
  return ranked[0] || pool[0] || null;
}

/** Inietta solo sblocchi nuovi a metà giornata (es. podrace), mai i tipi già giocati oggi. */
async function ensureAvailableTypesInQueue(client?, cfg?) {
  const available = getAvailableGameTypes(cfg);
  if (!available.length) return;
  const channelId = cfg?.channelId;
  if (!channelId) return;
  const guildId = await resolveRotationGuildIdAsync(client, cfg, channelId);
  if (!guildId) return;
  await loadRotationState(client, cfg, guildId);
  const todayKey = getRomeDateKey(new Date());
  const availableSet = new Set(available);
  let queue = getChannelRotationQueue(channelId).filter((t?) => availableSet.has(t));
  const dateOk = rotationDateByChannel.get(channelId) === todayKey;
  if (!dateOk) {
    rotationDateByChannel.set(channelId, todayKey);
    queue = [];
  }
  if (!queue.length) {
    /* Ciclo nuovo: piena rotazione (hot in coda). */
    const { head, tail } = buildMissingInject(cfg, channelId, available.slice());
    setChannelRotationQueue(channelId, [...head, ...tail]);
    await saveRotationState(client, cfg, guildId);
    return;
  }
  const inQueue = new Set(queue);
  const missing = filterNewUnlockTypes(
    channelId,
    available.filter((t?) => !inQueue.has(t)),
    todayKey,
  );
  if (!missing.length) {
    setChannelRotationQueue(channelId, queue);
    return;
  }
  const { head, tail } = buildMissingInject(cfg, channelId, missing);
  queue = [...head, ...queue, ...tail];
  setChannelRotationQueue(channelId, queue);
  await saveRotationState(client, cfg, guildId);
}

async function getNextGameType(client?, cfg?, opts?) {
  const available = getAvailableGameTypes(cfg);
  if (available.length === 0) return null;
  const channelId = cfg?.channelId;
  const guildId = await resolveRotationGuildIdAsync(client, cfg, channelId);
  if (guildId && cfg && !cfg.guildId) cfg.guildId = guildId;
  await loadRotationState(client, cfg, guildId);
  const todayKey = getRomeDateKey(new Date());
  const availableSet = new Set(available);
  const skipTypes = opts?.excludeTypes instanceof Set ? opts.excludeTypes : null;
  let queue = getChannelRotationQueue(channelId);
  const dateOk = rotationDateByChannel.get(channelId) === todayKey;
  /* Togli tipi non più disponibili; reinietta SOLO sblocchi nuovi, non i consumati. */
  if (dateOk && queue.length) {
    queue = queue.filter((t?) => availableSet.has(t));
    const inQueue = new Set(queue);
    const missing = filterNewUnlockTypes(
      channelId,
      available.filter((t?) => !inQueue.has(t)),
      todayKey,
    );
    if (missing.length) {
      const { head, tail } = buildMissingInject(cfg, channelId, missing);
      queue = [...head, ...queue, ...tail];
    }
    setChannelRotationQueue(channelId, queue);
  }
  if (!dateOk || queue.length === 0) {
    rotationDateByChannel.set(channelId, todayKey);
    const { head, tail } = buildMissingInject(cfg, channelId, available.slice());
    /* Coda nuova: freschi (shuffle) poi hot — niente ultimo tipo in testa. */
    queue = [...head, ...tail];
    setChannelRotationQueue(channelId, queue);
  }
  const now = Date.now();
  const excludeLimit = lastPlayedLimitForPool(available.length);
  const lastPlayedArr = channelId ? (lastPlayedGameTypesByChannel.get(channelId) || []).slice(-excludeLimit) : [];
  const lastExact = lastPlayedArr.length ? lastPlayedArr[lastPlayedArr.length - 1] : null;
  const excludeSet = new Set(lastPlayedArr);
  /* Divieto duro: mai lo stesso tipo due volte di fila se c’è alternativa. */
  if (lastExact && available.length > 1) excludeSet.add(lastExact);
  const cooldownUntilByType = channelId ? (lastPlayedAtByChannelAndType.get(channelId) || new Map()) : new Map();
  const isOnCooldown = (type?) => {
    const at = cooldownUntilByType.get(type);
    return typeof at === "number" && now - at < getGameTypeCooldownMs(type, cfg);
  };

  const tried = new Set();
  let next = null;
  while (queue.length > 0) {
    const cand = queue.shift();
    if (!cand || !availableSet.has(cand)) continue;
    if (skipTypes?.has(cand)) {
      queue.push(cand);
      if (tried.has(cand)) {
        /* ciclo completo con excludeTypes: nessun candidato nuovo */
        break;
      }
      tried.add(cand);
      continue;
    }
    if (tried.has(cand)) {
      /*
       * Coda tutta bloccata (exclude/cooldown): NON forzare cand.
       * Prima spezzava l’anti-repeat e ripeteva lo stesso tipo 4× di fila.
       */
      queue.push(cand);
      break;
    }
    tried.add(cand);
    if (excludeSet.has(cand) || isOnCooldown(cand) || (lastExact && cand === lastExact && available.length > 1)) {
      queue.push(cand);
      continue;
    }
    next = cand;
    break;
  }
  setChannelRotationQueue(channelId, queue);
  if (!next) {
    const free = available.filter(
      (t?) =>
        !excludeSet.has(t) &&
        !isOnCooldown(t) &&
        !skipTypes?.has(t) &&
        !(lastExact && t === lastExact && available.length > 1),
    );
    if (free.length) {
      next = free[randomBetween(0, free.length - 1)];
    } else {
      next = pickLeastRecentGameType(available, cooldownUntilByType, skipTypes, lastExact);
    }
  }
  /* Cintura finale: con più di un tipo disponibile non ripartire subito con l’ultimo. */
  if (next && lastExact && next === lastExact && available.length > 1) {
    const alt = pickLeastRecentGameType(available, cooldownUntilByType, skipTypes, lastExact);
    if (alt && alt !== lastExact) next = alt;
  }
  /* NON rimettere `next` in coda: la rotazione si esaurisce e poi si ricostruisce */
  if (getChannelRotationQueue(channelId).length === 0) {
    rotationDateByChannel.set(channelId, todayKey);
    const rest = available.filter((t?) => t !== next);
    const { head, tail } = buildMissingInject(cfg, channelId, rest);
    setChannelRotationQueue(channelId, [...head, ...tail]);
  }
  await saveRotationState(client, cfg, guildId);
  return next;
}

async function requeueGameType(client?, cfg?, gameType?, opts?) {
  if (!gameType) return;
  const available = getAvailableGameTypes(cfg);
  if (!available.includes(gameType)) return;
  const channelId = cfg?.channelId;
  if (!channelId) return;
  const guildId = await resolveRotationGuildIdAsync(client, cfg, channelId);
  if (guildId && cfg && !cfg.guildId) cfg.guildId = guildId;
  if (!rotationDateByChannel.get(channelId)) rotationDateByChannel.set(channelId, getRomeDateKey(new Date()));
  const queue = getChannelRotationQueue(channelId).filter((type?) => type !== gameType);
  if (opts?.head) queue.unshift(gameType);
  else queue.push(gameType);
  setChannelRotationQueue(channelId, queue);
  await saveRotationState(client, cfg, guildId);
}

export = {
  LAST_PLAYED_ROTATION_SIZE,
  lastPlayedLimitForPool,
  getConfig,
  getAvailableGameTypes,
  loadRotationState,
  saveRotationState,
  ensureAvailableTypesInQueue,
  getNextGameType,
  requeueGameType,
};
