/** Minigiochi: avvio del ripristino e smistamento per tipo. */
const { minigameStateFindOneLean } = require("../../../shared/botState/domainStatesStore") as typeof import("../../../shared/botState/domainStatesStore");
const { getChannelCached } = require("./minigameUtils") as typeof import("./minigameUtils");
const { clearActiveGame } = require("./minigameState") as typeof import("./minigameState");
const { resolveMinigameGuildIdAsync, closeExpiredMinigameState } = require("./minigameRound") as typeof import("./minigameRound");
const { getConfig, loadRotationState } = require("./minigameConfig") as typeof import("./minigameConfig");
const guess = require("./minigameRestoreGuess") as typeof import("./minigameRestoreGuess");
const quiz = require("./minigameRestoreQuiz") as typeof import("./minigameRestoreQuiz");
const find = require("./minigameRestoreFind") as typeof import("./minigameRestoreFind");

/** Dopo il ripristino: le risposte scritte mentre il bot era spento (o prima che la partita fosse
 * ripristinata) venivano ignorate. Si rileggono in ordine i messaggi arrivati dopo l'inizio della partita
 * a cui il bot non ha ancora reagito, finché la partita resta aperta. */
async function replayAnswersAfterRestore(client?, cfg?, channel?, state?) {
  try {
    if (!channel?.messages?.fetch) return 0;
    const { handleMinigameMessage } = require("./minigameHandlersMessage") as typeof import("./minigameHandlersMessage");
    const startedAt = new Date(state?.startedAt || 0).getTime() || 0;
    const after = String(state?.gameMessageId || state?.messageId || "").trim() || undefined;
    const batch = await channel.messages.fetch({ limit: 100, ...(after ? { after } : {}) }).catch(() => null);
    if (!batch?.size) return 0;
    const botId = String(client?.user?.id || "");
    const msgs = [...batch.values()]
      .filter((m) => !m.author?.bot && m.createdTimestamp >= startedAt)
      .filter((m) => !m.reactions?.cache?.some?.((r) => r.me))
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    let n = 0;
    for (const m of msgs) {
      const { activeGames } = require("./minigameState") as typeof import("./minigameState");
      if (!activeGames.has(String(cfg.channelId))) break;
      await handleMinigameMessage(m, client).catch(() => false);
      n += 1;
    }
    if (n) console.log(`[MINIGAMES] dopo il riavvio rilette ${n} risposte (bot ${botId})`);
    return n;
  } catch (err) {
    console.log("[MINIGAMES] rilettura risposte dopo il riavvio:", err?.message || err);
    return 0;
  }
}

async function restoreActiveGames(client?) {
  const empty = { restored: false, needsCatchUp: false };
  const cfg = getConfig(client);
  if (!cfg?.enabled || !cfg.channelId) return empty;
  let channel = await getChannelCached(client, cfg.channelId);
  let guildId = channel?.guild?.id || null;
  if (!guildId) guildId = await resolveMinigameGuildIdAsync(cfg, client);
  if (!guildId) return empty;
  if (!channel) channel = await getChannelCached(client, cfg.channelId);
  await loadRotationState(client, { ...cfg, guildId }, guildId);
  const restoreCfg = { ...cfg, guildId };
  const state = await minigameStateFindOneLean({ guildId, channelId: cfg.channelId, }).catch(() => null);
  if (!state) return empty;
  const now = Date.now();
  const endsAt = new Date(state.endsAt).getTime();
  if (endsAt <= now) {
    if (channel) await closeExpiredMinigameState(client, restoreCfg, channel, state);
    else await clearActiveGame(client, restoreCfg);
    return { restored: false, needsCatchUp: true };
  }
  if (!channel?.guild) return { restored: false, needsCatchUp: true };
  const remainingMs = endsAt - now;
  if (await guess.restoreGuessGames(client, cfg, channel, state, remainingMs, endsAt)) {
    await replayAnswersAfterRestore(client, cfg, channel, state);
    return { restored: true, needsCatchUp: false };
  }
  if (await quiz.restoreQuizGames(client, cfg, channel, restoreCfg, state, remainingMs, endsAt)) {
    await replayAnswersAfterRestore(client, cfg, channel, state);
    return { restored: true, needsCatchUp: false };
  }
  if (await find.restoreFindGames(client, cfg, channel, state, remainingMs, endsAt)) {
    await replayAnswersAfterRestore(client, cfg, channel, state);
    return { restored: true, needsCatchUp: false };
  }
  /* restore fallito: togli bottoni morti dal messaggio di gioco persistito */
  try {
    const mid = String(state.gameMessageId || state.messageId || "").trim();
    if (mid && channel?.messages?.fetch) {
      const { stripMinigameGameMessage } = require("./minigameDiscord") as typeof import("./minigameDiscord");
      await stripMinigameGameMessage(channel, { gameMessageId: mid }).catch(() => false);
    }
  } catch (_) {}
  return { restored: false, needsCatchUp: true };
}

export = { restoreActiveGames };
