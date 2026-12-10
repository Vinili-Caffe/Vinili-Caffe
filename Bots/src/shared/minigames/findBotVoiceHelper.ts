/**
 * «Trova il bot» in vocale quando Vinili è già occupato in vocale (radio, musica, TTS: un bot sta in una sola
 * vocale per server): si nasconde Caffè o Groove al suo posto.
 *
 * Vinili scrive la richiesta su Mongo (BotState `findBotVoiceHelper`, una sola): server, quale bot, quale vocale, fino a
 * quando. Console e Groove la controllano ogni 2 secondi: quello scelto entra (muto, senza audio) e esce quando la
 * richiesta sparisce o scade. Ognuno scrive anche il proprio ID (`findBotVoiceHelperBots`), così Vinili sa chi
 * è libero guardando chi è in vocale.
 */
const { getBotState, setBotState } = require("../botState/botStateStore") as typeof import("../botState/botStateStore");

const REQUEST_KEY = "findBotVoiceHelper";
const BOTS_KEY = "findBotVoiceHelperBots";
const POLL_MS = 2000;

type HelperName = "coffee" | "groove";

/** Sessioni attive in questo processo (guildId → canale) */
const helperSessions = new Map<string, { channelId: string; connection: any }>();
const loops = new WeakSet<object>();

/** true se questo bot è nascosto per il minigioco in quella guild: non deve uscire perché «è solo in vocale». */
function isFindBotVoiceHelperActive(guildId?) {
  return helperSessions.has(String(guildId || ""));
}

async function helperLeave(guildId: string) {
  const row = helperSessions.get(guildId);
  helperSessions.delete(guildId);
  if (row?.connection) {
    try {
      row.connection.destroy();
    } catch (_) {}
  }
}

async function helperJoin(client: any, guildId: string, channelId: string) {
  const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild?.voiceAdapterCreator) return;
  /* già in un'altra vocale per conto suo (musica/TTS): non si sposta */
  const me = guild.members.me;
  if (me?.voice?.channelId && !helperSessions.has(guildId)) return;
  const { joinVoiceChannel, VoiceConnectionStatus, entersState } = require("@discordjs/voice") as typeof import("@discordjs/voice");
  helperSessions.set(guildId, { channelId, connection: null });
  try {
    const connection = joinVoiceChannel({
      channelId,
      guildId,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: true,
    });
    helperSessions.set(guildId, { channelId, connection });
    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
  } catch (err) {
    global.logger?.warn?.("[FIND BOT HELPER] non sono riuscito a entrare:", (err as any)?.message || err);
    await helperLeave(guildId);
  }
}

/** Caffè / Groove: all'avvio, controlla le richieste di Vinili. */
function startFindBotVoiceHelperLoop(client: any, name: HelperName) {
  if (!client || loops.has(client)) return;
  loops.add(client);
  void (async () => {
    try {
      const bots = (await getBotState(BOTS_KEY, null)) || {};
      await setBotState(BOTS_KEY, { ...bots, [name]: String(client.user?.id || "") });
    } catch (_) {}
  })();
  const tick = async () => {
    const req: any = await getBotState(REQUEST_KEY, null).catch(() => undefined);
    if (req === undefined) return;
    const valid = req && req.bot === name && Number(req.until || 0) > Date.now() && req.channelId && req.guildId;
    /* uscire da dove non serve più */
    for (const [gid, row] of [...helperSessions.entries()]) {
      if (!valid || String(req.guildId) !== gid || String(req.channelId) !== row.channelId) await helperLeave(gid);
    }
    if (valid && !helperSessions.has(String(req.guildId))) await helperJoin(client, String(req.guildId), String(req.channelId));
  };
  const loop = () => {
    const t = setTimeout(async () => {
      try {
        await tick();
      } catch (_) {}
      loop();
    }, POLL_MS);
    t.unref?.();
  };
  loop();
}

/* ---------- lato Vinili ---------- */

/** Caffè o Groove libero (non in vocale) in questa guild: { name, userId } o null. */
async function pickFreeFindBotVoiceHelper(guild: any): Promise<{ name: HelperName; userId: string } | null> {
  const bots = (await getBotState(BOTS_KEY, null).catch(() => null)) || {};
  const order: HelperName[] = Math.random() < 0.5 ? ["coffee", "groove"] : ["groove", "coffee"];
  for (const name of order) {
    const userId = String(bots[name] || "");
    if (!userId) continue;
    const member = guild.members.cache.get(userId) || (await guild.members.fetch(userId).catch(() => null));
    if (!member) continue;
    if (guild.voiceStates?.cache?.get(userId)?.channelId) continue;
    return { name, userId };
  }
  return null;
}

/** Chiede al bot scelto di entrare e aspetta (max 15 s) di vederlo in quella vocale. */
async function requestFindBotVoiceHelperJoin(guild: any, helper: { name: HelperName; userId: string }, channelId: string, untilMs: number) {
  const gid = String(guild.id);
  await setBotState(REQUEST_KEY, { guildId: gid, bot: helper.name, channelId: String(channelId), until: untilMs, at: new Date().toISOString() });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 750));
    if (String(guild.voiceStates?.cache?.get(helper.userId)?.channelId || "") === String(channelId)) return true;
  }
  await clearFindBotVoiceHelperRequest(gid);
  return false;
}

async function clearFindBotVoiceHelperRequest(guildId?) {
  const gid = String(guildId || "");
  const req: any = await getBotState(REQUEST_KEY, null).catch(() => null);
  if (req && (!gid || String(req.guildId) === gid)) await setBotState(REQUEST_KEY, null).catch(() => null);
}

export = {
  isFindBotVoiceHelperActive,
  startFindBotVoiceHelperLoop,
  pickFreeFindBotVoiceHelper,
  requestFindBotVoiceHelperJoin,
  clearFindBotVoiceHelperRequest,
};
