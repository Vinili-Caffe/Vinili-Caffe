/** Flash + nascondi: toglie dalla chat le card con testo/emoji copiabile dopo pochi secondi. */
const { EmbedBuilder } = require("discord.js") as typeof import("discord.js");
const { TENANT_EMBED_COLOR } = require("../../../MultiGuild/utils/tenantEmbedBranding") as typeof import("../../../MultiGuild/utils/tenantEmbedBranding");
const { E } = require("../../../shared/emojis/emojiCatalog") as typeof import("../../../shared/emojis/emojiCatalog");
const { formatItalianMinutesBold } = require("../../../shared/utils/italianDurationLabels") as typeof import("../../../shared/utils/italianDurationLabels");
const {
  minigameStateFindOneLean,
  minigameStateFindOneAndUpdate,
} = require("../../../shared/botState/domainStatesStore") as typeof import("../../../shared/botState/domainStatesStore");
const { activeGames } = require("./minigameState") as typeof import("./minigameState");
const { getChannelCached } = require("./minigameUtils") as typeof import("./minigameUtils");
const { sendMinigameMessage } = require("./minigameDiscord") as typeof import("./minigameDiscord");
const { suppressMinigameSnipe } = require("./minigameSnipe") as typeof import("./minigameSnipe");
const { minigameTypeLabel } = require("./minigameClassicDrafts") as typeof import("./minigameClassicDrafts");
const { resolveMinigameGuildIdAsync } = require("./minigameRoundStart") as typeof import("./minigameRoundStart");

const DEFAULT_PROMPT_FLASH_MS = 6000;
const MIN_PROMPT_FLASH_MS = 3000;

/** Tipi con prompt testuale/emoji in card (non foto-indizio / hangman / findBot / memory). */
const PROMPT_FLASH_TYPES = new Set([
  "fastType",
  "guessEmoji",
  "guessWord",
  "mathExpression",
  "italianGK",
  "halloweenQuiz",
  "starWarsQuiz",
  "completeVerse",
  "quoteFilm",
  "completeProverb",
  "synonymAntonym",
  "drivingQuiz",
  "guessRegionCapital",
  "guessReverseCapital",
  "guessNumber",
  "starWarsGuessPlanet",
]);

function isPromptFlashType(type?) {
  return PROMPT_FLASH_TYPES.has(String(type || "").trim());
}

function getPromptFlashMs(cfg?, type?) {
  const t = String(type || "").trim();
  const typeCfg = t && cfg && typeof cfg[t] === "object" ? cfg[t] : null;
  const raw = Number(typeCfg?.promptFlashMs ?? cfg?.promptFlashMs ?? DEFAULT_PROMPT_FLASH_MS);
  if (!Number.isFinite(raw)) return DEFAULT_PROMPT_FLASH_MS;
  return Math.max(MIN_PROMPT_FLASH_MS, Math.floor(raw));
}

function flashFieldsFromGame(game?) {
  return {
    acceptsAt: Number(game?.acceptsAt || 0) || 0,
    flashMessageId: game?.flashMessageId || null,
    promptFlashMs: Number(game?.promptFlashMs || 0) || 0,
    flashHidden: Boolean(game?.flashHidden),
  };
}

function extractFlashFromTargetRaw(rawTarget?) {
  if (rawTarget == null) return {};
  try {
    const parsed = typeof rawTarget === "object" ? rawTarget : JSON.parse(String(rawTarget));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return {
      acceptsAt: Number(parsed.acceptsAt || 0) || 0,
      flashMessageId: parsed.flashMessageId || null,
      promptFlashMs: Number(parsed.promptFlashMs || 0) || 0,
      flashHidden: Boolean(parsed.flashHidden),
    };
  } catch {
    return {};
  }
}

/** Se il target era uno scalare (numero/parola), lo avvolge in oggetto preservando il valore. */
function mergeFlashIntoTargetRaw(rawTarget?, flashFields?) {
  const fields = flashFields && typeof flashFields === "object" ? flashFields : {};
  if (rawTarget != null && typeof rawTarget === "object" && !Array.isArray(rawTarget)) {
    return JSON.stringify({ ...rawTarget, ...fields });
  }
  const raw = rawTarget == null ? "" : String(rawTarget);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return JSON.stringify({ ...parsed, ...fields });
    }
  } catch {
    /* scalare */
  }
  const trimmed = raw.trim();
  const asNum = Number(trimmed);
  if (trimmed !== "" && Number.isFinite(asNum) && String(asNum) === trimmed) {
    return JSON.stringify({ number: asNum, ...fields });
  }
  return JSON.stringify({ word: trimmed, ...fields });
}

