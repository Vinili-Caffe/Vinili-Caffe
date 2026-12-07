/**
 * Minigiochi: limiti alle vittorie, perché non vinca sempre la stessa persona.
 * - Pausa: chi vince 2 partite di fila salta la partita dopo (può scrivere, ma non può vincerla).
 * - Tetto: al massimo 10 vittorie al giorno (giorno italiano), poi si riprende il giorno dopo.
 * Salvato su Mongo (BotState), quindi vale anche dopo un riavvio.
 *
 * `closed` / campi pausa si aggiornano a campo (niente replace dell’intero value):
 * altrimenti recordWin e noteClose in parallelo si sovrascrivevano e la pausa restava appesa
 * (soprattutto dopo riavvii che non contavano il round abbandonato).
 */
const BotState = require("../../../shared/schemas/botState/botStateSchema") as typeof import("../../../shared/schemas/botState/botStateSchema");
const { isMongoReady } = require("../../../shared/db/mongoConnect") as typeof import("../../../shared/db/mongoConnect");

const STREAK_FOR_PAUSE = 2;
const DAILY_CAP = 10;
/** Se per un riavvio/race `closed` non avanza, la pausa scade da sola (≈ 2 slot da 15′). */
const PAUSE_MAX_AGE_MS = 45 * 60 * 1000;
const STREAK_KEY = (guildId: string) => `minigameWinStreak.${guildId}`;
const DAY_KEY = (guildId: string, day: string) => `minigameWinsDay.${guildId}.${day}`;

function romeDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

type StreakState = {
  lastWinnerId?: string;
  streak?: number;
  pausedUserId?: string;
  pauseUntilClosed?: number;
  closed?: number;
  pausedAt?: number;
};

async function readStreak(guildId: string): Promise<StreakState> {
  if (!isMongoReady()) return {};
  const doc = await BotState.findOne({ key: STREAK_KEY(guildId) }).lean().catch(() => null);
  return (doc?.value && typeof doc.value === "object" ? doc.value : {}) as StreakState;
}

async function patchStreak(guildId: string, $set: Record<string, any> = {}, $unset: Record<string, any> = {}, $inc: Record<string, any> = {}) {
  const gid = String(guildId || "").trim();
  if (!gid || !isMongoReady()) return null;
  const update: Record<string, any> = {};
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;
  if (Object.keys($inc).length) update.$inc = $inc;
  if (!Object.keys(update).length) return readStreak(gid);
  const doc = await BotState.findOneAndUpdate({ key: STREAK_KEY(gid) }, update, {
    upsert: true,
    new: true,
    setDefaultsOnInsert: true,
  })
    .lean()
    .catch(() => null);
  return (doc?.value && typeof doc.value === "object" ? doc.value : {}) as StreakState;
}

function pauseStillActive(st: StreakState, now = Date.now()) {
  const uid = String(st?.pausedUserId || "").trim();
  if (!uid) return false;
  const until = Number(st.pauseUntilClosed || 0);
  const closed = Number(st.closed || 0);
  if (Number.isFinite(until) && until > 0 && closed >= until) return false;
  const pausedAt = Number(st.pausedAt || 0);
  if (pausedAt > 0 && now - pausedAt >= PAUSE_MAX_AGE_MS) return false;
  /* legacy senza pauseUntilClosed: non tenere bloccato all’infinito */
  if (!Number.isFinite(until) || until <= 0) return false;
  return closed < until;
}

async function clearPauseFields(guildId: string) {
  return patchStreak(
    guildId,
    {},
    { "value.pausedUserId": 1, "value.pauseUntilClosed": 1, "value.pausedAt": 1 },
  );
}

/** Fine di una partita (vinta o scaduta / abbandonata al boot): avanza `closed` per sbloccare la pausa. */
async function noteMinigameRoundClosed(guildId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return;
  const st = await patchStreak(gid, {}, {}, { "value.closed": 1 });
  if (!st) return;
  if (st.pausedUserId && !pauseStillActive(st)) {
    await clearPauseFields(gid);
  }
}

