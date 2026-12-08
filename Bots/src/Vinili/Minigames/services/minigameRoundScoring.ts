/** Minigiochi: controllo risposte e assegnazione della vittoria. */
const { warnMinigame } = require("./minigameLog") as typeof import("./minigameLog");
const { normalizeCountryName } = require("./minigameImages") as typeof import("./minigameImages");
const { buildWinEmbed, resolveWinEmbedImageUrl } = require("./minigameEmbeds") as typeof import("./minigameEmbeds");
const { normalizePlayerGuess } = require("./minigameSources") as typeof import("./minigameSources");
const { compactNoSpaces, normalizeUserAnswerText, buildStrictBankAliases, isExplicitBankAnswerCorrect, parseMathGuess, extractWordGuessCandidates, buildPlayerAnswerAliases, normalizeMemorySequence, memoryEmojiMessageMatches } = require("./minigameText") as typeof import("./minigameText");
const { activeGames, channelWinClosing, clearNoParticipationDelay, clearActiveGame, beginMinigameWinClose, endMinigameWinClose } = require("./minigameState") as typeof import("./minigameState");
const { reactMinigameWin } = require("./minigameDiscord") as typeof import("./minigameDiscord");
const { applyMinigameDraftToPayload, minigameDraftVars } = require("./minigameDraftSend") as typeof import("./minigameDraftSend");
const {
  handleExpReward,
  mergeHalloweenCandyDropIntoMessage,
  mergeStarWarsQuizRewardIntoMessage,
  winDraftExpFromAward,
  awardMinigameWinToUser,
} = require("./minigameRewards") as typeof import("./minigameRewards");
const { parseStateTarget, buildGameSnapshotFromPersistedState } = require("./minigameRoundEnd") as typeof import("./minigameRoundEnd");
const {
  reactionQualifiesAsOrphanWin,
  textLooksLikeIncidentalWinMention,
} = require("./minigameOrphanWinGuard") as typeof import("./minigameOrphanWinGuard");

const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
async function catchUpMemoryEmojiWinFromHistory(client?, cfg?, channel?, game?) {
  const chId = String(cfg?.channelId || channel?.id || "").trim();
  if (!client || !channel?.messages?.fetch || !game?.normalizedSequence || !chId) return false;
  if (!game.promptMessageId) return false;
  if (Date.now() < Number(game.acceptsAt || 0)) return false;
  if (activeGames.get(chId) !== game) return false;

  const batch = await channel.messages.fetch({ limit: 40 }).catch(() => null);
  if (!batch?.size) return false;

  const promptId = String(game.promptMessageId || "");
  const candidates = [...batch.values()]
    .filter((m?) => {
      if (!m || m.author?.bot || m.system || m.webhookId) return false;
      if (!promptId) return true;
            try {
        if (BigInt(String(m.id)) <= BigInt(promptId)) return false;
      } catch (_) {
        if (String(m.id) === promptId) return false;
      }
      return true;
    })
    .sort((a?, b?) => Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0));

  for (const msg of candidates) {
    if (activeGames.get(chId) !== game) return false;
    if (!memoryEmojiMessageMatches(msg.content, game.normalizedSequence)) continue;
    await handleMinigameWin(msg, game, cfg);
    return true;
  }
  return false;
}

