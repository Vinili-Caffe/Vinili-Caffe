/**
 * siteUserBlacklist1: utenti bloccati dal sito (niente di niente, appelli compresi).
 * siteIpBan1: quando un utente bloccato si presenta, il suo IP finisce nel ban:
 * da quell'IP il sito non risponde più a nessuno e gli highers ricevono un avviso.
 * Elenco fisso qui sotto + elenco salvato (botState "siteUserBlacklist.v1": { users, ips }).
 */
const { AsyncLocalStorage } = require("async_hooks") as typeof import("async_hooks");
const { getBotState, setBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
const { isMongoReady } = require("../../../shared/db/mongoConnect") as typeof import("../../../shared/db/mongoConnect");
const { isPrivateOrLocalIp } = require("../../../shared/http/publicUrlGuard") as typeof import("../../../shared/http/publicUrlGuard");

const BOT_STATE_KEY = "siteUserBlacklist.v1";
const CACHE_TTL_MS = 30_000;
const ALERT_EVERY_MS = 30 * 60_000;
const SITE_BLACKLIST_MESSAGE = "Il tuo account è stato bloccato dal sito.";

const FISSI = new Set<string>([
  "1386046674308300810",
]);

type Store = { users: Record<string, any>; ips: Record<string, { userId: string; at: string }> };

let cache: { at: number; store: Store } = { at: 0, store: { users: {}, ips: {} } };
type RequestCtx = { ip: string; path: string; auth: string };
const requestCtx: { run: <T>(store: RequestCtx, fn: () => T) => T; getStore: () => RequestCtx | undefined } = new AsyncLocalStorage();
const lastAlert = new Map<string, number>();
let siteClient: any = null;

function normalize(raw?: any): Store {
  const users = raw && typeof raw.users === "object" && !Array.isArray(raw.users) ? raw.users : {};
  const ips = raw && typeof raw.ips === "object" && !Array.isArray(raw.ips) ? raw.ips : {};
  return { users, ips };
}

async function loadStore(force = false): Promise<Store> {
  const now = Date.now();
  if (!force && now - cache.at < CACHE_TTL_MS) return cache.store;
  try {
    if (isMongoReady()) cache = { at: now, store: normalize(await getBotState(BOT_STATE_KEY, null)) };
    else cache = { at: now, store: cache.store };
  } catch (_) {
    cache = { at: now, store: cache.store };
  }
  return cache.store;
}

async function isSiteUserBlacklisted(userId?: unknown): Promise<boolean> {
  const uid = String(userId || "").trim();
  if (!uid) return false;
  if (FISSI.has(uid)) {
    noteBlacklistedSighting(uid);
    return true;
  }
  const hit = Boolean((await loadStore()).users[uid]);
  if (hit) noteBlacklistedSighting(uid);
  return hit;
}

/* IP vero del visitatore: header di Cloudflare solo se la richiesta arriva da nginx locale */
function clientIp(req?: any): string {
  const remote = String(req?.socket?.remoteAddress || "").trim();
  if (remote && isPrivateOrLocalIp(remote)) {
    const h = (k: string) => String(req.headers?.[k] || "").split(",")[0].trim();
    const ip = h("x-vinili-ip") || h("cf-connecting-ip") || h("x-real-ip") || h("x-forwarded-for");
    if (ip && ip !== "127.0.0.1" && ip !== "::1") return ip;
  }
  return remote;
}

function maskIp(ip: string): string {
  if (ip.includes(".")) return ip.split(".").slice(0, 2).join(".") + ".x.x";
  return ip.split(":").slice(0, 3).join(":") + ":…";
}

/* un utente bloccato si è presentato: si mette al bando l'IP da cui arriva */
function noteBlacklistedSighting(userId: string) {
  const ctx = requestCtx.getStore();
  const ip = ctx?.ip;
  if (!ip || isPrivateOrLocalIp(ip)) return;
  void (async () => {
    const store = await loadStore(true);
    if (store.ips[ip]) return;
    store.ips[ip] = { userId, at: new Date().toISOString() };
    cache = { at: Date.now(), store };
    if (isMongoReady()) await setBotState(BOT_STATE_KEY, store).catch(() => null);
    sendHighersAlert(
      `⛔ **Ban IP del sito**: <@${userId}> (${userId}) ha provato a usare il sito. ` +
        `Il suo IP (${maskIp(ip)}) ora è bloccato per tutti gli account.`,
    );
  })().catch(() => null);
}

async function sendHighersAlert(content: string) {
  try {
    const rest = siteClient?._rest || siteClient?.rest;
    if (!rest) return;
    const { getStaffChatThreadIds } = require("../../Community/services/globalSettingsBucket") as typeof import("../../Community/services/globalSettingsBucket");
    const { Routes } = require("discord.js") as typeof import("discord.js");
    const ids = await getStaffChatThreadIds();
    if (!ids?.highStaff) return;
    await rest.post(Routes.channelMessages(ids.highStaff), {
      body: { content: content.slice(0, 1900), allowed_mentions: { parse: [] } },
    });
  } catch (err: any) {
    global.logger?.warn?.("[site-ip-ban] avviso highers:", err?.message || err);
  }
}

/* chi entra da un IP bannato: niente sito + avviso agli highers (al massimo uno ogni 30 minuti per IP) */
async function alertBannedIpVisit(ip: string, ban: { userId: string }, path: string, auth: string) {
  const now = Date.now();
  if (now - (lastAlert.get(ip) || 0) < ALERT_EVERY_MS) return;
  lastAlert.set(ip, now);
  let account = "senza login";
  if (auth) {
    try {
      const { fetchDiscordOAuthMe } = require("./discordOauthMe") as typeof import("./discordOauthMe");
      const me: any = await fetchDiscordOAuthMe(auth, { timeoutMs: 4000, allowBlacklisted: true });
      if (me?.ok && me.me?.id) account = `con l'account <@${me.me.id}> (${me.me.id})`;
    } catch (_) {}
  }
  sendHighersAlert(
    `⚠️ **Tentativo di accesso al sito da un IP bannato** (${maskIp(ip)}, di <@${ban.userId}>): ` +
      `${account}, pagina \`${path.slice(0, 120)}\`. Bloccato.`,
  );
}

function bearerFromReq(req?: any): string {
  const h = String(req?.headers?.authorization || "").trim();
  const m = /^Bearer\s+(.+)$/i.exec(h);
  const tok = m ? m[1].trim() : h;
  return tok && tok !== "vc_sess" ? tok : "";
}

/** Da montare dopo il middleware della sessione (cookie → Authorization) e prima delle rotte /webhooks. */
function mountSiteIpBan(app: any, client: any) {
  siteClient = client;
  app.use((req: any, res: any, next: any) => {
    const path = String(req.originalUrl || req.url || "").split("?")[0];
    if (!path.startsWith("/webhooks/") || path === "/webhooks/health" || path === "/webhooks/site-api/health") return next();
    const ip = clientIp(req);
    loadStore()
      .then((store) => {
        const ban = ip ? store.ips[ip] : null;
        if (ban) {
          void alertBannedIpVisit(ip, ban, path, bearerFromReq(req)).catch(() => null);
          return res.status(403).json({ ok: false, error: "site_blacklisted", message: SITE_BLACKLIST_MESSAGE });
        }
        requestCtx.run({ ip, path, auth: "" }, () => next());
      })
      .catch(() => next());
  });
}

export = {
  BOT_STATE_KEY,
  isSiteUserBlacklisted,
  SITE_BLACKLIST_MESSAGE,
  mountSiteIpBan,
};
