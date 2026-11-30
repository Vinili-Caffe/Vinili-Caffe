#!/usr/bin/env node
/**
 * Importa la cronologia dei thread staff (chat PM, chat blogger, cmds PM)
 * nei canali dedicati via webhook (username+avatar originali).
 *
 * Uso sulla VPS:
 *   node tools/migrateStaffThreadHistory.mjs            # dry-run
 *   node tools/migrateStaffThreadHistory.mjs --apply --fast --wipe-dest
 *   node tools/migrateStaffThreadHistory.mjs --apply --concurrency=8
 *
 * Env: DISCORD_TOKEN (o VINYLS_TOKEN / BOT_TOKEN), MONGODB_URI
 */
import { MongoClient } from "mongodb";

const APPLY = process.argv.includes("--apply");
const DELETE_SOURCES = process.argv.includes("--delete-sources");
const WIPE_DEST = process.argv.includes("--wipe-dest");
const FAST = process.argv.includes("--fast") || APPLY; // apply è sempre aggressivo
const MONGO = String(process.env.MONGODB_URI || process.env.MONGO_URL || "mongodb://127.0.0.1:27017/test").trim();
const TOKEN = String(
  process.env.DISCORD_TOKEN || process.env.VINYLS_TOKEN || process.env.BOT_TOKEN || "",
).trim();

const DEST = {
  chatPm: "1576717029002576084",
  chatBlogger: "1576716909540417827",
  cmdsPm: "1576718119139803267",
};

/** Thread attivi recuperati sotto staffers/staff-cmds (non più in BotState dopo seed canali). */
const KNOWN_SOURCES = {
  chatPm: "1519339368106426388",
  chatBlogger: "1566461358206226624",
  cmdsPm: "1519339367162839081",
};

function argValue(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : "";
}

const CONCURRENCY = Math.max(1, Math.min(20, Number(argValue("concurrency") || (FAST ? 2 : 1))));
const API = "https://discord.com/api/v10";
const WEBHOOK_NAME = "VC Staff History Migrate";

if (!TOKEN) {
  console.error("Manca DISCORD_TOKEN / VINYLS_TOKEN / BOT_TOKEN");
  process.exit(1);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Rate limiter per destinazione (~5 msg / 5s = tetto Discord canale). */
function makeChannelLimiter(max = 5, refillMs = 5000) {
  const state = { tokens: max, last: Date.now(), max, refillMs };
  return async function take() {
    for (;;) {
      const now = Date.now();
      const elapsed = now - state.last;
      if (elapsed > 0) {
        state.tokens = Math.min(state.max, state.tokens + (elapsed / state.refillMs) * state.max);
        state.last = now;
      }
      if (state.tokens >= 1) {
        state.tokens -= 1;
        return;
      }
      await sleep(40);
    }
  };
}

async function api(method, path, body, opts = {}) {
  const headers = {
    Authorization: `Bot ${TOKEN}`,
    "User-Agent": "ViniliStaffMigrate/1.0",
  };
  let payload = undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const res = await fetch(`${API}${path}`, { method, headers, body: payload });
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      const wait = Math.ceil(Number(j.retry_after || 1) * 1000) + 50;
      console.warn(`  rate-limit ${wait}ms`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (opts.allowStatuses?.includes(res.status)) return { ok: false, status: res.status, data: null };
      throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
    }
    if (res.status === 204) return { ok: true, status: 204, data: null };
    return { ok: true, status: res.status, data: await res.json() };
  }
  throw new Error(`${method} ${path} → troppi 429`);
}

async function fetchAllMessages(channelId) {
  const all = [];
  let before = null;
  for (;;) {
    const q = before ? `?limit=100&before=${before}` : "?limit=100";
    const { data } = await api("GET", `/channels/${channelId}/messages${q}`);
    const batch = Array.isArray(data) ? data : [];
    if (!batch.length) break;
    all.push(...batch);
    before = batch[batch.length - 1].id;
    if (batch.length < 100) break;
  }
  all.sort((a, b) => Number(BigInt(a.id) - BigInt(b.id)));
  return all;
}