function messageContentMatchesMinigameWin(content?, game?) {
  if (!game?.type) return false;
  const raw = String(content || "").trim();
  if (!raw) return false;
  const contentForGuess = normalizeUserAnswerText(raw);
  if (!contentForGuess) return false;
  const type = String(game.type);

  if (type === "guessWord") {
    const target = String(game.target || "").toLowerCase();
    if (!target) return false;
    return extractWordGuessCandidates(contentForGuess).some((g?) => g === target);
  }
  if (type === "fastType") {
    const phrase = normalizeUserAnswerText(String(game.phrase || ""));
    return Boolean(phrase) && contentForGuess === phrase;
  }
  if (type === "mathExpression") {
    const guessNum = parseMathGuess(contentForGuess);
    const answerNum = Number(game.answer);
    return Number.isFinite(guessNum) && Number.isFinite(answerNum) && Math.abs(guessNum - answerNum) < 1e-6;
  }
  if (type === "guessYear") {
    const year = Number(game.year);
    const guess = Number(String(contentForGuess).replace(/[^\d]/g, ""));
    return Number.isFinite(year) && year > 0 && guess === year;
  }
  if (type === "completeProverb") {
    const end = normalizeCountryName(String(game.end || ""));
    const guess = normalizeCountryName(contentForGuess);
    return Boolean(end) && (guess === end || compactNoSpaces(guess) === compactNoSpaces(end));
  }
  if (type === "completeVerse" || type === "synonymAntonym") {
    const answers = [
      game.answer,
      ...(Array.isArray(game.answers) ? game.answers : []),
    ]
      .map((a?) => String(a || "").trim())
      .filter(Boolean);
    return isExplicitBankAnswerCorrect(contentForGuess, answers, normalizeCountryName, 1);
  }
  if (type === "starWarsQuiz" && String(game.kind || "") === "mc" && Array.isArray(game.choices) && Number.isFinite(game.correctIndex)) {
    const norm = normalizeCountryName(contentForGuess);
    if (/^\d+$/.test(norm)) {
      const num = Number.parseInt(norm, 10);
      if (num >= 1 && num <= game.choices.length) return num - 1 === game.correctIndex;
    }
    if (/^[a-d]$/i.test(norm)) {
      const letters = ["A", "B", "C", "D"];
      const idx = letters.indexOf(norm.toUpperCase());
      if (idx >= 0 && idx < game.choices.length) return idx === game.correctIndex;
    }
  }
  if ((type === "italianGK" || type === "halloweenQuiz" || type === "starWarsQuiz" || type === "starWarsGuessPlanet" || type === "guessCapital" || type === "guessRegionCapital" || type === "guessReverseCapital" || type === "guessEmoji" || type === "quoteFilm" || type === "guessCity" || type === "guessFlag" || type === "guessPlayer") || type === "guessTeam" || type === "guessSinger" || type === "guessAlbum") {
    const answers = [
      ...(Array.isArray(game.answers) ? game.answers : []),
      game.displayAnswer,
      game.answer,
      game.displayName,
      game.name,
      game.team,
      game.city,
      game.target,
    ]
      .map((a?) => String(a || "").trim())
      .filter(Boolean);
    if (!answers.length) return false;
    return isExplicitBankAnswerCorrect(contentForGuess, answers, normalizeCountryName, 1);
  }
  if (Array.isArray(game.answers) && game.answers.length) {
    return isExplicitBankAnswerCorrect(contentForGuess, game.answers, normalizeCountryName, 1);
  }
  return false;
}

function buildCatchUpGameFromPersistedState(state?, cfg = null) {
  const type = String(state?.type || "").trim();
  if (!type) return null;
  if (type === "memoryEmoji") {
    const parsed = parseStateTarget(state.target);
    const sequence = parsed?.sequence || "";
    return ({
        type,
        sequence,
        normalizedSequence: parsed?.normalizedSequence || normalizeMemorySequence(sequence),
        promptMessageId: parsed?.promptMessageId || (state.gameMessageId && String(state.gameMessageId) !== String(parsed?.sequenceMessageId || "") ? state.gameMessageId : null),
        acceptsAt: Math.min(Number(parsed?.acceptsAt || Date.now()) || Date.now(), Date.now()),
        rewardExp: Number(state.rewardExp || 0),
        startedAt: new Date(state.startedAt || Date.now()).getTime(),
        endsAt: new Date(state.endsAt || Date.now()).getTime(),
        gameMessageId: state.gameMessageId || null,
      });
  }
  const snap = buildGameSnapshotFromPersistedState(state);
  if (!snap?.type) return null;
  snap.startedAt = new Date(state.startedAt || Date.now()).getTime();
  snap.endsAt = new Date(state.endsAt || Date.now()).getTime();
  snap.gameMessageId = state.gameMessageId || null;
  if (type === "guessWord") snap.target = String(state.target || "").toLowerCase();
  if (type === "guessFlag") {
    const parsed = parseStateTarget(state.target);
    snap.answers = Array.isArray(parsed?.names) ? parsed.names : [];
    snap.displayName = parsed?.displayName || snap.displayName;
  }
  if (type === "guessPlayer") {
    const parsed = parseStateTarget(state.target);
    const name = parsed?.name || snap.displayName;
    snap.answers =
      type === "guessPlayer"
        ? buildPlayerAnswerAliases(name, parsed?.aliases)
        : buildStrictBankAliases(
            [name, ...(Array.isArray(parsed?.aliases) ? parsed.aliases : [])],
            normalizePlayerGuess,
          );
    snap.displayName = name;
    snap.sourceAliases = Array.isArray(parsed?.aliases) ? parsed.aliases : [];
  }
  return snap;
}

