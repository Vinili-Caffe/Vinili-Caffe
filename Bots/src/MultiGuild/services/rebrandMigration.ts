/**
 * Rebrand «Vinili & Caffè» → «Vinili»: aggiorna da solo i contenuti già salvati dalla dashboard dei server ufficiali
 * (messaggi, benvenuto, annunci, livelli, ticket, partnership, risposte automatiche, contatori…), così non vanno
 * ricambiati a mano uno per uno. Gira una volta sola all'avvio del bot Vinili (segno in BotState).
 *
 * Cosa cambia (solo nei server ufficiali, mai in quelli dei partner):
 *  - nome: «Vinili & Caffè» (e varianti) → «Vinili»
 *  - link: invito .gg/viniliecaffe → .gg/vinili, Instagram/TikTok → vinili.ds, PayPal → vinilishop
 *  - dominio: porta gli indirizzi sul dominio attuale del codice (lo cambia Scripts/dominio.mjs)
 *  - colori degli embed marrone caffè → fucsia neon
 *  - ☕ → 💿, tag del server «V&C» → «LP» nei testi
 * Poi i messaggi già pubblicati dalla dashboard vengono aggiornati anche su Discord (solo modifica: se non
 * esistono più, non ne manda di nuovi).
 */
const { getBotState, setBotState } = require("../../shared/botState/botStateStore") as typeof import("../../shared/botState/botStateStore");
const { isMongoReady } = require("../../shared/db/mongoConnect") as typeof import("../../shared/db/mongoConnect");
const IDs: any = require("../../Vinili/Config/ids");

/* dominio del codice in questo momento (Scripts/dominio.mjs lo porta da uno all'altro) */
const DOMINIO = "viniliecaffe.it";
const ALTRO = ["vinili", "viniliecaffe"].map((d) => `${d}.it`).find((d) => d !== DOMINIO) || DOMINIO;
/* v2: anche il banner standard della Vetrina (immagine nuova)
   v3: immagini vecchie dei reminder del bump (Disboard / Discadia) → banner nuovo */
const MARK = `rebrandVinili.v3:${DOMINIO}`;
const BANNER_BUMP = `https://cdn.${DOMINIO}/images/vetrina-bump-banner-vinili.jpg?v=20261210`;

/* contenuti della dashboard (mappe guildId → impostazioni) */
const KEYS = [
  "multiGuildMessages.v1", "multiGuildCustomCommands.v1", "multiGuildRolePanels.v1", "multiGuildWelcome.v1",
  "multiGuildAutoResponders.v1", "multiGuildCounters.v1", "multiGuildServerLogs.v1", "multiGuildPolls.v1",
  "multiGuildChatReminders.v1", "multiGuildBumpVotes.v1", "multiGuildAnnouncements.v1", "multiGuildLiveAlerts.v1",
  "multiGuildBirthdays.v1", "multiGuildLevels.v1", "multiGuildGiveawaysScheduled.v1", "multiGuildVoice.v1",
  "multiGuildTenantSettings.v1", "multiGuildModeration.v1", "multiGuildTicketForms.v1", "multiGuildTicketPanels.v1",
  "multiGuildTicketConfig.v1", "multiGuildTicketTeams.v1", "multiGuildPartnershipConfig.v1",
];

