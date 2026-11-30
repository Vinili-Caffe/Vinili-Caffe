#!/usr/bin/env node
import { execSync } from "child_process";
import { MongoClient } from "mongodb";

const envDump = execSync("pm2 env 9", { encoding: "utf8" });
function envVal(key) {
  const line = envDump.split("\n").find((l) => l.startsWith(`${key}:`));
  return line ? line.slice(key.length + 1).trim() : "";
}
const token = envVal("DISCORD_TOKEN_OFFICIAL") || envVal("DISCORD_TOKEN") || envVal("VINYLS_TOKEN");
const mongo = envVal("MONGODB_URI") || envVal("MONGO_URL") || process.env.MONGODB_URI || "";
if (!token) {
  console.error("no token");
  process.exit(1);
}

const GUILD = "1329080093599076474";
const PARENTS = ["1442569260059725844", "1442569262689554444"];
const DEST = new Set(["1576717029002576084", "1576716909540417827", "1576718119139803267"]);
const API = "https://discord.com/api/v10";

async function get(path) {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bot ${token}`, "User-Agent": "ViniliFindThreads/1.0" },
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 400) };
  }
  return { status: res.status, data };
}

console.log("=== parent channels ===");
for (const parent of PARENTS) {
  const { status, data } = await get(`/channels/${parent}`);
  console.log(parent, status, data?.name, "type=", data?.type, "guild=", data?.guild_id);
}

console.log("\n=== guild active threads (filtered) ===");
{
  const { status, data } = await get(`/guilds/${GUILD}/threads/active`);
  console.log("status", status, "count", data?.threads?.length ?? 0);
  if (status !== 200) console.log(JSON.stringify(data).slice(0, 400));
  for (const t of data?.threads || []) {
    const parent = String(t.parent_id || "");
    const name = String(t.name || "");
    if (!PARENTS.includes(parent) && !/partner|blogger|pm|cmds|manager|staff/i.test(name)) continue;
    console.log(
      `  ${t.id} | parent=${parent} | ${name} | msgs=${t.message_count ?? "?"} archived=${Boolean(t.thread_metadata?.archived)}`,
    );
  }
  console.log("--- all under staff parents ---");
  for (const t of data?.threads || []) {
    if (!PARENTS.includes(String(t.parent_id || ""))) continue;
    console.log(`  ${t.id} | parent=${t.parent_id} | ${t.name} | msgs=${t.message_count ?? "?"}`);
  }
}

for (const parent of PARENTS) {
  for (const kind of ["public", "private"]) {
    console.log(`\n=== archived ${kind} under ${parent} ===`);
    let before = null;
    for (let page = 0; page < 20; page += 1) {
      const q = before
        ? `/channels/${parent}/threads/archived/${kind}?limit=100&before=${encodeURIComponent(before)}`
        : `/channels/${parent}/threads/archived/${kind}?limit=100`;
      const { status, data } = await get(q);
      const threads = data?.threads || [];
      console.log(`page ${page} → ${status} count=${threads.length} has_more=${data?.has_more}`);
      if (status !== 200) console.log(JSON.stringify(data).slice(0, 300));
      for (const t of threads) {
        console.log(
          `  ${t.id} | ${t.name} | msgs=${t.message_count ?? "?"} archive_ts=${t.thread_metadata?.archive_timestamp || "?"}`,
        );
      }
      if (!threads.length) break;
      before = threads[threads.length - 1]?.thread_metadata?.archive_timestamp || null;
      if (!before || !data?.has_more) break;
    }
  }
}

console.log("\n=== BotState via Mongo ===");
if (!mongo) {
  console.log("no mongo uri in pm2 env");
} else {
  const client = new MongoClient(mongo);
  await client.connect();
  try {
    const db = client.db();
    const cols = await db.listCollections().toArray();
    console.log(
      "collections sample:",
      cols.map((c) => c.name).filter((n) => /global|setting|state|guild|feature|bot/i.test(n)),
    );
    for (const name of cols.map((c) => c.name)) {
      if (!/global|setting|state|guild|feature|bot|ticket/i.test(name)) continue;
      const hits = await db
        .collection(name)
        .find({
          $or: [
            { staffChatPmThreadId: { $exists: true } },
            { staffChatBloggerThreadId: { $exists: true } },
            { staffCmdsPmThreadId: { $exists: true } },
            { "staffChatThreadIds.pm": { $exists: true } },
            { "value.staffChatThreadIds.pm": { $exists: true } },
          ],
        })
        .limit(5)
        .toArray();
      for (const h of hits) {
        const pmChat = h.staffChatPmThreadId || h.staffChatThreadIds?.pm || h.value?.staffChatThreadIds?.pm;
        const blog = h.staffChatBloggerThreadId || h.staffChatThreadIds?.blogger || h.value?.staffChatThreadIds?.blogger;
        const pmCmds = h.staffCmdsPmThreadId || h.staffCmdsThreadIds?.pm || h.value?.staffCmdsThreadIds?.pm;
        console.log(name, h._id, {
          pmChat,
          blog,
          pmCmds,
          destAlready: {
            pmChat: DEST.has(String(pmChat || "")),
            blog: DEST.has(String(blog || "")),
            pmCmds: DEST.has(String(pmCmds || "")),
          },
        });
      }
    }
  } finally {
    await client.close();
  }
}