async function catchUpTextMinigameWinFromHistory(client?, cfg?, channel?, game?) {
  const chId = String(cfg?.channelId || channel?.id || "").trim();
  if (!client || !channel?.messages?.fetch || !game || !chId) return false;
  if (activeGames.get(chId) !== game) return false;
  if (game.type === "memoryEmoji") {
    return catchUpMemoryEmojiWinFromHistory(client, cfg, channel, game);
  }

  const afterId = String(game.gameMessageId || "").trim();
  const endsAt = Number(game.endsAt) || Date.now();
  const startedAt = Number(game.startedAt) || 0;
  const batch = await channel.messages.fetch({ limit: 80 }).catch(() => null);
  if (!batch?.size) return false;

  const candidates = [...batch.values()]
    .filter((m?) => {
      if (!m || m.author?.bot || m.system || m.webhookId) return false;
      const ts = Number(m.createdTimestamp || 0);
      if (ts && endsAt && ts > endsAt + 1500) return false;
      if (startedAt && ts && ts < startedAt - 2000) return false;
      if (!afterId) return true;
      try {
        if (BigInt(String(m.id)) <= BigInt(afterId)) return false;
      } catch (_) {
        if (String(m.id) === afterId) return false;
      }
      return true;
    })
    .sort((a?, b?) => Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0) || String(a.id).localeCompare(String(b.id)));

  for (const msg of candidates) {
    if (activeGames.get(chId) !== game) return false;
    if (!messageContentMatchesMinigameWin(msg.content, game)) continue;
    await handleMinigameWin(msg, game, cfg);
    return true;
  }
  return false;
}

async function tryAwardMissedMinigameWinFromHistory(client?, cfg?, channel?, state?) {
  const type = String(state?.type || "").trim();
  if (((!type || type === "treasureHunt") || type === "findBot" || type === "halloweenFindGhost" || type === "findBotVoice") || type === "hangman" || type === "halloweenTrickOrTreat") {
    return false;
  }
  const chId = String(cfg?.channelId || channel?.id || "").trim();
  if (!chId || !channel?.messages?.fetch) return false;
  if (channelWinClosing.has(chId)) return false;

  const game = buildCatchUpGameFromPersistedState(state, cfg);
  if (!game) return false;
  activeGames.set(chId, game);
  try {
    const won = await catchUpTextMinigameWinFromHistory(client, cfg, channel, game);
    if (won) return true;
  } catch (err) {
    warnMinigame(err);
  }
  if (activeGames.get(chId) === game) activeGames.delete(chId);
  return false;
}

/** Mente Geonosiana: i 3 della fazione che hanno risposto giusto vincono tutti, non solo l'ultimo. */
async function awardGeonosianTeammates(message?, game?, cfg?) {
  if (String(game?.malusId || "") !== "geonosiana" || !game?.geonosianTeamReady || !Array.isArray(game?.geonosianCorrectIds)) return;
  const winnerId = String(message?.author?.id || "");
  const altri: string[] = [...new Set<string>(game.geonosianCorrectIds.map((x?) => String(x)))].filter((u) => u && u !== winnerId);
  const premiati: string[] = [];
  for (const uid of altri) {
    try {
      const award = await awardMinigameWinToUser({
        client: message.client,
        guild: message.guild,
        userId: uid,
        cfg,
        game,
        rewardExp: game.rewardExp,
        channelId: String(message.channelId || "") || null,
      });
      premiati.push(uid);
      if (award?.member) await handleExpReward(message.client, award.member, award.nextTotal).catch(() => null);
    } catch (err) {
      warnMinigame(err);
    }
  }
  if (premiati.length) {
    await message.channel
      ?.send({
        content: `🧠 Mente Geonosiana completata: premio anche a ${premiati.map((u) => `<@${u}>`).join(" e ")}!`,
        allowedMentions: { users: premiati },
      })
      .catch(() => null);
  }
}