const OLD_COLORS = new Set([0x6f4e37, 0xd99a5b, 0x8a7a5c, 0xc4a07a, 0xf0b46e]);
const NEW_COLOR = 0xe255ff;
const NEW_HEX = "#e255ff";

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fixText(s: string): string {
  let t = s;
  /* prima i link (contengono «viniliecaffe» attaccato), poi il nome scritto staccato */
  t = t.replace(/\.gg\/viniliecaffe(?![\w-])/g, ".gg/vinili");
  t = t.replace(/discord\.com\/invite\/viniliecaffe(?![\w-])/g, "discord.com/invite/vinili");
  t = t.replace(/instagram\.com\/viniliecaffe(?![\w-])/g, "instagram.com/vinili.ds");
  t = t.replace(/tiktok\.com\/@viniliecaffe(?![\w-])/g, "tiktok.com/@vinili.ds");
  t = t.replace(/@viniliecaffe(?![\w-]|\.it\b)/g, "@vinili.ds"); /* non le email @…it */
  t = t.replace(/(?:https?:\/\/)?(?:www\.)?paypal\.(?:me|com\/paypalme)\/viniliecaffeit/g, "https://paypal.me/vinilishop");
  if (ALTRO !== DOMINIO) t = t.replace(new RegExp(`(^|[^\\w.-])((?:www|api|cdn)\\.)?${escapeRe(ALTRO)}(?![\\w-])`, "g"), `$1$2${DOMINIO}`);
  /* nome: solo scritto staccato («Vinili & Caffè», «Vinili e Caffè»), mai dentro un link o un nome utente */
  t = t.replace(/\bVINILI(?:\s*(?:&amp;|&)\s*|\s+E\s+)CAFF(?:È|E)(?![\w])/g, "VINILI");
  t = t.replace(/\bVinili(?:\s*(?:&amp;|&)\s*|\s+(?:e|and)\s+)Caff(?:è|e|é)(?![\w])/gi, "Vinili");
  t = t.replace(/\/images\/vetrina-bump-banner\.jpg/g, "/images/vetrina-bump-banner-vinili.jpg");
  t = t.replace(/^https?:\/\/(?:images-ext-\d+\.discordapp\.net\/external\/\S*?\/)?(?:https?\/)?(?:www\.)?disboard\.org\/images\/bot-command-image-bump\S*$/, BANNER_BUMP);
  t = t.replace(/^https?:\/\/(?:media|cdn)\.discordapp\.(?:net|com)\/attachments\/\S*?discadia-bump-banner\.png\S*$/, BANNER_BUMP);
  t = t.replace(/☕/g, "💿");
  t = t.replace(/\*\*V&C\*\*/g, "**LP**").replace(/GUILD TAG V&C/gi, "GUILD TAG LP");
  t = t.replace(/#(6f4e37|d99a5b|8a7a5c|c4a07a|f0b46e)\b/gi, NEW_HEX);
  return t;
}

/** Visita profonda: cambia stringhe e colori numerici (solo campi che si chiamano «color»/«accent»). */
function fixValue(v: any, keyName = ""): { value: any; changed: number } {
  let changed = 0;
  const walk = (x: any, k: string): any => {
    if (typeof x === "string") {
      const y = fixText(x);
      if (y !== x) changed++;
      return y;
    }
    if (typeof x === "number" && /colou?r|accent/i.test(k) && OLD_COLORS.has(x)) {
      changed++;
      return NEW_COLOR;
    }
    if (Array.isArray(x)) return x.map((i) => walk(i, k));
    if (x && typeof x === "object") {
      const o: any = {};
      for (const [kk, vv] of Object.entries(x)) o[kk] = walk(vv, kk);
      return o;
    }
    return x;
  };
  const value = walk(v, keyName);
  return { value, changed };
}

function officialGuildIds(): string[] {
  return [IDs?.guilds?.main, IDs?.guilds?.test].map((x) => String(x || "").trim()).filter(Boolean);
}

/** Aggiorna su Discord i messaggi già pubblicati dalla dashboard (solo modifica, mai nuovi invii). */
async function refreshPublishedMessages(client: any, gid: string, before: any[], after: any[]) {
  const rest = client?.rest;
  if (!rest) return 0;
  const T = require("../core/tenantCommunityTools") as typeof import("../core/tenantCommunityTools");
  const { Routes } = require("discord.js") as typeof import("discord.js");
  const { prepareComponentsV2Body } = require("../../shared/discord/safeMessageEdit") as typeof import("../../shared/discord/safeMessageEdit");
  let n = 0;
  for (let i = 0; i < after.length; i++) {
    const a = after[i], b = before[i];
    if (!a?.messageId || !a?.sentChannelId || !a?.draft) continue;
    if (JSON.stringify(a.draft) === JSON.stringify(b?.draft)) continue;
    try {
      const guild = client.guilds?.cache?.get(gid) || { name: "" };
      const body = prepareComponentsV2Body(T.buildMessageBody(a.draft, T.memberVars(guild, null)));
      await rest.patch(Routes.channelMessage(a.sentChannelId, a.messageId), { body });
      n++;
    } catch {
      /* messaggio cancellato o non modificabile: resta solo il contenuto aggiornato in dashboard */
    }
  }
  return n;
}

async function runRebrandMigration(client?: any) {
  if (!isMongoReady()) return { ok: false, reason: "mongo" };
  const done = await getBotState(MARK, null);
  if (done) return { ok: true, skipped: true };
  const guilds = officialGuildIds();
  let tot = 0;
  let edited = 0;
  for (const key of KEYS) {
    const map = await getBotState(key, null);
    if (!map || typeof map !== "object") continue;
    let keyChanged = 0;
    const next: any = { ...map };
    for (const gid of guilds) {
      if (next[gid] == null) continue;
      const before = next[gid];
      const { value, changed } = fixValue(before);
      if (!changed) continue;
      next[gid] = value;
      keyChanged += changed;
      if (key === "multiGuildMessages.v1" && Array.isArray(before) && Array.isArray(value)) {
        edited += await refreshPublishedMessages(client, gid, before, value).catch(() => 0);
      }
    }
    if (keyChanged) {
      await setBotState(key, next);
      tot += keyChanged;
    }
  }
  await setBotState(MARK, { at: new Date().toISOString(), campi: tot, messaggiAggiornati: edited });
  global.logger?.info?.(`[REBRAND] contenuti dashboard aggiornati: ${tot} campi, ${edited} messaggi pubblicati modificati`);
  return { ok: true, changed: tot, edited };
}

export = { runRebrandMigration, fixText, fixValue };