/** Ripristino guessNumber: supporta target scalare legacy e JSON con `number`. */
function resolveGuessNumberTargetFromState(state?) {
  const raw = state?.target;
  if (raw != null && typeof raw === "object" && !Array.isArray(raw) && raw.number != null) {
    return Number(raw.number);
  }
  const s = raw == null ? "" : String(raw);
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && parsed.number != null) return Number(parsed.number);
  } catch {
    /* legacy */
  }
  return Number(s);
}

/** Ripristino guessWord: supporta target scalare legacy e JSON con `word`. */
function resolveGuessWordTargetFromState(state?) {
  const raw = state?.target;
  if (raw != null && typeof raw === "object" && !Array.isArray(raw) && raw.word != null) {
    return String(raw.word || "").toLowerCase();
  }
  const s = raw == null ? "" : String(raw);
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && parsed.word != null) {
      return String(parsed.word || "").toLowerCase();
    }
  } catch {
    /* legacy */
  }
  return s.toLowerCase();
}

function buildPromptFlashRecallEmbed(game?, remainingMs?) {
  const titleBase = minigameTypeLabel(game?.type) || "Minigioco";
  const remaining = Math.max(1000, Number(remainingMs) || 60000);
  const minutes = Math.max(1, Math.round(remaining / 60000));
  const exp = Math.max(0, Math.floor(Number(game?.rewardExp) || 0));
  const lead =
    exp > 0
      ? `${E.VC_EXP} **Rispondi a memoria** per ottenere **${exp} exp**. La domanda non è più in chat.`
      : `${E.VC_EXP} **Rispondi a memoria**. La domanda non è più in chat.`;
  return new EmbedBuilder()
    .setColor(TENANT_EMBED_COLOR)
    .setTitle(`${titleBase} ${E.VC_Exclamation}`)
    .setDescription(
      [
        lead,
        `> ${E.VC_pixeltime} Hai ${formatItalianMinutesBold(minutes)} per rispondere!`,
        `> ${E.VC_Winner} Guarda le tue statistiche dei minigiochi nel [tuo profilo](https://www.viniliecaffe.it/profilo/).`,
      ].join("\n"),
    );
}

async function resolveGuildIdForFlash(client?, cfg?) {
  let guildId = String(cfg?.guildId || "").trim() || null;
  if (!guildId) guildId = await resolveMinigameGuildIdAsync(cfg, client);
  if (!guildId && cfg?.channelId) {
    const ch = await getChannelCached(client, cfg.channelId);
    guildId = ch?.guild?.id || null;
  }
  return guildId;
}

async function persistPromptFlashFields(client?, cfg?, game?) {
  const channelId = String(cfg?.channelId || "").trim();
  if (!client || !channelId || !game) return;
  const guildId = await resolveGuildIdForFlash(client, cfg);
  if (!guildId) return;
  const doc = await minigameStateFindOneLean({ guildId, channelId }).catch(() => null);
  if (!doc) return;
  const nextTarget = mergeFlashIntoTargetRaw(doc.target, flashFieldsFromGame(game));
  await minigameStateFindOneAndUpdate(
    { guildId, channelId },
    {
      $set: {
        target: nextTarget,
        gameMessageId: game.gameMessageId || doc.gameMessageId || null,
      },
    },
  ).catch(() => null);
}

function clearPromptFlashTimeout(game?) {
  if (!game?.flashTimeout) return;
  try {
    clearTimeout(game.flashTimeout);
  } catch (_) {}
  game.flashTimeout = null;
}

async function hidePromptFlashAndOpenAnswers(client?, cfg?, channel?, channelId?) {
  const chId = String(channelId || cfg?.channelId || channel?.id || "").trim();
  const game = activeGames.get(chId);
  if (!game || !isPromptFlashType(game.type)) return;
  if (game.flashHidden) {
    game.acceptsAt = Math.min(Number(game.acceptsAt) || Date.now(), Date.now());
    return;
  }
  game.flashHidden = true;
  clearPromptFlashTimeout(game);

  const flashId = String(game.flashMessageId || game.gameMessageId || "").trim();
  if (flashId) suppressMinigameSnipe(client, chId, flashId);

  let ch = channel;
  if (!ch?.messages?.fetch) ch = await getChannelCached(client, chId);
  if (ch && flashId) {
    const msg = await ch.messages.fetch(flashId).catch(() => null);
    if (msg) await msg.delete().catch(() => {});
  }
  if (flashId) suppressMinigameSnipe(client, chId, flashId);
  game.flashMessageId = null;

  const remainingMs = Math.max(1000, Number(game.endsAt || 0) - Date.now());
  let recall = null;
  if (ch) {
    recall = await sendMinigameMessage(ch, {
      embeds: [buildPromptFlashRecallEmbed(game, remainingMs)],
    }).catch(() => null);
  }
  if (recall?.id) {
    game.gameMessageId = recall.id;
    game.promptMessageId = recall.id;
  }
  game.acceptsAt = Date.now();
  await persistPromptFlashFields(client, { ...cfg, channelId: chId }, game);
}