async function handleMinigameWin(message?, game?, cfg?) {
  const msgChannelId = String(message.channelId || message.channel?.id || "").trim();
  clearNoParticipationDelay(msgChannelId);
  const client = message.client;
  // Sempre il canale del messaggio (swspawn può non essere il chat ufficiale)
  const clearCfg = {
    ...cfg,
    guildId: String(message.guild?.id || cfg?.guildId || ""),
    channelId: msgChannelId || String(cfg?.channelId || ""),
  };
  const channelId = String(clearCfg.channelId || "");

  // Malus SW (freeze/geonosiana) su tutti i minigame non-quiz (il quiz ha già il gate proprio)
  if ((game?.malusId || game?.swMalusAttached) && String(game.type || "") !== "starWarsQuiz") {
    try {
      const { evaluateStarWarsQuizAnswerGates } = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsQuizMalusService");
      const gate = await evaluateStarWarsQuizAnswerGates(message, game, true);
      if (gate?.blocked || gate?.pendingTeam) return;
      if (gate?.teamReady && Array.isArray(gate.correctUserIds)) {
        game.geonosianCorrectIds = gate.correctUserIds;
      }
    } catch (_) {}
  }

  /* pausa dopo 2 vittorie di fila / tetto di 10 al giorno: la risposta non vale e sparisce (niente copia) */
  {
    const { minigameWinBlockReason, sendMinigameWinBlockedNotice } = require("./minigameWinLimits") as typeof import("./minigameWinLimits");
    const reason = await minigameWinBlockReason(message.guild?.id, message.author?.id);
    if (reason) {
      const { deleteMinigameMessageQuietly } = require("./minigameCooldowns") as typeof import("./minigameCooldowns");
      await deleteMinigameMessageQuietly(message);
      await sendMinigameWinBlockedNotice(message.channel, message.author?.id, reason);
      return;
    }
  }

  // Claim SINCRONO prima di qualsiasi await: evita multi-vincitori sullo stesso round
  if (game?._roundClosed || game?._claiming) return;
  if (channelId && channelWinClosing.has(channelId)) return;
  if (game && typeof game === "object") game._claiming = true;

  try {
    const closed = await beginMinigameWinClose(client, clearCfg, game);
    if (!closed) {
      // Perdenti della race: silenziosi (niente premio, niente reply confusa)
      if (game && typeof game === "object" && !game._roundClosed) game._claiming = false;
      return;
    }

    try {
      /* winRace1: prima premio + annuncio, poi react. Se il bot muore a metà, al riavvio
         lo state in DB (ancora presente) o la recovery orfana completa il premio. */
      const award = await awardMinigameWinToUser({
        client,
        guild: message.guild,
        userId: message.author.id,
        cfg: clearCfg,
        game,
        rewardExp: game.rewardExp,
        channelId: msgChannelId || null,
      });
      const winPayload = mergeStarWarsQuizRewardIntoMessage(
        mergeHalloweenCandyDropIntoMessage(
          {
            embeds: [
              buildWinEmbed(
                message.author.id,
                award.effectiveExp,
                award.nextTotal,
                award.details,
                await resolveWinEmbedImageUrl(clearCfg, message.author.id),
              ),
            ],
          },
          award,
          message.author.id,
        ),
        award,
        message.author.id,
      );
      const draftExp = winDraftExpFromAward(award, award.effectiveExp, award.nextTotal);
      const replyPayload = applyMinigameDraftToPayload(winPayload, {
        type: game.type,
        kind: "win",
        vars: minigameDraftVars(message.channel, {
          user: `<@${message.author.id}>`,
          exp: draftExp.exp,
          total: draftExp.total,
          streak: award.details?.newStreak ?? (award as any).newStreak ?? 1,
        }),
        mentionUserId: message.author.id,
        guild: message.guild,
      });
      /* come all'evento di Hogwarts: la risposta giusta si cancella (anche da +snipe), l'annuncio va nel canale */
      await message.channel.send(replyPayload).catch(() => { });
      /* DB clear subito dopo premio riuscito: evita doppio premio se crash tra annuncio e finally */
      if (channelId) {
        /* passa `game`: beginMinigameWinClose l’ha già tolto da activeGames */
        await clearActiveGame(client, clearCfg, game).catch(() => { });
      }
      await reactMinigameWin(message).catch(() => { });
      {
        const { deleteMinigameMessageQuietly } = require("./minigameCooldowns") as typeof import("./minigameCooldowns");
        await deleteMinigameMessageQuietly(message);
      }
      if (award.member) {
        await handleExpReward(client, award.member, award.nextTotal);
      }
      /* Mente Geonosiana: premio pieno anche agli altri 2 della squadra */
      await awardGeonosianTeammates(message, game, clearCfg);
    } catch (err) {
      warnMinigame(err);
      await message.reply({
        content: `${E.VC_Attention} Risposta registrata, ma non sono riuscito a completare i premi. Il round è comunque chiuso.`,
      }).catch((replyErr?) => warnMinigame(replyErr));
    } finally {
      try {
        const ch = message.channel?.messages?.fetch ? message.channel : null;
        const { stripMinigameGameMessage } = require("./minigameDiscord") as typeof import("./minigameDiscord");
        await stripMinigameGameMessage(ch, game).catch(() => false);
      } catch (_) {}
      if (channelId) {
        await clearActiveGame(client, clearCfg, game).catch(() => { });
        endMinigameWinClose(channelId);
      }
      try {
        const { consumeMalusAfterGame } = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsQuizMalusService");
        await consumeMalusAfterGame(game);
      } catch (_) {}
    }
  } catch (err) {
    warnMinigame(err);
    if (channelId) endMinigameWinClose(channelId);
  }
}

