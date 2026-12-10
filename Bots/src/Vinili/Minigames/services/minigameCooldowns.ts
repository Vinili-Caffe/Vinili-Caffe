/**
 * Minigiochi: freni contro lo spam di risposte.
 * - Risposta sbagliata → per qualche secondo quella persona non può riprovare (vale per tutti i minigiochi,
 *   normali e speciali; vero/falso e quiz a più opzioni 5 s come il quiz patente, gli altri 3 s).
 * - Impiccato e indovina il numero: modalità lenta di Discord (5 s) sul canale finché la partita è aperta;
 *   a fine partita si rimette com'era (salvato su Mongo, quindi anche dopo un riavvio).
 */
const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");

const WRONG_COOLDOWN_MS = 3000;
const WRONG_COOLDOWN_CHOICE_MS = 5000;
const SLOWMODE_SECONDS = 5;
const SLOWMODE_TYPES = new Set(["hangman", "guessNumber"]);
const SLOWMODE_KEY = (channelId: string) => `minigameSlowmodePrev.${channelId}`;

const wrongUntil = new Map<string, number>();
/** Impiccato / indovina il numero: ultima risposta contata per persona (la modalità lenta di Discord
 *  non vale per chi ha permessi alti, quindi la fa rispettare anche il bot). */
const lastSlowAnswer = new Map<string, number>();

function cooldownKey(message?) {
  const ch = String(message?.channelId || "");
  const uid = String(message?.author?.id || "");
  return ch && uid ? `${ch}:${uid}` : "";
}

/** Vero/falso o quiz a opzioni (patente multipla, Star Wars MC, emoji mancante, …). */
function isChoiceQuizGame(game?) {
  if (!game) return false;
  if (typeof game.answer === "boolean") return true;
  if (String(game.questionType || "") === "multiple") return true;
  if (String(game.kind || "") === "mc") return true;
  if (String(game.type || "") === "halloweenMissingEmoji") return true;
  const opts = Array.isArray(game.options) ? game.options : Array.isArray(game.choices) ? game.choices : null;
  return Boolean(opts && opts.length >= 2 && Number.isFinite(game.correctIndex));
}

/** Dopo una risposta sbagliata: blocca per qualche secondo i nuovi tentativi di quella persona. */
function markMinigameWrongAnswer(message?, game?) {
  const key = cooldownKey(message);
  if (!key) return;
  let g = game;
  if (!g) {
    try {
      const { activeGames } = require("./minigameState") as typeof import("./minigameState");
      g = activeGames.get(String(message.channelId || ""));
    } catch (_) {}
  }
  const ms = isChoiceQuizGame(g) ? WRONG_COOLDOWN_CHOICE_MS : WRONG_COOLDOWN_MS;
  wrongUntil.set(key, Date.now() + ms);
  if (wrongUntil.size > 2000) {
    const now = Date.now();
    for (const [k, until] of wrongUntil) if (until <= now) wrongUntil.delete(k);
  }
}

/** Millisecondi di attesa rimasti dopo l'ultima risposta sbagliata (0 = può rispondere). */
function minigameWrongCooldownLeft(message?) {
  const key = cooldownKey(message);
  if (!key) return 0;
  const left = Number(wrongUntil.get(key) || 0) - Date.now();
  if (left <= 0) {
    wrongUntil.delete(key);
    return 0;
  }
  return left;
}

/** true = risposta da ignorare (meno di 5 s dalla precedente della stessa persona, a impiccato / numero). */
function isMinigameSlowAnswerBlocked(message?, game?) {
  if (!SLOWMODE_TYPES.has(String(game?.type || ""))) return false;
  const key = cooldownKey(message);
  if (!key) return false;
  const now = Date.now();
  const last = Number(lastSlowAnswer.get(key) || 0);
  if (last && now - last < SLOWMODE_SECONDS * 1000) return true;
  lastSlowAnswer.set(key, now);
  if (lastSlowAnswer.size > 2000) {
    for (const [k, t] of lastSlowAnswer) if (now - t > 60_000) lastSlowAnswer.delete(k);
  }
  return false;
}

/** Messaggio da togliere senza lasciare tracce: cancellato e nascosto anche a +snipe. */
async function deleteMinigameMessageQuietly(message?) {
  if (!message) return;
  try {
    const { suppressMinigameSnipe } = require("./minigameSnipe") as typeof import("./minigameSnipe");
    suppressMinigameSnipe(message.client, String(message.channelId || ""), String(message.id || ""));
  } catch (_) {}
  await message.delete?.().catch(() => null);
  try {
    const { suppressMinigameSnipe } = require("./minigameSnipe") as typeof import("./minigameSnipe");
    suppressMinigameSnipe(message.client, String(message.channelId || ""), String(message.id || ""));
  } catch (_) {}
}

/** Inizio di una partita a impiccato / indovina il numero: modalità lenta sul canale. */
async function applyMinigameSlowmode(channel?, type?) {
  if (!SLOWMODE_TYPES.has(String(type || ""))) return;
  if (!channel?.id || typeof channel.setRateLimitPerUser !== "function") return;
  try {
    const key = SLOWMODE_KEY(String(channel.id));
    const saved = await getBotState(key, null);
    const current = Number(channel.rateLimitPerUser || 0);
    if (saved == null) await setBotState(key, { prev: current, at: new Date().toISOString() });
    if (current !== SLOWMODE_SECONDS) {
      await channel.setRateLimitPerUser(SLOWMODE_SECONDS, "Minigioco: 5 secondi tra un messaggio e l'altro");
    }
  } catch (err) {
    global.logger?.warn?.("[MINIGAMES] modalità lenta non attivata:", err?.message || err);
  }
}

/** Fine partita (o riavvio senza partita aperta): rimette la modalità lenta com'era prima. */
async function releaseMinigameSlowmode(client?, channelId?) {
  const id = String(channelId || "").trim();
  if (!id) return;
  try {
    const key = SLOWMODE_KEY(id);
    const saved = await getBotState(key, null);
    if (saved == null) return;
    const channel = client?.channels?.cache?.get(id) || (await client?.channels?.fetch?.(id).catch(() => null));
    const prev = Math.max(0, Number(saved?.prev || 0));
    if (channel && typeof channel.setRateLimitPerUser === "function" && Number(channel.rateLimitPerUser || 0) !== prev) {
      await channel.setRateLimitPerUser(prev, "Minigioco finito: modalità lenta come prima");
    }
    await setBotState(key, null);
  } catch (err) {
    global.logger?.warn?.("[MINIGAMES] modalità lenta non tolta:", err?.message || err);
  }
}

export = {
  markMinigameWrongAnswer,
  minigameWrongCooldownLeft,
  isMinigameSlowAnswerBlocked,
  deleteMinigameMessageQuietly,
  applyMinigameSlowmode,
  releaseMinigameSlowmode,
  SLOWMODE_TYPES,
};
