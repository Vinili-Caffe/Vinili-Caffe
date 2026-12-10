/** Minigiochi quiz: numero, parola, scrittura veloce, impiccato. */
const axios = require("axios") as any;
const { getFastTypingPhrases, getHangmanWords } = require("../../Minigames/data/minigameBanks") as typeof import("../../Minigames/data/minigameBanks");
const { shouldUseHalloweenTheme, getHalloweenHangmanWords } = require("../../Minigames/utils/halloweenMinigameHooks") as typeof import("../../Minigames/utils/halloweenMinigameHooks");
const {
  shouldUseStarWarsTheme,
  getStarWarsHangmanWords,
  getStarWarsFastTypePhrases,
} = require("../../Minigames/utils/starWarsMinigameHooks") as typeof import("../../Minigames/utils/starWarsMinigameHooks");
const { warnMinigame } = require("./minigameLog") as typeof import("./minigameLog");
const { normalizeCountryName, buildPromptImageAttachment, resolveMinigamePromptAttachment } = require("./minigameImages") as typeof import("./minigameImages");
const { buildGuessNumberEmbed, buildGuessWordEmbed, buildFastTypeEmbed, buildHangmanEmbed, buildTimeoutNumberEmbed, buildTimeoutWordEmbed, buildTimeoutFastTypeEmbed, buildTimeoutHangmanEmbed } = require("./minigameEmbeds") as typeof import("./minigameEmbeds");
const { randomBetween } = require("./minigameSources") as typeof import("./minigameSources");
const { getChannelCached, pickRandomItem } = require("./minigameUtils") as typeof import("./minigameUtils");
const { shuffleString, normalizeWord, normalizeRewardExp, maskHangmanWord, buildRevealHint, buildNumberNearHint } = require("./minigameText") as typeof import("./minigameText");
const { activeGames, pickQuestionAvoidRecent, recentLimitForBank } = require("./minigameState") as typeof import("./minigameState");
const { sendMinigameRolePing } = require("./minigameRolePing") as typeof import("./minigameRolePing");
const { sendMinigameMessage } = require("./minigameDiscord") as typeof import("./minigameDiscord");
const { minigameDraftVars } = require("./minigameDraftSend") as typeof import("./minigameDraftSend");
const { markSent, saveActiveGame, sendMinigameTimeoutAndClose, scheduleGenericHint } = require("./minigameRound") as typeof import("./minigameRound");
const { armPromptFlashAfterStart } = require("./minigamePromptFlash") as typeof import("./minigamePromptFlash");
const { translateToItalian, extractWordListFromApiPayload, loadWordList, fetchPhraseFromApiCandidates, isValidHangmanWord } = require("./quizSources") as typeof import("./quizSources");

const DEFAULT_FAST_TYPE_API_URLS = ["https://api.quotable.io/random", "https://zenquotes.io/api/random",];
const DEFAULT_MAX_FAST_TYPE_PHRASE_LENGTH = 180;