function schedulePromptFlashHide(client?, cfg?, channel?, channelId?, delayMs?) {
  const chId = String(channelId || cfg?.channelId || "").trim();
  const game = activeGames.get(chId);
  if (!game || !isPromptFlashType(game.type)) return;
  clearPromptFlashTimeout(game);
  const wait = Math.max(0, Number(delayMs) || 0);
  const t = setTimeout(() => {
    void hidePromptFlashAndOpenAnswers(client, cfg, channel, chId).catch(() => {});
  }, wait);
  t.unref?.();
  game.flashTimeout = t;
}

/**
 * Dopo start + save: blocca le risposte per displayMs, poi cancella la card e apre le risposte.
 */
async function armPromptFlash(client?, cfg?, channel?, game?) {
  if (!game || !isPromptFlashType(game.type)) return;
  const channelId = String(cfg?.channelId || channel?.id || "").trim();
  if (!channelId) return;
  const flashId = String(game.gameMessageId || game.flashMessageId || "").trim();
  if (!flashId) {
    game.acceptsAt = Date.now();
    game.flashHidden = true;
    return;
  }

  const displayMs = getPromptFlashMs(cfg, game.type);
  const now = Date.now();
  game.promptFlashMs = displayMs;
  game.flashMessageId = flashId;
  game.flashHidden = false;
  game.acceptsAt = now + displayMs;
  if (flashId) suppressMinigameSnipe(client, channelId, flashId);

  await persistPromptFlashFields(client, { ...cfg, channelId }, game);
  schedulePromptFlashHide(client, cfg, channel, channelId, displayMs);
}

/** Dopo ripristino da DB: riprogramma il flash o nasconde subito se scaduto. */
async function remountPromptFlashFromState(client?, cfg?, channel?, game?, state?) {
  if (!game || !isPromptFlashType(game.type)) return;
  const channelId = String(cfg?.channelId || channel?.id || "").trim();
  if (!channelId) return;

  const fromTarget = extractFlashFromTargetRaw(state?.target);
  /* round avviati prima del flash: niente meta → non cancellare la card in chat */
  const hasFlashMeta = Boolean(
    fromTarget.acceptsAt ||
      fromTarget.flashMessageId ||
      fromTarget.flashHidden ||
      fromTarget.promptFlashMs ||
      game.acceptsAt ||
      game.flashMessageId ||
      game.flashHidden ||
      game.promptFlashMs,
  );
  if (!hasFlashMeta) {
    game.acceptsAt = Date.now();
    game.flashHidden = true;
    return;
  }

  const acceptsAt = Number(fromTarget.acceptsAt || game.acceptsAt || 0) || 0;
  const flashHidden = Boolean(fromTarget.flashHidden || game.flashHidden);
  const flashMessageId =
    String(fromTarget.flashMessageId || game.flashMessageId || "").trim() ||
    (!flashHidden ? String(game.gameMessageId || state?.gameMessageId || "").trim() : "") ||
    null;
  const promptFlashMs =
    Number(fromTarget.promptFlashMs || game.promptFlashMs || 0) || getPromptFlashMs(cfg, game.type);

  game.acceptsAt = acceptsAt || Date.now();
  game.flashMessageId = flashMessageId;
  game.flashHidden = flashHidden;
  game.promptFlashMs = promptFlashMs;
  if (flashMessageId) game.promptMessageId = game.promptMessageId || null;

  if (flashHidden) {
    game.acceptsAt = Math.min(Number(game.acceptsAt) || Date.now(), Date.now());
    return;
  }

  const now = Date.now();
  if (acceptsAt > now) {
    if (flashMessageId) suppressMinigameSnipe(client, channelId, flashMessageId);
    schedulePromptFlashHide(client, cfg, channel, channelId, acceptsAt - now);
    return;
  }

  /* flash scaduto ma messaggio ancora in chat → hide immediato */
  await hidePromptFlashAndOpenAnswers(client, cfg, channel, channelId);
}

/** Hook post-start: arma solo se il tipo è in scope. */
async function armPromptFlashAfterStart(client?, cfg?, channel?, channelId?) {
  const chId = String(channelId || cfg?.channelId || "").trim();
  const game = activeGames.get(chId);
  if (!game) return;
  await armPromptFlash(client, { ...cfg, channelId: chId }, channel, game);
}

export = {
  PROMPT_FLASH_TYPES,
  isPromptFlashType,
  getPromptFlashMs,
  armPromptFlash,
  armPromptFlashAfterStart,
  remountPromptFlashFromState,
  hidePromptFlashAndOpenAnswers,
  resolveGuessNumberTargetFromState,
  resolveGuessWordTargetFromState,
  extractFlashFromTargetRaw,
  clearPromptFlashTimeout,
};