function messagePlainTextBlob(message?) {
  if (!message) return "";
  const embeds = Array.isArray(message.embeds) ? message.embeds : [];
  const embedText = embeds
    .map((e?) => [e?.title || "", e?.description || "", e?.footer?.text || ""].join("\n"))
    .join("\n");
  let componentsText = "";
  try {
    componentsText = JSON.stringify(message.components || []);
  } catch (_) {
    componentsText = "";
  }
  return [String(message.content || ""), embedText, componentsText].join("\n");
}

function messageLooksLikeMinigameWinAnnounce(message?, userId?) {
  const uid = String(userId || "").trim();
  if (!message || !uid) return false;
  const text = messagePlainTextBlob(message);
  if (!/ha\s+vinto/i.test(text)) return false;
  /* «hai vinto 2 di fila» / «torna domani» non sono l'annuncio del premio */
  if (textLooksLikeIncidentalWinMention(text)) return false;
  return text.includes(`<@${uid}>`) || text.includes(`<@!${uid}>`) || text.includes(uid);
}

/** `.me` a volte manca sul fetch dopo il restart: in quel caso si guarda chi ha reagito. */
async function reactionAddedByBot(reaction?, botId?) {
  const bid = String(botId || "").trim();
  if (!bid || !reaction) return false;
  if (reaction.me === true) return true;
  try {
    const users = await reaction.users?.fetch?.();
    if (typeof users?.has === "function" && users.has(bid)) return true;
  } catch (_) {}
  return false;
}

async function messageHasRecoverableWinReaction(message?, botId?) {
  const reactions = message?.reactions?.cache;
  if (!reactions || typeof reactions.values !== "function") return false;
  const content = String(message?.content || "");
  for (const r of reactions.values()) {
    /* true = «conterebbe se l'avesse messa il bot»: evita il fetch sulle spunte dell'impiccato */
    if (!reactionQualifiesAsOrphanWin(r, content, true)) continue;
    if (await reactionAddedByBot(r, botId)) return true;
  }
  return false;
}

function messageHasStarWarsEventRewardExtras(message?) {
  return /premi\s+evento|crediti\s+evento|exp\s+evento|cassa\s+alpha/i.test(messagePlainTextBlob(message));
}

function inferMinigameTypeFromNearbyPrompt(sorted?, answerMsg?, botId?) {
  const answerTs = Number(answerMsg?.createdTimestamp || 0);
  if (!answerTs || !Array.isArray(sorted)) return "";
  const { MINIGAME_TYPE_LABELS } = require("./minigameClassicDrafts") as typeof import("./minigameClassicDrafts");
  const labels = Object.entries(MINIGAME_TYPE_LABELS || {}).sort((a, b) => String(b[1]).length - String(a[1]).length);
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const m = sorted[i];
    if (!m || Number(m.createdTimestamp || 0) >= answerTs) continue;
    if (String(m.author?.id || "") !== String(botId || "")) continue;
    if (answerTs - Number(m.createdTimestamp || 0) > 12 * 60 * 1000) break;
    const embeds = Array.isArray(m.embeds) ? m.embeds : [];
    const blob = [
      String(m.content || ""),
      ...embeds.map((e?) => [e?.title || "", e?.description || ""].join("\n")),
    ]
      .join("\n")
      .toLowerCase();
    for (const [type, label] of labels) {
      if (label && blob.includes(String(label).toLowerCase())) return String(type);
    }
  }
  return "";
}

