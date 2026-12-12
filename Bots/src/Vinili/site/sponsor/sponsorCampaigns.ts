/**
 * Sponsor semi-automatiche. Alla conferma del pagamento il bot:
 * - Canale privato: crea ༄emoji︲nome᲼server in fondo alla categoria Sponsor, scrive l'annuncio (testo normale).
 * - Post nel blog: stessa cosa come post nel forum del blog.
 *   Per entrambi: ping @everyone all'ora scelta da chi compra, ping ai nuovi utenti se comprato.
 * - Pop-up sul sito: titolo, descrizione corta, link, solo durata.
 * - Passaggi promozionali: nome, descrizione e link permanente; il resto lo fa lo staff
 *   (più la scritta «sponsorizzata da …» su /seratafilm nella sera scelta dallo staff).
 * Avvisa lo sponsor 2 giorni prima della fine e toglie tutto alla scadenza.
 */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { SponsorCampaign, SPONSOR_STATUS } = require("../../Community/schemas/sponsorCampaignSchema") as typeof import("../../Community/schemas/sponsorCampaignSchema");

const DAY_MS = 24 * 60 * 60 * 1000;
const WARN_BEFORE_MS = 2 * DAY_MS;
/* Evento stagionale ≈ 3 mesi */
const SEASON_DAYS = 90;
const EMBED_COLOR = 0xb36bff;
const SPONSOR_CATEGORY_ID = String(IDs.categories?.categorySponsor || "1442569081214599223").trim();
const BLOG_FORUM_ID = String(IDs.channels?.blog || "1553556234420879390").trim();
const SITE_ORIGIN = String(process.env.WEBSITE_PUBLIC_ORIGIN || "https://www.vinili.xyz").replace(/\/+$/, "");
const API_ORIGIN = String(process.env.SITE_API_PUBLIC_ORIGIN || "https://api.vinili.xyz").replace(/\/+$/, "");
const WEBSITE_TEXT_MAX = 200;

const PRODUCT_NAMES: Record<string, string> = {
  channel: "Canale privato",
  blog: "Post nel blog",
  website: "Pop-up sul sito",
  events: "Passaggi promozionali",
};

function mainGuildId(fallback?) {
  return String(IDs.guilds?.main || fallback || "").trim();
}

