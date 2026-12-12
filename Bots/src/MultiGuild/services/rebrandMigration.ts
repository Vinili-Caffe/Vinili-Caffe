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
const DOMINIO = "vinili.xyz";
/* vecchi host da portare sul dominio attuale (inclusi api./cdn. dopo cutover totale) */
const OLD_DOMAINS = ["viniliecaffe.it", "vinili.it"].filter((d) => d !== DOMINIO);
/* v2–v4: tentativi sui banner bump (Vetrina/caffè su Disboard) — sbagliati.
   v5: non si toccano più le immagini dei reminder bump da qui.
   v6: anche draft Vetrina salvati sulle schede (boardVoteHook / bump / review).
   v7: con DOMINIO=vinili.xyz sostituisce anche viniliecaffe.it (prima restava vinili.it come «altro»).
   v8/v9: sync Discord dei messaggi già pubblicati anche se Mongo è già aggiornato.
   v10: anche redirect_uri URL-encoded (%2Fviniliecaffe.it).
   v11: cutover totale — anche api./cdn.viniliecaffe.it → *.vinili.xyz. */
/* v12: emoji custom col nome vecchio <:VC_…:id> → <:V_…:id> (sul server ora si chiamano V_). */
const MARK = `rebrandVinili.v12:${DOMINIO}`;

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
  for (const old of OLD_DOMAINS) {
    /* www/api/cdn/beta/apex → nuovo dominio */
    t = t.replace(
      new RegExp(`(^|[^\\w.-])((?:www|api|cdn|beta)\\.)?${escapeRe(old)}(?![\\w-])`, "g"),
      `$1$2${DOMINIO}`,
    );
    /* redirect_uri ecc. con slash URL-encoded (%2Fviniliecaffe.it%2F) — il punto resta letterale */
    t = t.replace(
      new RegExp(`%2F((?:www|api|cdn|beta)\\.)?${escapeRe(old)}(?=%2F|[^\\w-]|$)`, "gi"),
      `%2F$1${DOMINIO}`,
    );
  }
  /* nome: solo scritto staccato («Vinili & Caffè», «Vinili e Caffè»), mai dentro un link o un nome utente */
  t = t.replace(/\bVINILI(?:\s*(?:&amp;|&)\s*|\s+E\s+)CAFF(?:È|E)(?![\w])/g, "VINILI");
  t = t.replace(/\bVinili(?:\s*(?:&amp;|&)\s*|\s+(?:e|and)\s+)Caff(?:è|e|é)(?![\w])/gi, "Vinili");
  t = t.replace(/☕/g, "💿");
  /* emoji del server rinominate: stesso numero, nome nuovo (Discord le mostra dal numero, ma il nome si vede passandoci sopra) */
  t = t.replace(/<(a?):VC_([A-Za-z0-9_]+):(\d+)>/g, "<$1:V_$2:$3>");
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
async function refreshPublishedMessages(client: any, gid: string, items: any[], { force = false, before = [] }: { force?: boolean; before?: any[] } = {}) {
  const rest = client?.rest;
  if (!rest) return 0;
  const T = require("../core/tenantCommunityTools") as typeof import("../core/tenantCommunityTools");
  const { Routes } = require("discord.js") as typeof import("discord.js");
  const { prepareComponentsV2Body } = require("../../shared/discord/safeMessageEdit") as typeof import("../../shared/discord/safeMessageEdit");
  let n = 0;
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    const b = before[i];
    if (!a?.messageId || !a?.sentChannelId || !a?.draft) continue;
    if (!force && JSON.stringify(a.draft) === JSON.stringify(b?.draft)) continue;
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
        edited += await refreshPublishedMessages(client, gid, value, { before }).catch(() => 0);
      }
    }
    if (keyChanged) {
      await setBotState(key, next);
      tot += keyChanged;
    }
  }
  /* Se Mongo era già a posto (0 campi) ma i messaggi Discord sono ancora vecchi: forza sync draft → Discord. */
  if (client?.rest && edited === 0) {
    const map = await getBotState("multiGuildMessages.v1", null);
    if (map && typeof map === "object") {
      for (const gid of guilds) {
        const items = map[gid];
        if (!Array.isArray(items)) continue;
        edited += await refreshPublishedMessages(client, gid, items, { force: true }).catch(() => 0);
      }
    }
  }
  /* Schede Vetrina: i draft V2 spesso tengono ancora «Vinili & Caffè» hardcoded. */
  let listingHooks = 0;
  try {
    const { SiteDocument, SITE_DOCUMENT_TYPE } = require("../../Vinili/Community/schemas/communitySchemas") as typeof import("../../Vinili/Community/schemas/communitySchemas");
    const BL = SITE_DOCUMENT_TYPE.BOARD_LISTING;
    const rows: any[] = await SiteDocument.find({ docType: BL })
      .select({ boardVoteHook: 1, boardBumpHook: 1, boardReviewHook: 1 })
      .lean();
    for (const row of rows) {
      const $set: Record<string, any> = {};
      let changed = 0;
      for (const field of ["boardVoteHook", "boardBumpHook", "boardReviewHook"] as const) {
        if (!row[field]) continue;
        const { value, changed: n } = fixValue(row[field]);
        if (!n) continue;
        $set[field] = value;
        changed += n;
      }
      if (!changed) continue;
      await SiteDocument.updateOne({ _id: row._id, docType: BL }, { $set });
      listingHooks += changed;
      tot += changed;
    }
  } catch (err) {
    global.logger?.warn?.("[REBRAND] schede vetrina:", (err as any)?.message || err);
  }

  await setBotState(MARK, { at: new Date().toISOString(), campi: tot, messaggiAggiornati: edited, listingHooks });
  global.logger?.info?.(
    `[REBRAND] contenuti dashboard aggiornati: ${tot} campi (di cui ${listingHooks} su schede), ${edited} messaggi pubblicati modificati`,
  );
  return { ok: true, changed: tot, edited, listingHooks };
}

export = { runRebrandMigration, fixText, fixValue };