function resolveOrphanRecoverGameContext(cfg?, inferredType = "") {
  const { normalizeRewardExp } = require("./minigameText") as typeof import("./minigameText");
  const hooks = require("../utils/starWarsMinigameHooks") as typeof import("../utils/starWarsMinigameHooks");
  const swTheme = Boolean(hooks.shouldUseStarWarsTheme?.(cfg) || cfg?.starWarsEventLive);
  let type = String(inferredType || "").trim();
  if (swTheme) {
    const exclusive = Array.isArray(hooks.STAR_WARS_EXCLUSIVE_GAME_TYPES)
      ? hooks.STAR_WARS_EXCLUSIVE_GAME_TYPES
      : ["starWarsQuiz", "hangman", "fastType", "memoryEmoji", "findBot", "guessNumber", "completeVerse", "starWarsGuessPlanet"];
    if (!type || !exclusive.includes(type) || hooks.isStarWarsSpecialDiscordType?.(type)) {
      type = exclusive.includes("starWarsQuiz") ? "starWarsQuiz" : exclusive[0] || "starWarsQuiz";
    }
  } else if (!type) {
    type = "guessWord";
  }
  const fromType = Number(cfg?.[type]?.rewardExp);
  const swFallback = Number(cfg?.starWarsQuiz?.rewardExp);
  const classicFallback = Number(cfg?.guessWord?.rewardExp ?? cfg?.italianGK?.rewardExp ?? 100);
  const rewardExp = normalizeRewardExp(
    Number.isFinite(fromType) && fromType > 0
      ? fromType
      : swTheme && Number.isFinite(swFallback) && swFallback > 0
        ? swFallback
        : classicFallback,
  );
  return { type, rewardExp, swTheme };
}

/**
 * Dopo un riavvio: react di vittoria già messa ma senza annuncio/premio (SIGINT a metà).
 * Completa premio + embed per quei messaggi negli ultimi ~45 minuti.
 * Durante l'evento SW usa tipo/reward dell'evento (crediti + cassa), non un minigame generico.
 */
