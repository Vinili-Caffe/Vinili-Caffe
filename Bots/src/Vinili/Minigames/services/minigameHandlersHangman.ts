/** Minigiochi: risposte all'impiccato (errori personali per utente). */
const { normalizeCountryName, buildHangmanBoardAttachment } = require("./minigameImages") as typeof import("./minigameImages");
const { buildHangmanEmbed } = require("./minigameEmbeds") as typeof import("./minigameEmbeds");
const { normalizeCharForGuess, maskHangmanWord } = require("./minigameText") as typeof import("./minigameText");
const { MINIGAME_CORRECT_FALLBACK_EMOJI, reactMinigameWrongEmoji, editMinigameRoundImage } = require("./minigameDiscord") as typeof import("./minigameDiscord");
const { saveActiveGame, shouldRevealHangmanSolutionOnBoard, updateHangmanBoardMessage, handleMinigameWin } = require("./minigameRound") as typeof import("./minigameRound");
const { isNearTextGuess, isHangmanFullWordMatch } = require("./minigameGuessMatchers") as typeof import("./minigameGuessMatchers");
const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");

function hangmanRemainingMs(game?) {
  const raw = game?.endsAt;
  const ends = raw instanceof Date ? raw.getTime() : Number(raw);
  if (!Number.isFinite(ends) || ends <= 0) return 60_000;
  return Math.max(1_000, ends - Date.now());
}

async function handleHangmanMessage(message?, client?, cfg?, game?, content?, contentForGuess?) {
  if (game.type === "hangman") {
    if (game._claiming) return true;
    let maxMisses = Math.max(3, Number(game.maxMisses || 5));
    if (maxMisses === 10) maxMisses = 5;
    game.maxMisses = maxMisses;
    const normalized = normalizeCountryName(contentForGuess);
    if (!normalized) return false;
    const guessParts = normalized.split(" ").filter(Boolean);
    if (guessParts.length !== 1) return false;
    const guessText = guessParts[0];
    const wordNorm = normalizeCountryName(String(game.word || ""));
    const userId = String(message.author?.id || "");
    if (!userId) return false;

    if (isHangmanFullWordMatch(guessText, wordNorm)) {
      if (shouldRevealHangmanSolutionOnBoard(cfg, game, message.channelId || message.channel?.id)) {
        const fullWordShown = String(game.word || "").split("").join(" ");
        await updateHangmanBoardMessage(message, game, fullWordShown);
      }
      await handleMinigameWin(message, game, cfg);
      return true;
    }

    const userMisses = game.userMisses && typeof game.userMisses === "object" ? game.userMisses : {};
    game.userMisses = userMisses;
    const currentUserMisses = Number(userMisses[userId] || 0);
    if (currentUserMisses >= maxMisses) {
      await reactMinigameWrongEmoji(message, game);
      return true;
    }

    if (
      guessText.length > 1 &&
      isNearTextGuess(guessText, [game.word], {
        maxDistance: 2,
        maxRatio: 0.28,
        minGuessLength: 4,
      })
    ) {
      await message.react(E.VC_Flame).catch(() => { });
      return true;
    }

    const guessed = new Set(
      (Array.isArray(game.guessedLetters) ? game.guessedLetters : [])
        .map((ch?) => normalizeCharForGuess(ch))
        .filter((ch?) => /^[a-z0-9]$/.test(ch)),
    );
    let guessHandled = false;
    if (guessText.length === 1 && /^[a-z0-9]$/.test(guessText)) {
      const letter = guessText;
      guessHandled = true;
      if (guessed.has(letter)) {
        await message.delete().catch(() => {});
        return true;
      }
      guessed.add(letter);
      game.guessedLetters = Array.from(guessed.values());
      const isCorrectLetter = wordNorm && wordNorm.includes(letter);
      if (!isCorrectLetter) {
        /* Solo vite personali: la lettera sbagliata aggiorna anche il disegno condiviso. */
        userMisses[userId] = currentUserMisses + 1;
        game.misses = Number(game.misses || 0) + 1;
        await reactMinigameWrongEmoji(message, game);
      } else {
        await message.react(MINIGAME_CORRECT_FALLBACK_EMOJI).catch(() => { });
      }
    } else if (guessText.length > 1) {
      /* Parola sbagliata: brucia solo le vite di questo utente. */
      guessHandled = true;
      userMisses[userId] = currentUserMisses + 1;
      await reactMinigameWrongEmoji(message, game);
    }
    if (!guessHandled) return false;

    const solved = wordNorm && wordNorm.split("").every((ch?) => guessed.has(normalizeCharForGuess(ch)));
    if (solved) {
      if (shouldRevealHangmanSolutionOnBoard(cfg, game, message.channelId || message.channel?.id)) {
        const fullWordShown = String(game.word || "").split("").join(" ");
        await updateHangmanBoardMessage(message, game, fullWordShown);
      }
      await handleMinigameWin(message, game, cfg);
      return true;
    }

    /* Niente sconfitta globale: chi esaurisce i propri errori resta fuori, gli altri continuano. */

    await saveActiveGame(client, cfg, {
      type: "hangman",
      target: JSON.stringify({
        word: game.word,
        guessedLetters: game.guessedLetters,
        misses: Number(game.misses || 0),
        maxMisses: Number(game.maxMisses || 5),
        userMisses: game.userMisses && typeof game.userMisses === "object" ? game.userMisses : {},
      }),
      rewardExp: Number(game.rewardExp || 0),
      startedAt: new Date(game.startedAt || Date.now()),
      endsAt: new Date(game.endsAt || Date.now()),
      gameMessageId: game.gameMessageId || null,
    });

    const maskedWord = maskHangmanWord(game.word, guessed);
    const hangmanUpdateAttachment = await buildHangmanBoardAttachment(
      game,
      [maskedWord, `Max ${Math.max(3, Number(game.maxMisses || 5))} errori a testa`],
      client,
      "",
    );
    /* Non sovrascrivere description: buildHangmanEmbed già ha exp + minuti (in minuti, non ms). */
    const hangmanUpdateEmbed = buildHangmanEmbed(game.rewardExp, hangmanRemainingMs(game));
    if (hangmanUpdateAttachment) {
      hangmanUpdateEmbed.setImage(`attachment://${hangmanUpdateAttachment.name}`);
    }
    const channel = message.channel;
    const gameMsg = game.gameMessageId && channel ? await channel.messages.fetch(game.gameMessageId).catch(() => null) : null;
    if (gameMsg) {
      await editMinigameRoundImage(gameMsg, {
        attachment: hangmanUpdateAttachment,
        embed: hangmanUpdateEmbed,
      });
    }
    return true;
  }
  return null;
}

export = { handleHangmanMessage };
