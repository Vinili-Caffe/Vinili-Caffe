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
  /* solo la chat dei minigiochi, ma fino a mezzanotte (la chat è molto attiva: anche decine di migliaia di messaggi) */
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
        /* non le vittorie: tempo scaduto e avvisi di pausa/tetto */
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
  /* chi ha vinto per ultimo e quante di fila (per la pausa) */
  winners.sort((a, b) => a.at - b.at);
  const last = winners[winners.length - 1]?.uid;
  if (last) {
    let run = 0;
    for (let i = winners.length - 1; i >= 0 && winners[i].uid === last; i -= 1) run += 1;
    const st = await readStreak(gid);
    if (!st.lastWinnerId) await setBotState(STREAK_KEY(gid), { ...st, lastWinnerId: last, streak: run % STREAK_FOR_PAUSE }).catch(() => null);
  }
  await setBotState(flagKey, { at: new Date().toISOString(), wins: winners.length }).catch(() => null);
  const top = Object.entries(merged).sort((x, y) => Number(y[1]) - Number(x[1])).slice(0, 10).map(([u, n]) => `${u}=${n}`).join(" ");
  console.log(`[MINIGAMES] vittorie di oggi ricostruite dalla chat: ${winners.length} (${Object.keys(counts).length} persone) · ${top}`);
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
  rebuildTodayMinigameWins,
};