async function startGuessNumberGame(client?, cfg?) {
  const channelId = cfg.channelId;
  if (!channelId) return false;
  if (activeGames.has(channelId)) return false;

  const min = Math.max(1, Number(cfg?.guessNumber?.min || 1));
  let max = Math.max(min, Number(cfg?.guessNumber?.max || 100));
  const rewardExp = normalizeRewardExp(cfg?.guessNumber?.rewardExp ?? 100);
  const durationMs = Math.max(60000, Number(cfg?.guessNumber?.durationMs || 180000));

  const channel = await getChannelCached(client, channelId);
  if (!channel) return false;

  const target = randomBetween(min, max);
  const roleId = cfg.roleId;

  await sendMinigameRolePing(channel, cfg, roleId);
  const { attachment: numberAttachment, backgroundUrl: numberSwBg } = await resolveMinigamePromptAttachment(
    cfg,
    "Indovina il numero",
    [`Tra ${min} e ${max}`],
    "guess_number",
    client,
  );
  const numberEmbed = buildGuessNumberEmbed(min, max, rewardExp, durationMs);
  if (numberAttachment) numberEmbed.setImage(`attachment://${numberAttachment.name}`);
  const gameMessage = await sendMinigameMessage(
    channel,
    { embeds: [numberEmbed], files: numberAttachment ? [numberAttachment] : [] },
    { type: "guessNumber", kind: "start", vars: minigameDraftVars(channel, { exp: rewardExp, durationMs, min, max }) },
  ).catch(() => null);

  const timeout = setTimeout(async () => { const game = activeGames.get(channelId); if (!game) return; await sendMinigameTimeoutAndClose(client, cfg, channelId, channel, game, buildTimeoutNumberEmbed(game.target)); }, durationMs); timeout.unref?.();
  const hintTimeout = await scheduleGenericHint(client, channelId, durationMs, buildNumberNearHint(target, min, max),);

  activeGames.set(channelId, {
    type: "guessNumber",
    target,
    min,
    max,
    rewardExp,
    swBackgroundUrl: numberSwBg || null,
    startedAt: Date.now(),
    endsAt: Date.now() + durationMs,
    timeout,
    hintTimeout,
    gameMessageId: gameMessage?.id || null,
  });

  const saved = await saveActiveGame(client, cfg, {
    type: "guessNumber",
    target: String(target),
    min,
    max,
    rewardExp,
    startedAt: new Date(),
    endsAt: new Date(Date.now() + durationMs),
    gameMessageId: gameMessage?.id || null,
  });

  if (!saved) return false;
  markSent(channelId);
  await armPromptFlashAfterStart(client, cfg, channel, channelId);

  return true;
}

async function startGuessWordGame(client?, cfg?) {
  const channelId = cfg.channelId;
  if (!channelId) return false;
  if (activeGames.has(channelId)) return false;

  let words = [];
  if (!words.length) words = await loadWordList(cfg);
  if (!words.length) return false;

  const rewardExp = normalizeRewardExp(cfg?.guessWord?.rewardExp ?? 150);
  const durationMs = Math.max(60000, Number(cfg?.guessWord?.durationMs || 180000));

  const channel = await getChannelCached(client, channelId);
  if (!channel) return false;

  const target = String(words[randomBetween(0, words.length - 1)] || "",).toLowerCase();
  if (!target) return false;

  const roleId = cfg.roleId;
  await sendMinigameRolePing(channel, cfg, roleId);
  const scrambled = (() => {
    let s = shuffleString(target);
    return s;
  })();
  const wordAttachment = buildPromptImageAttachment("Indovina la parola", [scrambled], "guess_word", "", client);
  const wordEmbed = buildGuessWordEmbed(scrambled, rewardExp, durationMs);
  if (wordAttachment) {
    wordEmbed.setImage(`attachment://${wordAttachment.name}`);
  }
  const gameMessage = await sendMinigameMessage(
    channel,
    { embeds: [wordEmbed], files: wordAttachment ? [wordAttachment] : [] },
    { type: "guessWord", kind: "start", vars: minigameDraftVars(channel, { exp: rewardExp, durationMs, word: scrambled }) },
  ).catch(() => null);

  const timeout = setTimeout(async () => { const game = activeGames.get(channelId); if (!game) return; await sendMinigameTimeoutAndClose(client, cfg, channelId, channel, game, buildTimeoutWordEmbed(game.target)); }, durationMs); timeout.unref?.();
  const hintTimeout = await scheduleGenericHint(client, channelId, durationMs, `Parola: ${buildRevealHint(target, 0.4, false)}`,
  );

  activeGames.set(channelId, {
    type: "guessWord",
    target,
    rewardExp,
    startedAt: Date.now(),
    endsAt: Date.now() + durationMs,
    timeout,
    hintTimeout,
    gameMessageId: gameMessage?.id || null,
  });

  const saved = await saveActiveGame(client, cfg, {
    type: "guessWord",
    target,
    rewardExp,
    startedAt: new Date(),
    endsAt: new Date(Date.now() + durationMs),
    gameMessageId: gameMessage?.id || null,
  });

  if (!saved) return false;
  markSent(channelId);
  await armPromptFlashAfterStart(client, cfg, channel, channelId);

  return true;
}