async function recoverOrphanedMinigameWinsAfterRestart(client?, cfg?, channel?) {
  if (!client?.user?.id || !channel?.messages?.fetch || !cfg) return { ok: false, recovered: 0 };
  const botId = String(client.user.id);
  const guild = channel.guild;
  if (!guild?.id) return { ok: false, recovered: 0 };
  const lookbackMs = 45 * 60 * 1000;
  const minTs = Date.now() - lookbackMs;
  const batch = await channel.messages.fetch({ limit: 80 }).catch(() => null);
  if (!batch?.size) return { ok: true, recovered: 0 };

  const sorted = [...batch.values()].sort(
    (a?, b?) => Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0),
  );
  let recovered = 0;
  /* L'annuncio di recupero nasce al boot, spesso più di 3 minuti dopo la risposta:
     al giro dopo non rientra nella finestra e il premio veniva dato di nuovo. */
  const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
  const recoveredKey = `minigameOrphanWinRecovered.${guild.id}`;
  const alreadyRecovered = (await getBotState(recoveredKey, null).catch(() => null)) || {};
  const recoveredIds = new Set(
    Array.isArray(alreadyRecovered?.ids) ? alreadyRecovered.ids.map(String) : [],
  );
  const rememberRecovered = async (messageId?) => {
    const id = String(messageId || "").trim();
    if (!id || recoveredIds.has(id)) return;
    recoveredIds.add(id);
    await setBotState(recoveredKey, {
      ids: [...recoveredIds].slice(-200),
      at: new Date().toISOString(),
    }).catch(() => null);
  };

  for (const msg of sorted) {
    if (!msg || msg.author?.bot || msg.system || msg.webhookId) continue;
    const mid = String(msg.id || "");
    if (!mid || recoveredIds.has(mid)) continue;
    const ts = Number(msg.createdTimestamp || 0);
    if (!ts || ts < minTs) continue;
    if (!(await messageHasRecoverableWinReaction(msg, botId))) continue;

    const uid = String(msg.author.id);
    const alreadyAnnounced = sorted.some((w?) => {
      if (!w || String(w.author?.id || "") !== botId) return false;
      const wts = Number(w.createdTimestamp || 0);
      if (wts < ts || wts > ts + 3 * 60 * 1000) return false;
      return messageLooksLikeMinigameWinAnnounce(w, uid);
    });
    if (alreadyAnnounced) {
      await rememberRecovered(mid);
      continue;
    }

    try {
      const inferred = inferMinigameTypeFromNearbyPrompt(sorted, msg, botId);
      const ctx = resolveOrphanRecoverGameContext(cfg, inferred);
      const game = {
        type: ctx.type,
        rewardExp: ctx.rewardExp,
        startedAt: Math.max(0, ts - 60_000),
        _orphanRecover: true,
      };
      const award = await awardMinigameWinToUser({
        client,
        guild,
        userId: uid,
        cfg,
        game,
        rewardExp: ctx.rewardExp,
        channelId: String(channel.id),
      });
      await rememberRecovered(mid);
      const winPayload = mergeStarWarsQuizRewardIntoMessage(
        mergeHalloweenCandyDropIntoMessage(
          {
            embeds: [
              buildWinEmbed(
                uid,
                award.effectiveExp,
                award.nextTotal,
                award.details,
                await resolveWinEmbedImageUrl(cfg, uid),
              ),
            ],
          },
          award,
          uid,
        ),
        award,
        uid,
      );
      const draftExp = winDraftExpFromAward(award, award.effectiveExp, award.nextTotal);
      const replyPayload = applyMinigameDraftToPayload(winPayload, {
        type: ctx.type,
        kind: "win",
        vars: minigameDraftVars(channel, {
          user: `<@${uid}>`,
          exp: draftExp.exp,
          total: draftExp.total,
          streak: award.details?.newStreak ?? (award as any).newStreak ?? 1,
        }),
        mentionUserId: uid,
        guild,
      });
      await channel.send(replyPayload).catch(() => null);
      if (award.member) await handleExpReward(client, award.member, award.nextTotal).catch(() => null);
      recovered += 1;
      console.log(
        `[MINIGAMES] premio orfano recuperato dopo riavvio: user=${uid} type=${ctx.type} exp=${award.effectiveExp} sw=${Boolean(award?.starWarsQuizReward?.ok)}`,
      );
    } catch (err) {
      warnMinigame(err);
    }
  }
  return { ok: true, recovered };
}

/**
 * Vittorie già annunciate senza premi evento SW (es. orphan recover generico durante l'evento).
 * Concede solo crediti/cassa/exp evento, senza rifare l'EXP minigioco.
 */
