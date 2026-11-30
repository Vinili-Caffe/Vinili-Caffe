#!/usr/bin/env node
/** One-shot: applica category numbering con sidePad fisso (default 1) a tutte le categorie main. */
import { execSync } from "child_process";
import { readFileSync } from "fs";

const env = execSync("pm2 env 9", { encoding: "utf8" });
const token =
  env.split("\n").find((l) => l.startsWith("DISCORD_TOKEN_OFFICIAL:"))?.replace("DISCORD_TOKEN_OFFICIAL: ", "").trim() ||
  env.split("\n").find((l) => l.startsWith("DISCORD_TOKEN:"))?.replace("DISCORD_TOKEN: ", "").trim() ||
  "";
if (!token) {
  console.error("no token");
  process.exit(1);
}

const cfg = JSON.parse(readFileSync("/opt/bot/bots-ts/src/Vinili/config.json", "utf8"));
const catCfg = cfg.categoryNumbering || {};
const padChar = String(catCfg.invisibleSpace || "\u3000").slice(0, 1) || "\u3000";
const sidePad = Math.max(0, Math.min(4, Number(catCfg.centerSidePad ?? 1)));
const minDigits = Math.max(1, Number(catCfg.minDigits || 2));
const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
const guild = "1329080093599076474";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function toSuper(n) {
  return String(n)
    .padStart(minDigits, "0")
    .split("")
    .map((d) => SUP[d] || d)
    .join("");
}
function extractCore(name) {
  let s = String(name || "");
  s = s.replace(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/, "");
  s = s.replace(/[\u3000\u3164\u2800\u115F\u1160\u200B\u200C\u200D\uFEFF]/g, " ");
  s = s.replace(/^[・·•‧.\s]+/, "").replace(/[・·•‧.\s]+$/, "");
  return s.replace(/\s+/g, " ").trim();
}

const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/channels`, {
  headers: { Authorization: `Bot ${token}` },
});
const chs = await res.json();
if (!Array.isArray(chs)) {
  console.error("channels fetch failed", chs);
  process.exit(1);
}
const cats = chs
  .filter((c) => c.type === 4)
  .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.id).localeCompare(String(b.id)));

console.log({ sidePad, categories: cats.length });

let idx = 1;
for (const c of cats) {
  if (/tickets/i.test(c.name)) {
    /* tickets: solo pad laterale 1, prefisso dedicato se già ⁰⁰ */
    const coreDisplay = extractCore(c.name).replace(/ +/g, padChar) || "TICKETS";
    const name = `⁰⁰・${padChar.repeat(sidePad)}${coreDisplay}${padChar.repeat(sidePad)}・`.slice(0, 100);
    if (name === c.name) {
      console.log("ok tickets", c.id, JSON.stringify(name));
      continue;
    }
    const patch = await fetch(`https://discord.com/api/v10/channels/${c.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await patch.json().catch(() => ({}));
    console.log(patch.status, "tickets", c.id, JSON.stringify(c.name), "->", JSON.stringify(data.name || data.message));
    await sleep(2500);
    continue;
  }

  const coreDisplay = extractCore(c.name).replace(/ +/g, padChar);
  if (!coreDisplay) continue;
  const prefix = toSuper(idx++);
  const name = `${prefix}・${padChar.repeat(sidePad)}${coreDisplay}${padChar.repeat(sidePad)}・`.slice(0, 100);
  if (name === c.name) {
    console.log("ok", c.id, JSON.stringify(name));
    continue;
  }
  const patch = await fetch(`https://discord.com/api/v10/channels/${c.id}`, {
    method: "PATCH",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const data = await patch.json().catch(() => ({}));
  console.log(patch.status, c.id, JSON.stringify(c.name), "->", JSON.stringify(data.name || data.message));
  await sleep(2500);
}