async function startFastTypeGame(client?, cfg?) {
  const channelId = cfg.channelId;
  if (!channelId || activeGames.has(channelId)) return false;

  let phrase = "";
  let fromApi = false;
  if (shouldUseStarWarsTheme(cfg)) {
    phrase = String(pickRandomItem(getStarWarsFastTypePhrases()) || "").trim();
  }
  const customApiUrl = cfg?.fastType?.apiUrl || null;
  if (!phrase && customApiUrl) {
    phrase = await fetchPhraseFromApiCandidates(customApiUrl);
    if (phrase) fromApi = true;
  }
  if (!phrase && (cfg?.fastType?.useDefaultApi !== false)) {
    phrase = await fetchPhraseFromApiCandidates(DEFAULT_FAST_TYPE_API_URLS);
    if (phrase) fromApi = true;
  }
  if (!phrase) {
    const customPhrases = Array.isArray(cfg?.fastType?.phrases) ? cfg.fastType.phrases : [];
    const fallbackPhrases = customPhrases.length
      ? customPhrases
      : getFastTypingPhrases();
    phrase = String(pickRandomItem(fallbackPhrases) || "").trim();
  }
  if (!phrase) return false;
  if (fromApi) {
    const translated = await translateToItalian(phrase, cfg);
    if (translated) phrase = translated;
  }

  const maxLen = Number(cfg?.fastType?.maxPhraseLength) || DEFAULT_MAX_FAST_TYPE_PHRASE_LENGTH;
  if (phrase.length > maxLen) {
    const lastSpace = phrase.slice(0, maxLen).lastIndexOf(" ");
    phrase = (lastSpace > 0 ? phrase.slice(0, lastSpace) : phrase.slice(0, maxLen)).trim();
  }
  if (!phrase) return false;

  const rewardExp = normalizeRewardExp(cfg?.fastType?.rewardExp ?? 100);
  const durationMs = Math.max(60000, Number(cfg?.fastType?.durationMs || 120000));
  const channel = await getChannelCached(client, channelId);
  if (!channel) return false;

  if (cfg.roleId)
    await sendMinigameRolePing(channel, cfg);
  const malus = shouldUseStarWarsTheme(cfg) ? cfg?.__swMalus || null : null;
  let displayPhrase = phrase;
  if (malus?.def?.transformsText) {
    try {
      const { applyMalusToSingleText } = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsQuizMalusService");
      displayPhrase = applyMalusToSingleText(malus, phrase);
    } catch (_) {}
  }
  const { attachment: fastTypeAttachment, backgroundUrl: fastTypeSwBg } = await resolveMinigamePromptAttachment(
    cfg,
    "Scrivi la frase",
    [displayPhrase],
    "fast_type",
    client,
  );
  const fastTypeEmbed = buildFastTypeEmbed(rewardExp, durationMs);
  if (fastTypeAttachment) {
    fastTypeEmbed.setImage(`attachment://${fastTypeAttachment.name}`);
  }
  if (malus?.def?.title) fastTypeEmbed.setFooter({ text: `Malus: ${malus.def.title}` });
  const gameMessage = await sendMinigameMessage(
    channel,
    { embeds: [fastTypeEmbed], files: fastTypeAttachment ? [fastTypeAttachment] : [] },
    { type: "fastType", kind: "start", vars: minigameDraftVars(channel, { exp: rewardExp, durationMs, phrase: displayPhrase }) },
  ).catch(() => null);

  const timeout = setTimeout(async () => { const game = activeGames.get(channelId); if (!game) return; await sendMinigameTimeoutAndClose(client, cfg, channelId, channel, game, buildTimeoutFastTypeEmbed(game.phrase)); }, durationMs); timeout.unref?.();

  activeGames.set(channelId, {
    type: "fastType",
    phrase,
    displayPhrase,
    normalizedPhrase: normalizeCountryName(phrase),
    rewardExp,
    swBackgroundUrl: fastTypeSwBg || null,
    malusId: malus?.malusId || null,
    malusTitle: malus?.def?.title || null,
    frozenUserIds: Array.isArray(malus?.frozenUserIds) ? malus.frozenUserIds : [],
    geoFactionId: malus?.geoFactionId || malus?.focusFaction || null,
    geonosianCorrectIds: [],
    swMalusAttached: Boolean(malus),
    startedAt: Date.now(),
    endsAt: Date.now() + durationMs,
    timeout,
    hintTimeout: null,
    gameMessageId: gameMessage?.id || null,
  });

  const saved = await saveActiveGame(client, cfg, {
    type: "fastType",
    target: JSON.stringify({
      phrase,
      displayPhrase,
      normalizedPhrase: normalizeCountryName(phrase),
      malusId: malus?.malusId || null,
    }),
    rewardExp,
    startedAt: new Date(),
    endsAt: new Date(Date.now() + durationMs),
    gameMessageId: gameMessage?.id || null,
  });

  if (!saved) return false;
  markSent(channelId);
  await armPromptFlashAfterStart(client, cfg, channel, channelId);
  return true;
}