async function wipeChannel(channelId, label) {
  console.log(`  wipe dest ${label} (${channelId})…`);
  let wiped = 0;
  for (;;) {
    const { data } = await api("GET", `/channels/${channelId}/messages?limit=100`);
    const batch = Array.isArray(data) ? data : [];
    if (!batch.length) break;
    const ids = batch.map((m) => m.id);
    // bulk-delete richiede 2–100 id e messaggi < 14gg
    while (ids.length) {
      const chunk = ids.splice(0, 100);
      if (chunk.length === 1) {
        await api("DELETE", `/channels/${channelId}/messages/${chunk[0]}`, undefined, { allowStatuses: [404] });
        wiped += 1;
      } else {
        await api("POST", `/channels/${channelId}/messages/bulk-delete`, { messages: chunk }, { allowStatuses: [404] });
        wiped += chunk.length;
      }
    }
    console.log(`  … wiped ~${wiped}`);
  }
  console.log(`  wipe done (~${wiped})`);
}

function isSystemMessage(msg) {
  const t = Number(msg?.type ?? 0);
  if ([6, 7, 8, 9, 10, 11, 12, 18, 21, 22, 23, 24].includes(t)) return true;
  if (!String(msg?.content || "").trim() && !msg?.embeds?.length && !msg?.attachments?.length && !msg?.sticker_items?.length) {
    if (t !== 0 && t !== 19 && t !== 20) return true;
  }
  return false;
}

function truncate(s, n) {
  const t = String(s || "");
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
}