function absoluteMediaUrl(raw?) {
  const u = String(raw || "").trim();
  if (!u) return "";
  if (/^https?:\/\//i.test(u)) return u;
  return `${API_ORIGIN}${u.startsWith("/") ? u : `/${u}`}`;
}

function cleanInvite(raw?) {
  const u = String(raw || "").trim();
  if (!u) return "";
  if (/^(discord\.gg|discord\.com\/invite)\//i.test(u)) return `https://${u}`;
  if (!/^https:\/\//i.test(u)) return "";
  return u.slice(0, 300);
}

function romeDayKey(d = new Date()) {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
}

function parseWhen(raw?) {
  if (raw == null || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Dettagli sponsor mandati dal sito con l'ordine. null se mancano. */
function normalizeSponsorDetail(raw?) {
  if (!raw || typeof raw !== "object") return null;
  const product = String(raw.product || "").trim();
  if (!PRODUCT_NAMES[product]) return null;
  const daysNum = Number(raw.durationDays);
  const durationDays = Number.isFinite(daysNum) && daysNum > 0 ? Math.min(3650, Math.round(daysNum)) : null;
  const evNum = Number(raw.eventsCount);
  const eventsCount = product === "events" ? (Number.isFinite(evNum) && evNum > 0 ? Math.min(50, Math.round(evNum)) : null) : null;
  const withPings = product === "channel" || product === "blog";
  const extra = withPings ? Math.max(0, Math.min(20, Math.round(Number(raw.extraEveryone) || 0))) : 0;
  const rawPings = Array.isArray(raw.pings) ? raw.pings : [];
  const pings = withPings ? Array.from({ length: 1 + extra }, (_, i) => parseWhen(rawPings[i])?.toISOString() || null) : [];
  const emoji = String(raw.emoji || "")
    .replace(/\s+/g, "")
    .slice(0, 16);
  return {
    product,
    durationDays,
    eventsCount,
    extraEveryone: extra,
    pings,
    newUserPing: withPings && raw.newUserPing === true,
    emoji: withPings ? emoji : "",
    title: String(raw.title || "").trim().slice(0, 80),
    text: String(raw.text || "").trim().slice(0, product === "website" ? WEBSITE_TEXT_MAX : 1800),
    inviteUrl: cleanInvite(raw.inviteUrl),
    imageIndex: null,
    imageUrl: "",
  };
}

function campaignEndFor(detail?, from = new Date()) {
  if (detail?.product === "events") {
    return detail.eventsCount == null ? new Date(from.getTime() + SEASON_DAYS * DAY_MS) : null;
  }
  return detail?.durationDays ? new Date(from.getTime() + detail.durationDays * DAY_MS) : null;
}

/** ༄emoji︲nome᲼server (parole unite da ᲼, una parola sola resta così). */
function sponsorChannelName(emoji?, title?) {
  const words = String(title || "")
    .replace(/[#@:`]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return `༄${emoji || "🤝"}︲${words.join("᲼") || "sponsor"}`.slice(0, 100);
}

/** L'annuncio: testo normale come l'ha scritto lo sponsor, con il link in fondo. Nessuna menzione attiva. */
function adMessage(c?) {
  const text = String(c.text || "").trim();
  const link = String(c.inviteUrl || "").trim();
  const content = link && !text.includes(link) ? `${text}\n\n${link}` : text;
  return { content: content.slice(0, 2000) || String(c.title || "Sponsor"), allowedMentions: { parse: [] } };
}

const PING_MESSAGE = { content: "@everyone", allowedMentions: { parse: ["everyone"] } };

function pushHistory(c?, by?, what?) {
  c.history = [...(c.history || []), { at: new Date(), by: String(by || ""), what: String(what || "").slice(0, 160) }].slice(-40);
}

async function resolveGuild(client?, guildId?) {
  const gid = mainGuildId(guildId);
  return client?.guilds?.cache?.get(gid) || (await client?.guilds?.fetch?.(gid).catch(() => null)) || null;
}

async function pickBlogTags(forum?) {
  const tags: any[] = Array.isArray(forum?.availableTags) ? forum.availableTags : [];
  const sponsorTag = tags.find((t) => /sponsor/i.test(String(t?.name || "")));
  if (sponsorTag) return [sponsorTag.id];
  /* se il forum obbliga a scegliere un tag, usa il primo */
  const requireTag = Boolean(forum?.flags?.has?.(16));
  return requireTag && tags[0] ? [tags[0].id] : [];
}

/** Crea canale o post e pubblica l'annuncio. Sito e passaggi non hanno niente su Discord. */
async function activateCampaign(client?, c?) {
  c.activateError = "";
  if (c.product !== "channel" && c.product !== "blog") return { ok: true };
  const guild = await resolveGuild(client, c.guildId);
  if (!guild) {
    c.activateError = "Server non raggiungibile dal bot.";
    return { ok: false };
  }
  const name = sponsorChannelName(c.emoji, c.title);
  try {
    if (c.product === "channel") {
      const { ChannelType } = require("discord.js");
      await guild.channels.fetch().catch(() => null);
      const siblings = [...guild.channels.cache.values()].filter((ch: any) => String(ch.parentId || "") === SPONSOR_CATEGORY_ID);
      const lastPos = siblings.reduce((m: number, ch: any) => Math.max(m, Number(ch.rawPosition) || 0), 0);
      const ch = await guild.channels.create({
        name,
        type: ChannelType.GuildText,
        parent: SPONSOR_CATEGORY_ID,
        position: lastPos + 1,
        reason: `Sponsor confermata (${c.label || c.product})`,
      });
      const msg = await ch.send(adMessage(c));
      c.channelId = String(ch.id);
      c.messageId = String(msg.id);
    } else {
      const forum: any = await guild.channels.fetch(BLOG_FORUM_ID).catch(() => null);
      if (!forum?.threads?.create) throw new Error("Blog non trovato");
      const thread = await forum.threads.create({
        name,
        message: adMessage(c),
        appliedTags: await pickBlogTags(forum),
        reason: `Sponsor confermata (${c.label || c.product})`,
      });
      c.threadId = String(thread.id);
      c.channelId = String(thread.id);
    }
    await sendDuePings(client, c);
    return { ok: true };
  } catch (err) {
    c.activateError = String(err?.message || err).slice(0, 300);
    global.logger?.warn?.("[SPONSOR] attivazione:", c.activateError);
    return { ok: false };
  }
}

async function sponsorChannel(client?, c?) {
  const id = String(c.threadId || c.channelId || "").trim();
  return id ? await client?.channels?.fetch?.(id).catch(() => null) : null;
}

/** Manda i ping @everyone arrivati alla loro ora (at vuoto = subito). */
async function sendDuePings(client?, c?, opts: { forceNext?: boolean } = {}) {
  if (c.status !== SPONSOR_STATUS.ACTIVE) return 0;
  const now = Date.now();
  const list = (c.pings || []).filter((p) => !p.sentAt);
  const due = opts.forceNext
    ? list.sort((a, b) => (a.at ? new Date(a.at).getTime() : 0) - (b.at ? new Date(b.at).getTime() : 0)).slice(0, 1)
    : list.filter((p) => !p.at || new Date(p.at).getTime() <= now);
  if (!due.length) return 0;
  const ch: any = await sponsorChannel(client, c);
  if (!ch?.send) return 0;
  let sent = 0;
  for (const p of due) {
    const msg = await ch.send(PING_MESSAGE).catch(() => null);
    if (!msg) break;
    p.sentAt = new Date();
    p.messageId = String(msg.id);
    sent += 1;
  }
  if (sent) {
    c.markModified?.("pings");
    pushHistory(c, "", `Ping @everyone mandati: ${sent}`);
    notifySalesChanged();
  }
  return sent;
}

async function removeDiscordParts(client?, c?) {
  const ch: any = await sponsorChannel(client, c);
  if (ch?.delete) await ch.delete(`Sponsor finita`).catch(() => null);
}

async function dmBuyer(client?, userId?, payload?) {
  const user = await client?.users?.fetch?.(String(userId || "")).catch(() => null);
  if (!user) return false;
  return Boolean(await user.send(payload).catch(() => null));
}

function dmEmbed(title?, text?) {
  const { EmbedBuilder } = require("discord.js");
  return new EmbedBuilder().setColor(EMBED_COLOR).setTitle(title).setDescription(text);
}

async function ticketNote(ticketId?, text?) {
  if (!ticketId) return;
  try {
    const { SiteWebTicket } = require("../../../MultiGuild/tickets/data/siteWebTicketSchemas") as typeof import("../../../MultiGuild/tickets/data/siteWebTicketSchemas");
    const { createSystemMessage, emitTicketEvent } = require("../tickets/ticketNotify") as typeof import("../tickets/ticketNotify");
    const { serializeTicket } = require("../tickets/ticketSerialize") as typeof import("../tickets/ticketSerialize");
    const ticket = await SiteWebTicket.findById(ticketId).catch(() => null);
    if (!ticket) return;
    const sys = await createSystemMessage(ticket, text);
    const serialized = serializeTicket(ticket);
    emitTicketEvent({ type: "web_ticket_message", ticketId: serialized.id, message: sys, ticket: serialized });
  } catch (_) {}
}

/** Alla conferma dell'ordine: crea la sponsor e la attiva. */
async function createCampaignFromTicket(client?, ticket?, actor?) {
  const d = ticket?.shopOrderSponsor || {};
  if (!PRODUCT_NAMES[d.product]) return { ok: false, message: "Ordine sponsor senza dettagli." };
  const now = new Date();
  const endAt = campaignEndFor(d, now);
  /* ping prima di adesso → subito; dopo la fine → mezz'ora prima della fine */
  const pings = (Array.isArray(d.pings) ? d.pings : []).map((iso) => {
    let at = parseWhen(iso);
    if (at && at.getTime() <= now.getTime()) at = null;
    if (at && endAt && at.getTime() >= endAt.getTime()) at = new Date(endAt.getTime() - 30 * 60 * 1000);
    return { at, sentAt: null, messageId: "" };
  });
  const c = new SponsorCampaign({
    guildId: mainGuildId(ticket.guildId),
    userId: String(ticket.userId),
    buyerName: String(ticket.authorName || ""),
    buyerAvatarUrl: String(ticket.authorAvatarUrl || ""),
    ticketId: String(ticket._id),
    product: d.product,
    label: String(ticket.shopOrderLabel || ""),
    amountEur: Number(ticket.shopOrderAmountEur) || 0,
    title: d.title || String(ticket.authorName || "Sponsor"),
    text: d.text || "",
    inviteUrl: d.inviteUrl || "",
    imageUrl: "",
    emoji: d.emoji || "",
    pings,
    startAt: now,
    endAt,
    extraEveryone: Number(d.extraEveryone) || 0,
    newUserPing: d.newUserPing === true,
    eventsTotal: d.product === "events" ? (d.eventsCount ?? null) : null,
    createdBy: String(actor?.userId || ""),
  });
  pushHistory(c, actor?.userId, "Attivata");
  const act = await activateCampaign(client, c);
  await c.save();
  invalidateCaches();
  return { ok: true, campaign: c, activated: act.ok };
}

function daysLeft(c?) {
  if (!c?.endAt) return null;
  return Math.max(0, Math.ceil((new Date(c.endAt).getTime() - Date.now()) / DAY_MS));
}

async function endCampaign(client?, c?, opts: { by?: string; reason?: string; silent?: boolean } = {}) {
  if (c.status !== SPONSOR_STATUS.ACTIVE) return { ok: true };
  await removeDiscordParts(client, c);
  c.status = SPONSOR_STATUS.ENDED;
  c.endedAt = new Date();
  c.endedBy = String(opts.by || "");
  c.endedReason = String(opts.reason || "scaduta");
  pushHistory(c, opts.by, opts.reason === "staff" ? "Terminata dallo staff" : "Finita");
  await c.save();
  invalidateCaches();
  if (!opts.silent) {
    await dmBuyer(client, c.userId, {
      embeds: [
        dmEmbed(
          "La tua sponsor è finita",
          `La sponsor **${c.title}** (${PRODUCT_NAMES[c.product]}) è arrivata alla fine. Grazie per averci scelto!\n\nSe vuoi ripartire, la trovi qui: ${SITE_ORIGIN}/sponsor/`,
        ),
      ],
    });
    await ticketNote(c.ticketId, `La sponsor **${c.title}** è finita${opts.reason === "staff" ? " (chiusa dallo staff)" : ""}.`);
  }
  return { ok: true };
}

async function renewCampaign(client?, c?, days?, by?) {
  const n = Math.max(1, Math.min(365, Math.round(Number(days) || 0)));
  const wasEnded = c.status !== SPONSOR_STATUS.ACTIVE;
  const base = !wasEnded && c.endAt && new Date(c.endAt).getTime() > Date.now() ? new Date(c.endAt).getTime() : Date.now();
  c.endAt = new Date(base + n * DAY_MS);
  c.warnedAt = null;
  if (wasEnded) {
    c.status = SPONSOR_STATUS.ACTIVE;
    c.endedAt = null;
    c.endedReason = "";
    c.channelId = "";
    c.threadId = "";
    c.messageId = "";
    await activateCampaign(client, c);
  }
  pushHistory(c, by, `${wasEnded ? "Riattivata" : "Rinnovata"} di ${n} giorni`);
  await c.save();
  invalidateCaches();
  await ticketNote(c.ticketId, `Sponsor **${c.title}** ${wasEnded ? "riattivata" : "rinnovata"}: ora vale fino al ${new Date(c.endAt).toLocaleDateString("it-IT")}.`);
  return { ok: true };
}

/** Staff: manda adesso il prossimo ping @everyone non ancora fatto. */
async function sendExtraEveryone(client?, c?, by?) {
  if (c.status !== SPONSOR_STATUS.ACTIVE) return { ok: false, message: "La sponsor non è attiva." };
  if (!(c.pings || []).some((p) => !p.sentAt)) return { ok: false, message: "Ping @everyone finiti." };
  const sent = await sendDuePings(client, c, { forceNext: true });
  if (!sent) return { ok: false, message: "Canale della sponsor non trovato." };
  pushHistory(c, by, "Ping @everyone anticipato dallo staff");
  await c.save();
  return { ok: true };
}

async function markEventDone(client?, c?, by?) {
  if (c.product !== "events" || c.status !== SPONSOR_STATUS.ACTIVE) return { ok: false, message: "Non è un pacchetto di passaggi attivo." };
  c.eventsDone = (Number(c.eventsDone) || 0) + 1;
  pushHistory(c, by, `Passaggio ${c.eventsDone} fatto`);
  await c.save();
  if (c.eventsTotal != null && c.eventsDone >= c.eventsTotal) {
    await endCampaign(client, c, { by, reason: "completata" });
  }
  return { ok: true };
}

/** Staff: «la serata film di stasera è sponsorizzata da …» (una sola sponsor per sera). Di nuovo = toglie. */
async function setTonightSponsor(c?, by?) {
  if (c.product !== "events" || c.status !== SPONSOR_STATUS.ACTIVE) return { ok: false, message: "Solo per i passaggi promozionali attivi." };
  const today = romeDayKey();
  if (c.tonightKey === today) {
    c.tonightKey = "";
    pushHistory(c, by, "Tolta come sponsor della serata");
  } else {
    await SponsorCampaign.updateMany({ tonightKey: today, _id: { $ne: c._id } }, { $set: { tonightKey: "" } }).catch(() => null);
    c.tonightKey = today;
    pushHistory(c, by, "Sponsor della serata film di stasera");
  }
  await c.save();
  invalidateCaches();
  return { ok: true };
}

/* ── serate film: riga di ringraziamento negli annunci ── */

const DISCORD_MAX = 2000;

/**
 * Assegna la serata (chiave = sabato AAAA-MM-GG) agli sponsor dei passaggi:
 * evento stagionale = tutte le serate finché è attivo; pacchetti 1/3/5 = una serata in meno ciascuno.
 */
async function assignFilmNight(client?, nightKey?: string) {
  const key = String(nightKey || "").trim();
  if (!key) return;
  await SponsorCampaign.updateMany(
    { product: "events", status: SPONSOR_STATUS.ACTIVE, eventsTotal: null, nightKeys: { $ne: key } },
    { $push: { nightKeys: key } },
  ).catch(() => null);
  const packs: any[] = await SponsorCampaign.find({
    product: "events",
    status: SPONSOR_STATUS.ACTIVE,
    eventsTotal: { $ne: null },
    nightKeys: { $ne: key },
  }).catch(() => []);
  for (const p of packs) {
    /* finito il pacchetto non ne prende altre; si chiude il giorno dopo l'ultima serata (sweep) */
    await SponsorCampaign.updateOne(
      { _id: p._id, nightKeys: { $ne: key }, $expr: { $lt: ["$eventsDone", "$eventsTotal"] } },
      { $push: { nightKeys: key, history: { at: new Date(), by: "", what: `Serata film ${key}` } }, $inc: { eventsDone: 1 } },
    ).catch(() => null);
  }
  invalidateCaches();
}

function listNames(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

/**
 * Aggiunge in fondo all'annuncio della serata film la riga con gli sponsor.
 * assign: false per l'annuncio di fine serata (non consuma serate nuove).
 * withLink: true a fine serata, con il link del server.
 */
async function withFilmNightSponsor(client: any, content: string, nightKey: string, opts: { assign?: boolean; withLink?: boolean } = {}) {
  try {
    const key = String(nightKey || "").trim();
    if (!key) return content;
    if (opts.assign !== false) await assignFilmNight(client, key);
    const rows: any[] = await SponsorCampaign.find({ product: "events", $or: [{ nightKeys: key }, { tonightKey: key }] })
      .sort({ startAt: 1 })
      .lean()
      .catch(() => []);
    if (!rows.length) return content;
    const names = rows.map((r) => {
      const name = String(r.title || "").replace(/[*_~`|[\]]/g, "").trim() || "uno sponsor";
      const link = String(r.inviteUrl || "").trim();
      return opts.withLink && link ? `**[${name}](<${link}>)**` : `**${name}**`;
    });
    const line = opts.withLink
      ? `🤝 Grazie a ${listNames(names)} per aver sponsorizzato la serata film di stasera: passate a trovarli!`
      : `🤝 Questa serata film è sponsorizzata da ${listNames(names)}: grazie per il supporto!`;
    const next = `${String(content || "").trimEnd()}\n\n${line}`;
    return next.length <= DISCORD_MAX ? next : content;
  } catch (_) {
    return content;
  }
}

/** Ogni minuto: ping programmati, promemoria 2 giorni prima e chiusura alla scadenza. */
async function sweepSponsorCampaigns(client?) {
  if (!client?.isReady?.()) return;
  const now = Date.now();
  const due = await SponsorCampaign.find({ status: SPONSOR_STATUS.ACTIVE, endAt: { $ne: null, $lte: new Date(now) } }).limit(20);
  for (const c of due) {
    await endCampaign(client, c, { reason: "scaduta" }).catch((err) => global.logger?.warn?.("[SPONSOR] chiusura:", err?.message || err));
  }
  /* pacchetti di serate film finiti: si chiudono dopo l'ultima serata */
  const today = romeDayKey();
  const usedUp: any[] = await SponsorCampaign.find({
    product: "events",
    status: SPONSOR_STATUS.ACTIVE,
    eventsTotal: { $ne: null },
    $expr: { $gte: ["$eventsDone", "$eventsTotal"] },
  })
    .limit(20)
    .catch(() => []);
  for (const c of usedUp) {
    const last = [...(c.nightKeys || [])].sort().pop() || "";
    if (!last || last < today) await endCampaign(client, c, { reason: "completata" }).catch(() => null);
  }
  const pingDue = await SponsorCampaign.find({
    status: SPONSOR_STATUS.ACTIVE,
    pings: { $elemMatch: { sentAt: null, $or: [{ at: null }, { at: { $lte: new Date(now) } }] } },
  }).limit(20);
  for (const c of pingDue) {
    const sent = await sendDuePings(client, c).catch(() => 0);
    if (sent) await c.save().catch(() => null);
  }
  const soon = await SponsorCampaign.find({
    status: SPONSOR_STATUS.ACTIVE,
    warnedAt: null,
    endAt: { $ne: null, $gt: new Date(now), $lte: new Date(now + WARN_BEFORE_MS) },
  }).limit(20);
  for (const c of soon) {
    c.warnedAt = new Date();
    await c.save().catch(() => null);
    await dmBuyer(client, c.userId, {
      embeds: [
        dmEmbed(
          "La tua sponsor sta per finire",
          `La sponsor **${c.title}** (${PRODUCT_NAMES[c.product]}) finisce **${new Date(c.endAt).toLocaleDateString("it-IT", { day: "numeric", month: "long" })}**.\n\nVuoi tenerla? Rinnovala da qui: ${SITE_ORIGIN}/sponsor/`,
        ),
      ],
    });
    await ticketNote(c.ticketId, `Promemoria: la sponsor **${c.title}** finisce tra meno di 2 giorni.`);
  }
}

/* ── letture veloci per sito e ping ai nuovi ── */

let adCache: { at: number; value: any } = { at: 0, value: null };
let pingCache: { at: number; ids: string[] } = { at: 0, ids: [] };
let tonightCache: { at: number; key: string; value: any } = { at: 0, key: "", value: null };

/** Pagina «Vendite» aperta: ricarica da sola (avviso senza dati). */
function notifySalesChanged() {
  try {
    const { broadcastSiteSalesChanged } = require("../suggestions/siteSuggestionsBroadcast") as typeof import("../suggestions/siteSuggestionsBroadcast");
    broadcastSiteSalesChanged();
  } catch (_) {}
}

function invalidateCaches() {
  notifySalesChanged();
  adCache = { at: 0, value: null };
  pingCache = { at: 0, ids: [] };
  tonightCache = { at: 0, key: "", value: null };
}

/** Pop-up in tutte le pagine: la sponsor «sito» attiva più recente (formato SponsorAdConfig del sito). */
async function getActiveSiteSponsorAd() {
  if (Date.now() - adCache.at < 60 * 1000) return adCache.value;
  const c: any = await SponsorCampaign.findOne({ status: SPONSOR_STATUS.ACTIVE, product: "website" }).sort({ startAt: -1 }).lean().catch(() => null);
  const value = c
    ? {
        enabled: true,
        id: `sponsor-${String(c._id)}`,
        title: c.title,
        badge: "Sponsor",
        description: String(c.text || "").slice(0, WEBSITE_TEXT_MAX),
        buttonUrl: c.inviteUrl,
        buttonLabel: `Entra su ${c.title}`,
        startMs: new Date(c.startAt).getTime(),
        untilMs: c.endAt ? new Date(c.endAt).getTime() : undefined,
      }
    : null;
  adCache = { at: Date.now(), value };
  return value;
}

/** /seratafilm: chi sponsorizza la serata di stasera (o null). */
async function getTonightSerataSponsor() {
  const key = romeDayKey();
  if (tonightCache.key === key && Date.now() - tonightCache.at < 60 * 1000) return tonightCache.value;
  /* scelta dallo staff, oppure sponsor della serata di oggi (assegnata dagli annunci) */
  const c: any = await SponsorCampaign.findOne({ product: "events", $or: [{ tonightKey: key }, { nightKeys: key }] })
    .sort({ startAt: 1 })
    .lean()
    .catch(() => null);
  const value = c ? { name: String(c.title || ""), inviteUrl: String(c.inviteUrl || "") } : null;
  tonightCache = { at: Date.now(), key, value };
  return value;
}

/** Canali/post sponsor che hanno comprato il ping ai nuovi utenti. */
async function listNewUserPingChannelIds() {
  if (Date.now() - pingCache.at < 5 * 60 * 1000) return pingCache.ids;
  const rows: any[] = await SponsorCampaign.find({ status: SPONSOR_STATUS.ACTIVE, newUserPing: true }, { channelId: 1, threadId: 1 })
    .lean()
    .catch(() => []);
  const ids = rows.map((r) => String(r.threadId || r.channelId || "")).filter(Boolean);
  pingCache = { at: Date.now(), ids };
  return ids;
}

function serializeCampaign(c?) {
  const left = daysLeft(c);
  const pings = (c.pings || []).map((p) => ({
    at: p.at ? new Date(p.at).toISOString() : null,
    sentAt: p.sentAt ? new Date(p.sentAt).toISOString() : null,
  }));
  return {
    id: String(c._id),
    guildId: String(c.guildId || ""),
    history: (c.history || [])
      .slice(-6)
      .reverse()
      .map((h) => ({ at: h.at ? new Date(h.at).toISOString() : null, what: String(h.what || "") })),
    userId: String(c.userId || ""),
    buyerName: String(c.buyerName || ""),
    buyerAvatarUrl: String(c.buyerAvatarUrl || ""),
    ticketId: String(c.ticketId || ""),
    product: c.product,
    productName: PRODUCT_NAMES[c.product] || c.product,
    label: String(c.label || ""),
    amountEur: Number(c.amountEur) || 0,
    title: String(c.title || ""),
    text: String(c.text || ""),
    inviteUrl: String(c.inviteUrl || ""),
    imageUrl: absoluteMediaUrl(c.imageUrl),
    emoji: String(c.emoji || ""),
    channelName: c.product === "channel" || c.product === "blog" ? sponsorChannelName(c.emoji, c.title) : "",
    startAt: c.startAt ? new Date(c.startAt).toISOString() : null,
    endAt: c.endAt ? new Date(c.endAt).toISOString() : null,
    daysLeft: left,
    totalDays: c.endAt && c.startAt ? Math.max(1, Math.round((new Date(c.endAt).getTime() - new Date(c.startAt).getTime()) / DAY_MS)) : null,
    status: c.status,
    channelId: String(c.threadId || c.channelId || ""),
    activateError: String(c.activateError || ""),
    extraEveryone: Number(c.extraEveryone) || 0,
    pings,
    everyoneLeft: pings.filter((p) => !p.sentAt).length,
    newUserPing: Boolean(c.newUserPing),
    eventsTotal: c.eventsTotal ?? null,
    eventsDone: Number(c.eventsDone) || 0,
    tonight: Boolean(c.tonightKey) && c.tonightKey === romeDayKey(),
    endedAt: c.endedAt ? new Date(c.endedAt).toISOString() : null,
    endedReason: String(c.endedReason || ""),
  };
}

export = {
  PRODUCT_NAMES,
  WEBSITE_TEXT_MAX,
  normalizeSponsorDetail,
  sponsorChannelName,
  createCampaignFromTicket,
  activateCampaign,
  endCampaign,
  renewCampaign,
  sendExtraEveryone,
  markEventDone,
  setTonightSponsor,
  withFilmNightSponsor,
  notifySalesChanged,
  sweepSponsorCampaigns,
  getActiveSiteSponsorAd,
  getTonightSerataSponsor,
  listNewUserPingChannelIds,
  serializeCampaign,
  absoluteMediaUrl,
};
