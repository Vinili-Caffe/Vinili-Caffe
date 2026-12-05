/**
 * Minigiochi: limiti alle vittorie, perché non vinca sempre la stessa persona.
 * - Pausa: chi vince 2 partite di fila salta la partita dopo (può scrivere, ma non può vincerla).
 * - Tetto: al massimo 10 vittorie al giorno (giorno italiano), poi si riprende il giorno dopo.
 * Salvato su Mongo (BotState), quindi vale anche dopo un riavvio.
 */
const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");

const STREAK_FOR_PAUSE = 2;
const DAILY_CAP = 10;
const STREAK_KEY = (guildId: string) => `minigameWinStreak.${guildId}`;
const DAY_KEY = (guildId: string, day: string) => `minigameWinsDay.${guildId}.${day}`;

function romeDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

type StreakState = { lastWinnerId?: string; streak?: number; pausedUserId?: string; pauseUntilClosed?: number; closed?: number };

async function readStreak(guildId: string): Promise<StreakState> {
  return ((await getBotState(STREAK_KEY(guildId), null).catch(() => null)) as StreakState) || {};
}

/** Fine di una partita (vinta o scaduta): serve a contare quando finisce la pausa. */
async function noteMinigameRoundClosed(guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return;
  const st = await readStreak(gid);
  await setBotState(STREAK_KEY(gid), { ...st, closed: Number(st.closed || 0) + 1 }).catch(() => null);
}

/** Motivo per cui questa persona ora non può vincere, oppure null. */
async function minigameWinBlockReason(guildId?, userId?): Promise<string | null> {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return null;
  const st = await readStreak(gid);
  if (st.pausedUserId === uid && Number(st.closed || 0) < Number(st.pauseUntilClosed || 0)) {
    return `hai vinto ${STREAK_FOR_PAUSE} partite di fila: questa la lasci agli altri, dalla prossima puoi tornare a vincere!`;
  }
  const day = (await getBotState(DAY_KEY(gid, romeDay()), null).catch(() => null)) || {};
  if (Number(day?.[uid] || 0) >= DAILY_CAP) {
    return `oggi hai già vinto ${DAILY_CAP} minigiochi: per vincere ancora torna domani!`;
  }
  return null;
}

/** Vittoria registrata: aggiorna la serie di fila e il conto del giorno. */
async function recordMinigameWinForLimits(guildId?, userId?) {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return;
  const st = await readStreak(gid);
  const streak = st.lastWinnerId === uid ? Number(st.streak || 0) + 1 : 1;
  const next: StreakState = { ...st, lastWinnerId: uid, streak };
  if (streak >= STREAK_FOR_PAUSE) {
    /* questa partita si sta chiudendo (+1), la pausa copre la successiva (+2) */
    next.pausedUserId = uid;
    next.pauseUntilClosed = Number(st.closed || 0) + 2;
    next.streak = 0;
  }
  await setBotState(STREAK_KEY(gid), next).catch(() => null);
  const key = DAY_KEY(gid, romeDay());
  const day = (await getBotState(key, null).catch(() => null)) || {};
  await setBotState(key, { ...day, [uid]: Number(day?.[uid] || 0) + 1 }).catch(() => null);
}

/** Avviso breve in chat (si cancella da solo dopo qualche secondo). */
async function sendMinigameWinBlockedNotice(channel?, userId?, reason?) {
  if (!channel?.send || !userId || !reason) return;
  const msg = await channel
    .send({ content: `<@${userId}> ${reason}`, allowedMentions: { users: [String(userId)] } })
    .catch(() => null);
  if (msg) setTimeout(() => void msg.delete().catch(() => null), 8000).unref?.();
}

export = {
  minigameWinBlockReason,
  recordMinigameWinForLimits,
  noteMinigameRoundClosed,
  sendMinigameWinBlockedNotice,
};