function sanitizeEmbeds(embeds) {
  // Discord rifiuta embed con campi null / url invalidi dopo round-trip
  return (embeds || []).slice(0, 10).map((e) => {
    const out = {};
    if (e.title) out.title = truncate(e.title, 256);
    if (e.description) out.description = truncate(e.description, 4096);
    if (e.url && /^https?:\/\//i.test(e.url)) out.url = e.url;
    if (e.color != null) out.color = e.color;
    if (e.timestamp) out.timestamp = e.timestamp;
    if (e.footer?.text) {
      out.footer = { text: truncate(e.footer.text, 2048) };
      if (e.footer.icon_url && /^https?:\/\//i.test(e.footer.icon_url)) out.footer.icon_url = e.footer.icon_url;
    }
    if (e.author?.name) {
      out.author = { name: truncate(e.author.name, 256) };
      if (e.author.url && /^https?:\/\//i.test(e.author.url)) out.author.url = e.author.url;
      if (e.author.icon_url && /^https?:\/\//i.test(e.author.icon_url)) out.author.icon_url = e.author.icon_url;
    }
    if (e.thumbnail?.url && /^https?:\/\//i.test(e.thumbnail.url)) out.thumbnail = { url: e.thumbnail.url };
    if (e.image?.url && /^https?:\/\//i.test(e.image.url)) out.image = { url: e.image.url };
    if (Array.isArray(e.fields) && e.fields.length) {
      out.fields = e.fields.slice(0, 25).map((f) => ({
        name: truncate(f.name || "\u200b", 256),
        value: truncate(f.value || "\u200b", 1024),
        inline: Boolean(f.inline),
      }));
    }
    return out;
  }).filter((e) => Object.keys(e).length);
}

function buildWebhookBody(msg) {
  const author = msg.author || {};
  const username = truncate(author.global_name || author.username || "Utente", 80) || "Utente";
  const avatarUrl = author.id
    ? author.avatar
      ? `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.png?size=128`
      : `https://cdn.discordapp.com/embed/avatars/${Number(author.discriminator || 0) % 5}.png`
    : undefined;

  let content = String(msg.content || "");
  const embeds = sanitizeEmbeds(msg.embeds);
  const links = (msg.attachments || [])
    .map((a) => String(a.url || "").trim())
    .filter(Boolean)
    .slice(0, 10);
  if (links.length) content = truncate(`${content}\n${links.join("\n")}`.trim(), 2000);

  return {
    content: content.slice(0, 2000) || (embeds.length ? undefined : "*(messaggio vuoto)*"),
    username,
    avatar_url: avatarUrl,
    embeds,
    allowed_mentions: { parse: [] },
  };
}

async function ensureWebhook(channelId) {
  const { data: existing } = await api("GET", `/channels/${channelId}/webhooks`);
  const found = (existing || []).find((w) => String(w.name) === WEBHOOK_NAME && w.token);
  if (found) return found;
  if (!APPLY) return { id: "dry", token: "dry" };
  const { data } = await api("POST", `/channels/${channelId}/webhooks`, {
    name: WEBHOOK_NAME,
  });
  return data;
}

async function sendViaWebhook(webhook, body, takeLimit) {
  // wait=false = fire-and-forget → più veloce
  const path = `/webhooks/${webhook.id}/${webhook.token}`;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (takeLimit) await takeLimit();
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "ViniliStaffMigrate/1.0" },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      const wait = Math.ceil(Number(j.retry_after || 0.5) * 1000) + 40;
      await sleep(wait);
      continue;
    }
    if (res.status === 204 || res.ok) {
      await res.arrayBuffer().catch(() => null);
      return true;
    }
    const text = await res.text().catch(() => "");
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new Error(`webhook send → ${res.status} ${text.slice(0, 300)}`);
    }
    await sleep(250);
  }
  throw new Error("webhook send → troppi 429");
}

async function migratePair(label, sourceId, destId) {
  console.log(`\n=== ${label} ===`);
  console.log(`source=${sourceId} → dest=${destId}`);
  if (!sourceId) {
    console.warn("  SKIP: source thread id mancante");
    return { label, skipped: true, reason: "no_source" };
  }
  if (String(sourceId) === String(destId)) {
    console.warn("  SKIP: source === dest");
    return { label, skipped: true, reason: "source_eq_dest" };
  }
  const source = await api("GET", `/channels/${sourceId}`, undefined, { allowStatuses: [404] });
  if (!source.ok) {
    console.warn("  SKIP: thread sorgente non trovato");
    return { label, skipped: true, reason: "source_404" };
  }
  console.log(`  source name=${source.data?.name || "?"} type=${source.data?.type}`);
  const dest = await api("GET", `/channels/${destId}`);
  if (!dest.ok) throw new Error(`destinazione ${destId} non trovata`);

  if (APPLY && WIPE_DEST) await wipeChannel(destId, label);

  const messages = await fetchAllMessages(sourceId);
  const usable = messages.filter((m) => !isSystemMessage(m));
  console.log(
    `  messaggi totali=${messages.length} da_migrare=${usable.length} mode=${APPLY ? "APPLY" : "DRY"} concurrency=${CONCURRENCY}`,
  );

  if (!APPLY) {
    console.log(`  dry-run: nessun webhook inviato`);
    return { label, sourceId, destId, total: messages.length, migrated: usable.length, failed: 0, dry: true };
  }

  const webhook = await ensureWebhook(destId);
  const takeLimit = makeChannelLimiter(5, 5000);
  const t0 = Date.now();
  let sent = 0;
  let failed = 0;
  // Finestre piccole per canale: limite Discord ~1 msg/s; i 3 canali girano in parallelo.
  for (let i = 0; i < usable.length; i += CONCURRENCY) {
    const slice = usable.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      slice.map((msg) => sendViaWebhook(webhook, buildWebhookBody(msg), takeLimit)),
    );
    for (let j = 0; j < results.length; j += 1) {
      if (results[j].status === "fulfilled") sent += 1;
      else {
        failed += 1;
        console.warn(`  [${label}] FAIL ${slice[j].id}:`, results[j].reason?.message || results[j].reason);
      }
    }
    if ((sent + failed) % 50 < CONCURRENCY || sent + failed === usable.length) {
      const rate = ((sent + failed) / ((Date.now() - t0) / 1000)).toFixed(1);
      console.log(`  [${label}] … ${sent + failed}/${usable.length} ok=${sent} fail=${failed} ${rate}/s`);
    }
  }

  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`  [${label}] done sent=${sent} failed=${failed} in ${secs}s`);
  return { label, sourceId, destId, total: messages.length, migrated: sent, failed };
}