async function startHangmanGame(client?, cfg?) {
  const channelId = cfg.channelId;
  if (!channelId || activeGames.has(channelId)) return false;

  let words = [];
  if (shouldUseStarWarsTheme(cfg)) {
    words = getStarWarsHangmanWords().map(normalizeWord).filter(isValidHangmanWord);
  } else if (shouldUseHalloweenTheme(cfg)) {
    words = getHalloweenHangmanWords().map(normalizeWord).filter(isValidHangmanWord);
  }
  const apiUrl = cfg?.hangman?.apiUrl || cfg?.guessWord?.apiUrl || null;
  if (!words.length && apiUrl) {
    try {
      const res = await axios.get(apiUrl, { timeout: 15000 });
      const list = extractWordListFromApiPayload(res?.data);
      words = list.map(normalizeWord).filter(isValidHangmanWord);
    } catch (err) {
      warnMinigame(err);
    }
  }
  if (!words.length) {
    const fromShared = await loadWordList(cfg);
    words = fromShared.filter(isValidHangmanWord);
  }
  if (!words.length) {
    const customWords = Array.isArray(cfg?.hangman?.words) ? cfg.hangman.words : [];
    const fallbackWords = customWords.length
      ? customWords
      : shouldUseStarWarsTheme(cfg)
        ? getStarWarsHangmanWords()
        : shouldUseHalloweenTheme(cfg)
          ? getHalloweenHangmanWords()
          : getHangmanWords();
    words = fallbackWords.map(normalizeWord).filter(isValidHangmanWord);
  }
  if (!words.length) return false;

  const pickedWord = pickQuestionAvoidRecent(channelId, "hangman", words, (w?) => normalizeCountryName(w) || String(w || "").trim().toLowerCase(), recentLimitForBank(words, 40)) || pickRandomItem(words);
  const word = normalizeCountryName(pickedWord);
  if (!word) return false;

  const rewardExp = normalizeRewardExp(cfg?.hangman?.rewardExp ?? 150);
  const durationMs = Math.max(60000, Number(cfg?.hangman?.durationMs || 240000));
  /* Vite personali a testa (default 5); niente contatore globale in board. */
  let maxMisses = Math.max(3, Number(cfg?.hangman?.maxMisses || 5));
  if (maxMisses === 10) maxMisses = 5;
  const channel = await getChannelCached(client, channelId);
  if (!channel) return false;

  if (cfg.roleId)
    await sendMinigameRolePing(channel, cfg);
  const hangmanMalus = shouldUseStarWarsTheme(cfg) ? cfg?.__swMalus || null : null;
  const guessedLetters = [];
  const maskedWord = maskHangmanWord(word, new Set(guessedLetters));
  let hangmanLines = [maskedWord, `Max ${maxMisses} errori a testa`];
  if (hangmanMalus?.def?.transformsText) {
    try {
      const { applyMalusToTextLines } = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsQuizMalusService");
      /* Solo la riga errori/testo guida: la maschera lettere resta leggibile. */
      hangmanLines = [maskedWord, applyMalusToTextLines(hangmanMalus, [`Max ${maxMisses} errori a testa`])[0]];
    } catch (_) {}
  }
  const { attachment: hangmanAttachment, backgroundUrl: hangmanSwBg } = await resolveMinigamePromptAttachment(
    cfg,
    "Impiccato",
    hangmanLines,
    "hangman",
    client,
  );
  let hangmanEmbed = buildHangmanEmbed(rewardExp, durationMs);
  if (shouldUseHalloweenTheme(cfg) && !shouldUseStarWarsTheme(cfg)) hangmanEmbed.setTitle("Impiccato Halloween 🎃");
  if (hangmanAttachment) {
    hangmanEmbed.setImage(`attachment://${hangmanAttachment.name}`);
  }
  if (hangmanMalus?.def?.title) hangmanEmbed.setFooter({ text: `Malus: ${hangmanMalus.def.title}` });
  const hangmanPrompt = `Scrivi una lettera o prova la parola intera per ottenere **${rewardExp} exp**.`;
  const gameMessage = await sendMinigameMessage(
    channel,
    { embeds: [hangmanEmbed], files: hangmanAttachment ? [hangmanAttachment] : [] },
    {
      type: "hangman",
      kind: "start",
      vars: minigameDraftVars(channel, {
        exp: rewardExp,
        durationMs,
        word: maskedWord,
        prompt: hangmanPrompt,
        image: hangmanAttachment ? `attachment://${hangmanAttachment.name}` : "",
      }),
    },
  ).catch(() => null);

  const timeout = setTimeout(async () => { const game = activeGames.get(channelId); if (!game) return; await sendMinigameTimeoutAndClose(client, cfg, channelId, channel, game, buildTimeoutHangmanEmbed(game.word)); }, durationMs); timeout.unref?.();
    const hintTimeout = null;

  activeGames.set(channelId, {
    type: "hangman",
    word,
    guessedLetters,
    misses: 0,
    userMisses: {},
    maxMisses,
    rewardExp,
    swBackgroundUrl: hangmanSwBg || null,
    malusId: hangmanMalus?.malusId || null,
    malusTitle: hangmanMalus?.def?.title || null,
    frozenUserIds: Array.isArray(hangmanMalus?.frozenUserIds) ? hangmanMalus.frozenUserIds : [],
    geoFactionId: hangmanMalus?.geoFactionId || hangmanMalus?.focusFaction || null,
    geonosianCorrectIds: [],
    swMalusAttached: Boolean(hangmanMalus),
    startedAt: Date.now(),
    endsAt: Date.now() + durationMs,
    timeout,
    hintTimeout,
    gameMessageId: gameMessage?.id || null,
  });

  const saved = await saveActiveGame(client, cfg, {
    type: "hangman",
    target: JSON.stringify({
      word,
      guessedLetters,
      misses: 0,
      maxMisses,
      malusId: hangmanMalus?.malusId || null,
      userMisses: {},
      swBackgroundUrl: hangmanSwBg || null,
    }),
    rewardExp,
    startedAt: new Date(),
    endsAt: new Date(Date.now() + durationMs),
    gameMessageId: gameMessage?.id || null,
  });

  if (!saved) return false;
  markSent(channelId);
  return true;
}

export = { startGuessNumberGame, startGuessWordGame, startFastTypeGame, startHangmanGame };