async function repairMissingStarWarsEventRewardsAfterRestart(client?, cfg?, channel?) {
  const hooks = require("../utils/starWarsMinigameHooks") as typeof import("../utils/starWarsMinigameHooks");
  if (!hooks.shouldUseStarWarsTheme?.(cfg) && !cfg?.starWarsEventLive) {
    return { ok: true, repaired: 0, reason: "sw_theme_off" };
  }
  if (!client?.user?.id || !channel?.messages?.fetch || !cfg) return { ok: false, repaired: 0 };
  const botId = String(client.user.id);
  const guild = channel.guild;
  if (!guild?.id) return { ok: false, repaired: 0 };

  const lookbackMs = 90 * 60 * 1000;
  const minTs = Date.now() - lookbackMs;
  const batch = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!batch?.size) return { ok: true, repaired: 0 };
  const sorted = [...batch.values()].sort(
    (a?, b?) => Number(a.createdTimestamp || 0) - Number(b.createdTimestamp || 0),
  );

  const { grantStarWarsQuizWinRewards } = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsQuizRewards") as typeof import("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsQuizRewards");
  const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
  const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
  const repairedKey = `minigameSwOrphanRepair.${guild.id}`;
  const already = (await getBotState(repairedKey, null).catch(() => null)) || {};
  const doneIds = new Set(Array.isArray(already?.ids) ? already.ids.map(String) : []);
  let repaired = 0;

  for (const msg of sorted) {
    if (!msg || String(msg.author?.id || "") !== botId) continue;
    const mid = String(msg.id || "");
    if (!mid || doneIds.has(mid)) continue;
    const ts = Number(msg.createdTimestamp || 0);
    if (!ts || ts < minTs) continue;
    const announceText = messagePlainTextBlob(msg);
    if (!/ha\s+vinto/i.test(announceText)) continue;
    /* pausa «2 di fila» e tetto giornaliero: si cancellano da soli, ma se il processo muore prima restano in chat */
    if (textLooksLikeIncidentalWinMention(announceText)) {
      doneIds.add(mid);
      continue;
    }
    if (messageHasStarWarsEventRewardExtras(msg)) {
      doneIds.add(mid);
      continue;
    }
    const uid = /<@!?(\d{15,22})>/.exec(announceText)?.[1] || "";
    if (!uid) continue;
    /* firma orphan incompleto: react di vittoria del bot sulla risposta */
    let orphanAnswer = false;
    for (const a of sorted) {
      if (!a || String(a.author?.id || "") !== uid || a.author?.bot) continue;
      const ats = Number(a.createdTimestamp || 0);
      if (!ats || ats > ts || ts - ats > 8 * 60 * 1000) continue;
      if (await messageHasRecoverableWinReaction(a, botId)) {
        orphanAnswer = true;
        break;
      }
    }
    /* oppure follow-up già presente */
    const followUpDone = sorted.some((w?) => {
      if (!w || String(w.author?.id || "") !== botId) return false;
      const wts = Number(w.createdTimestamp || 0);
      if (wts <= ts || wts > ts + 10 * 60 * 1000) return false;
      if (!messageHasStarWarsEventRewardExtras(w)) return false;
      const text = messagePlainTextBlob(w);
      return text.includes(uid) || text.includes(`<@${uid}>`);
    });
    if (followUpDone) {
      doneIds.add(mid);
      continue;
    }
    /* senza react ancora in cache: ripara comunque le vittorie recenti incomplete (idempotente via bot state) */
    if (!orphanAnswer && Date.now() - ts > 3 * 60 * 60 * 1000) continue;

    try {
      const sw = await grantStarWarsQuizWinRewards(client, {
        guildId: guild.id,
        userId: uid,
        cfg,
      });
      if (!sw?.ok) {
        console.log(`[MINIGAMES] riparazione premi SW saltata: user=${uid} err=${sw?.error || "fail"}`);
        continue;
      }
      const bits = [];
      if (sw.exp > 0) bits.push(`${E.VC_EXP} **+${Number(sw.exp).toLocaleString("it-IT")}** exp evento`);
      if (sw.credits > 0) bits.push(`${E.VC_crediti} **+${Number(sw.credits).toLocaleString("it-IT")}** crediti evento`);
      if (sw.sideCredits > 0 || sw.bankCredits > 0) {
        bits.push(
          `${E.VC_crediti} **+${Number(sw.sideCredits || 0)}** personali · **+${Number(sw.bankCredits || 0)}** banca fazione`,
        );
      }
      if (sw.crateId && sw.crateQty > 0) {
        bits.push(`**+${sw.crateQty} Cassa Alpha** (${sw.quizCorrectTotal}ª vittoria)`);
      } else if (sw.untilNextCrate > 0) {
        bits.push(`Cassa Alpha tra **${sw.untilNextCrate}** vittorie`);
      }
      await channel
        .send({
          content: `<@${uid}> 🌌 **Premi evento** recuperati dopo il riavvio${bits.length ? ` · ${bits.join(" · ")}` : ""}`,
          allowedMentions: { users: [uid] },
        })
        .catch(() => null);
      doneIds.add(mid);
      repaired += 1;
      console.log(
        `[MINIGAMES] premi SW recuperati su vittoria incompleta: user=${uid} credits=${sw.credits || 0} crate=${sw.crateId || "-"}`,
      );
    } catch (err) {
      warnMinigame(err);
    }
  }
  if (doneIds.size) {
    await setBotState(repairedKey, { ids: [...doneIds].slice(-80), at: new Date().toISOString() }).catch(() => null);
  }
  return { ok: true, repaired };
}

export = { awardGeonosianTeammates,
  catchUpMemoryEmojiWinFromHistory,
  catchUpTextMinigameWinFromHistory,
  tryAwardMissedMinigameWinFromHistory,
  recoverOrphanedMinigameWinsAfterRestart,
  repairMissingStarWarsEventRewardsAfterRestart,
  handleMinigameWin,
};