async function deleteSourceThread(sourceId, label) {
  if (!DELETE_SOURCES || !APPLY || !sourceId) return;
  if (Object.values(DEST).includes(String(sourceId))) {
    console.warn(`  non cancello ${label}: id è un canale destinazione`);
    return;
  }
  console.log(`  delete source thread ${sourceId} (${label})…`);
  await api("DELETE", `/channels/${sourceId}`, undefined, { allowStatuses: [404] });
}

async function loadThreadIdsFromMongo() {
  const client = new MongoClient(MONGO);
  await client.connect();
  try {
    const db = client.db();
    const collNames = await db.listCollections().toArray();
    const names = collNames.map((c) => c.name);
    let doc = null;
    for (const name of names) {
      doc = await db.collection(name).findOne(
        { staffChatPmThreadId: { $exists: true } },
        {
          projection: {
            staffChatPmThreadId: 1,
            staffChatBloggerThreadId: 1,
            staffCmdsPmThreadId: 1,
          },
        },
      );
      if (doc) {
        console.log(`thread ids found in collection ${name}`);
        break;
      }
    }
    return {
      chatPm: doc?.staffChatPmThreadId ? String(doc.staffChatPmThreadId) : "",
      chatBlogger: doc?.staffChatBloggerThreadId ? String(doc.staffChatBloggerThreadId) : "",
      cmdsPm: doc?.staffCmdsPmThreadId ? String(doc.staffCmdsPmThreadId) : "",
    };
  } finally {
    await client.close();
  }
}

function pickSource(cliKey, mongoVal, knownVal) {
  const fromCli = argValue(cliKey);
  if (/^\d{16,22}$/.test(fromCli)) return fromCli;
  if (/^\d{16,22}$/.test(knownVal) && String(knownVal) !== String(mongoVal)) return knownVal;
  if (/^\d{16,22}$/.test(knownVal) && Object.values(DEST).includes(String(mongoVal))) return knownVal;
  if (/^\d{16,22}$/.test(String(mongoVal || "")) && !Object.values(DEST).includes(String(mongoVal))) {
    return String(mongoVal);
  }
  return knownVal || String(mongoVal || "");
}

async function main() {
  console.log(
    `migrateStaffThreadHistory mode=${APPLY ? "APPLY" : "DRY_RUN"} wipe=${WIPE_DEST} concurrency=${CONCURRENCY} deleteSources=${DELETE_SOURCES}`,
  );
  let mongoIds = { chatPm: "", chatBlogger: "", cmdsPm: "" };
  try {
    mongoIds = await loadThreadIdsFromMongo();
  } catch (err) {
    console.warn("Mongo load fallita (uso source espliciti/known):", err?.message || err);
  }
  console.log("BotState thread ids:", mongoIds);

  const ids = {
    chatPm: pickSource("source-chat-pm", mongoIds.chatPm, KNOWN_SOURCES.chatPm),
    chatBlogger: pickSource("source-chat-blogger", mongoIds.chatBlogger, KNOWN_SOURCES.chatBlogger),
    cmdsPm: pickSource("source-cmds-pm", mongoIds.cmdsPm, KNOWN_SOURCES.cmdsPm),
  };
  console.log("Resolved source ids:", ids);

  // I 3 canali in parallelo: il rate-limit Discord è per-canale → ~3× sul wall-time.
  console.log("Avvio 3 migrazioni in parallelo…");
  const results = await Promise.all([
    migratePair("chat PM → partners", ids.chatPm, DEST.chatPm),
    migratePair("chat blogger → bloggers", ids.chatBlogger, DEST.chatBlogger),
    migratePair("cmds PM → partner cmds", ids.cmdsPm, DEST.cmdsPm),
  ]);

  if (DELETE_SOURCES && APPLY) {
    console.log("\n=== cleanup source threads ===");
    for (const r of results) {
      if (r?.skipped || r?.failed) continue;
      await deleteSourceThread(r.sourceId, r.label);
    }
  }

  console.log("\nSUMMARY", JSON.stringify(results, null, 2));
  if (!APPLY) console.log("\nDry-run only. Rilancia con --apply per scrivere.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
