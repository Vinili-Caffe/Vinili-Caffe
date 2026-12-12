/**
 * Legge ogni minuto la casella email collegata a PayPal (IMAP, sola lettura)
 * e conferma gli ordini quando arriva «Hai ricevuto denaro» con l'importo giusto.
 *
 * Variabili (.env sulla VPS):
 *   PAYPAL_IMAP_USER   indirizzo email (es. Gmail) che riceve le email di PayPal
 *   PAYPAL_IMAP_PASS   password per app (Gmail: Account Google → Sicurezza → Password per le app)
 *   PAYPAL_IMAP_HOST   facoltativo, default imap.gmail.com
 *   PAYPAL_IMAP_PORT   facoltativo, default 993
 * Senza USER/PASS non fa niente: gli ordini restano con lo screen e lo staff.
 */
const { PaypalMailSeen } = require("../../Community/schemas/shopPaymentSchema") as typeof import("../../Community/schemas/shopPaymentSchema");

const LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;
let running = false;
let lastErrorLogAt = 0;
let loggedBoot = false;
let lastSkipLogAt = 0;

/** Solo email firmate davvero da PayPal (DKIM verificato da chi riceve, es. Gmail). */
function looksLikeRealPaypal(parsed?) {
  const fromAddr = String(parsed?.from?.value?.[0]?.address || "").toLowerCase();
  if (!/@([a-z0-9-]+\.)*paypal\.[a-z.]+$/.test(fromAddr)) return false;
  const raw = parsed?.headers?.get?.("authentication-results");
  const auth = (Array.isArray(raw) ? raw.join(" ; ") : String(raw || "")).toLowerCase();
  return /dkim=pass[^;]*header\.(d|i)=@?([a-z0-9-]+\.)*paypal\.[a-z.]+/.test(auth);
}

const RECEIVED_RE = /(hai ricevuto|ti ha inviato|ti è stato inviato|ricevuto (un pagamento|denaro|del denaro)|you(?:'ve| have) (?:got|received)|sent you)/i;
const SENT_BY_ME_RE = /(hai inviato|hai pagato|you sent|you paid)/i;

function parseAmounts(text: string) {
  const out: number[] = [];
  const re = /(?:€\s?(\d{1,5}[.,]\d{2})(?!\d))|(?:(?<![\d.,])(\d{1,5}[.,]\d{2})\s?(?:€|EUR\b))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && out.length < 6) {
    const n = Number(String(m[1] || m[2]).replace(",", "."));
    if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

function parsePayer(subject: string, text: string) {
  const s = subject.match(/\bda\s+(.{2,60}?)\s*$/i) || text.match(/(?:^|\n)\s*([^\n]{2,60}?)\s+ti ha inviato/i) || text.match(/(?:^|\n)\s*([^\n]{2,60}?)\s+sent you/i);
  return s ? s[1].trim() : "";
}

async function handleMessage(client?, parsed?, key?: string) {
  const subject = String(parsed?.subject || "");
  const text = String(parsed?.text || "").slice(0, 4000);
  const head = `${subject}\n${text.slice(0, 1500)}`;
  if (!looksLikeRealPaypal(parsed)) return { note: "non firmata PayPal" };
  if (!RECEIVED_RE.test(head) || SENT_BY_ME_RE.test(subject)) return { note: "non è un pagamento ricevuto" };
  const amounts = [...parseAmounts(subject), ...parseAmounts(text.slice(0, 2000))].filter((n, i, a) => a.indexOf(n) === i);
  if (!amounts.length) return { note: "importo non trovato" };
  const payerName = parsePayer(subject, text);
  const { matchPayment } = require("./shopPayments") as typeof import("./shopPayments");
  for (const amountEur of amounts) {
    const res: any = await matchPayment(client, { amountEur, payerName, mailKey: String(key), mailDate: parsed?.date });
    if (res) return { amounts, matchedOrderId: res.orderId, note: res.ambiguous ? "più ordini uguali: decide lo staff" : res.auto ? "confermato" : "allo staff" };
  }
  return { amounts, note: "nessun ordine con questo importo" };
}

async function checkPaypalInbox(client?) {
  const { isPaypalMailConfigured } = require("./shopPayments") as typeof import("./shopPayments");
  const configured = isPaypalMailConfigured();
  if (!loggedBoot) {
    loggedBoot = true;
    global.logger?.info?.(
      configured
        ? "[PAYPAL MAIL] controllo casella attivo (ogni minuto)"
        : "[PAYPAL MAIL] disattivo: mancano PAYPAL_IMAP_USER/PASS nel processo",
    );
  }
  if (running) return;
  if (!configured) return;
  /* bot-workers usa un client REST senza gateway: isReady non c'è → va bene lo stesso */
  if (typeof client?.isReady === "function" && !client.isReady()) {
    if (Date.now() - lastSkipLogAt > 10 * 60 * 1000) {
      lastSkipLogAt = Date.now();
      global.logger?.warn?.("[PAYPAL MAIL] client Discord non pronto, riprovo tra poco");
    }
    return;
  }
  if (!client) return;
  running = true;
  const { ImapFlow } = require("imapflow") as any;
  const { simpleParser } = require("mailparser") as any;
  const imap = new ImapFlow({
    host: String(process.env.PAYPAL_IMAP_HOST || "imap.gmail.com"),
    port: Number(process.env.PAYPAL_IMAP_PORT) || 993,
    secure: true,
    auth: { user: String(process.env.PAYPAL_IMAP_USER), pass: String(process.env.PAYPAL_IMAP_PASS) },
    logger: false,
  });
  try {
    await imap.connect();
    const lock = await imap.getMailboxLock("INBOX", { readOnly: true });
    try {
      const uids: number[] = (await imap.search({ since: new Date(Date.now() - LOOKBACK_MS), from: "paypal" }, { uid: true })) || [];
      for (const uid of uids.slice(-60)) {
        const meta = await imap.fetchOne(String(uid), { envelope: true }, { uid: true });
        const key = String(meta?.envelope?.messageId || `uid:${imap.mailbox?.uidValidity}:${uid}`).slice(0, 200);
        if (await PaypalMailSeen.exists({ key })) continue;
        const full = await imap.fetchOne(String(uid), { source: true }, { uid: true });
        const parsed = await simpleParser(full.source);
        const out: any = await handleMessage(client, parsed, key).catch((err) => ({ note: `errore: ${String(err?.message || err).slice(0, 120)}` }));
        await PaypalMailSeen.create({ key, amounts: out.amounts || [], matchedOrderId: out.matchedOrderId || "", note: out.note || "" }).catch(() => null);
        if (out.matchedOrderId) global.logger?.info?.(`[PAYPAL MAIL] ordine ${out.matchedOrderId}: ${out.note}`);
      }
    } finally {
      lock.release();
    }
    await imap.logout().catch(() => null);
  } catch (err) {
    if (Date.now() - lastErrorLogAt > 30 * 60 * 1000) {
      lastErrorLogAt = Date.now();
      global.logger?.warn?.("[PAYPAL MAIL] non riesco a leggere la casella:", err?.message || err);
    }
    try {
      imap.close();
    } catch (_) {}
  } finally {
    running = false;
  }
}

function startPaypalMailWatcher(client?) {
  const tick = () => void checkPaypalInbox(client);
  setTimeout(tick, 15_000).unref?.();
  setInterval(tick, 60_000).unref?.();
}

export = { startPaypalMailWatcher, checkPaypalInbox, parseAmounts, parsePayer, looksLikeRealPaypal, handleMessage };