/** Motivo per cui questa persona ora non può vincere, oppure null. */
async function minigameWinBlockReason(guildId?, userId?): Promise<string | null> {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return null;
  /* datapad / wayfinder della fazione avversaria (evento Star Wars) */
  try {
    const B = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsItemBlocksService");
    const reason = await B.itemBlockReason(uid, async () => {
      const { getStarWarsWallet } = require("../../../../archivio/starwars/src/Vinili/Services/Community/starWarsEventWalletService");
      const w = await getStarWarsWallet(gid, uid);
      return String(w?.factionId || "");
    });
    if (reason) return reason;
  } catch (_) {}
  const st = await readStreak(gid);
  if (String(st.pausedUserId || "") === uid) {
    if (!pauseStillActive(st)) {
      await clearPauseFields(gid);
    } else {
      return `hai vinto ${STREAK_FOR_PAUSE} partite di fila: questa la lasci agli altri, dalla prossima puoi tornare a vincere!`;
    }
  }
  const { getBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
  const day = (await getBotState(DAY_KEY(gid, romeDay()), null).catch(() => null)) || {};
  if (Number(day?.[uid] || 0) >= DAILY_CAP) {
    return `oggi hai già vinto ${DAILY_CAP} minigiochi: per vincere ancora torna domani!`;
  }
  return null;
}

/** Vittoria registrata: aggiorna la serie di fila e il conto del giorno (senza toccare `closed`). */
async function recordMinigameWinForLimits(guildId?, userId?) {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return;
  const st = await readStreak(gid);
  const streak = st.lastWinnerId === uid ? Number(st.streak || 0) + 1 : 1;
  const $set: Record<string, any> = {
    "value.lastWinnerId": uid,
    "value.streak": streak,
  };
  if (streak >= STREAK_FOR_PAUSE) {
    /* questa partita si sta chiudendo (+1 su closed), la pausa copre la successiva (+2) */
    $set["value.pausedUserId"] = uid;
    $set["value.pauseUntilClosed"] = Number(st.closed || 0) + 2;
    $set["value.pausedAt"] = Date.now();
    $set["value.streak"] = 0;
  }
  await patchStreak(gid, $set);
  const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
  const key = DAY_KEY(gid, romeDay());
  const day = (await getBotState(key, null).catch(() => null)) || {};
  await setBotState(key, { ...day, [uid]: Number(day?.[uid] || 0) + 1 }).catch(() => null);
}

/** Sblocca la pausa “2 di fila” per un utente (o chiunque sia in pausa se userId omesso). */
async function clearMinigameWinPause(guildId?, userId?) {
  const gid = String(guildId || "").trim();
  if (!gid) return false;
  const st = await readStreak(gid);
  const paused = String(st.pausedUserId || "").trim();
  if (!paused) return false;
  const uid = String(userId || "").trim();
  if (uid && paused !== uid) return false;
  await clearPauseFields(gid);
  return true;
}

/** Mezzanotte italiana di oggi, in millisecondi. */
function romeMidnightMs(now = new Date()) {
  const day = romeDay(now);
  for (const off of ["+01:00", "+02:00"]) {
    const t = Date.parse(`${day}T00:00:00${off}`);
    if (romeDay(new Date(t)) === day && romeDay(new Date(t - 1)) !== day) return t;
  }
  return Date.parse(`${day}T00:00:00+01:00`);
}

/**
 * Ricostruisce le vittorie di oggi dai messaggi di vittoria del bot nel canale dei minigiochi (da mezzanotte).
 * Una volta al giorno, al primo avvio: tiene il numero più alto tra quello salvato e quello letto in chat.
 * Aggiorna anche chi ha vinto per ultimo (per la pausa dopo 2 di fila).
 */
async function rebuildTodayMinigameWins(client?, guildId?, channelId?) {
  const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
  const gid = String(guildId || "").trim();
  const chId = String(channelId || "").trim();
  if (!client || !gid || !chId) return;
  const day = romeDay();
  const flagKey = `minigameWinsRebuilt3.${gid}.${day}`;
  if (await getBotState(flagKey, null).catch(() => null)) return;
  const guild = client.guilds?.cache?.get(gid) || (await client.guilds?.fetch?.(gid).catch(() => null));
  if (!guild) return;
  await guild.channels.fetch().catch(() => null);
  const since = romeMidnightMs();
  const botId = String(client.user?.id || "");
  const winners: { at: number; uid: string; id: string }[] = [];
  const seen = new Set<string>();
  const main = guild.channels.cache.get(chId) || (await guild.channels.fetch(chId).catch(() => null));
  const channels = main?.messages?.fetch ? [main] : [];
  for (const channel of channels) {
    let before: string | undefined;
    for (let page = 0; page < 500; page += 1) {
      const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
      if (!batch?.size) break;
      let older = false;
      for (const m of batch.values()) {
        if (m.createdTimestamp < since) {
          older = true;
          continue;
        }
        if (String(m.author?.id || "") !== botId || seen.has(m.id)) continue;
        const text = [
          String(m.content || ""),
          ...(m.embeds || []).map((e?) => `${e?.title || ""} ${e?.description || ""}`),
          JSON.stringify(m.components || []),
        ].join(" ");
        if (!/ha(i)? vinto/i.test(text)) continue;
        if (/nessuno|di fila|torna domani|tempo scaduto/i.test(text)) continue;
        const uid = /<@!?(\d{15,22})>/.exec(text)?.[1];
        if (uid) {
          seen.add(m.id);
          winners.push({ at: m.createdTimestamp, uid, id: m.id });
        }
      }
      before = batch.last()?.id;
      if (older || batch.size < 100) break;
    }
  }
  const counts: Record<string, number> = {};
  for (const w of winners) counts[w.uid] = (counts[w.uid] || 0) + 1;
  const key = DAY_KEY(gid, day);
  const saved = (await getBotState(key, null).catch(() => null)) || {};
  const merged: Record<string, number> = { ...saved };
  for (const [uid, n] of Object.entries(counts)) merged[uid] = Math.max(Number(saved?.[uid] || 0), n);
  await setBotState(key, merged).catch(() => null);
  winners.sort((a, b) => a.at - b.at);
  const last = winners[winners.length - 1]?.uid;
  if (last) {
    let run = 0;
    for (let i = winners.length - 1; i >= 0 && winners[i].uid === last; i -= 1) run += 1;
    const st = await readStreak(gid);
    if (!st.lastWinnerId) {
      await patchStreak(gid, {
        "value.lastWinnerId": last,
        "value.streak": run % STREAK_FOR_PAUSE,
      });
    }
  }
  /* pausa stantia dopo i riavvii di oggi */
  const st = await readStreak(gid);
  if (st.pausedUserId && !pauseStillActive(st)) await clearPauseFields(gid);
  await setBotState(flagKey, { at: new Date().toISOString(), wins: winners.length }).catch(() => null);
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
  clearMinigameWinPause,
  sendMinigameWinBlockedNotice,
  rebuildTodayMinigameWins,
};
