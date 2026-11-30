#!/usr/bin/env node
/**
 * Allinea PARTNER MANAGER al pad del numbering bot (centerSidePad=3 + ideographic tra parole).
 */
import { execSync } from "child_process";
import { readFileSync } from "fs";

const env = execSync("pm2 env 9", { encoding: "utf8" });
const token =
  env.split("\n").find((l) => l.startsWith("DISCORD_TOKEN_OFFICIAL:"))?.replace("DISCORD_TOKEN_OFFICIAL: ", "").trim() ||
  "";
if (!token) {
  console.error("no token");
  process.exit(1);
}

const cfg = JSON.parse(readFileSync("/opt/bot/bots-ts/src/Vinili/config.json", "utf8"));
const catCfg = cfg.categoryNumbering || {};
const padChar = String(catCfg.invisibleSpace || "\u3000").slice(0, 1) || "\u3000";
const sidePad = Math.max(0, Math.min(6, Number(catCfg.centerSidePad ?? 3)));
const minFrame = Math.max(4, Math.min(20, Number(catCfg.centerInnerSlots || 9)));

const guild = "1329080093599076474";
const CATEGORY_ID = "1576721165517463653";

const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/channels`, {
  headers: { Authorization: `Bot ${token}` },
});
const chs = await res.json();
const cats = chs.filter((c) => c.type === 4);
function extractCore(name) {
  let s = String(name || "");
  s = s.replace(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/, "");
  s = s.replace(/[\u3000\u3164\u2800\u115F\u1160\u200B\u200C\u200D\uFEFF]/g, " ");
  s = s.replace(/^[・·•‧.\s]+/, "").replace(/[・·•‧.\s]+$/, "");
  return s.replace(/\s+/g, " ").trim();
}
let maxCoreLen = 0;
for (const c of cats) {
  if (/tickets/i.test(c.name)) continue;
  const core = extractCore(c.name);
  if (core) maxCoreLen = Math.max(maxCoreLen, [...core.replace(/ +/g, padChar)].length);
}
const frameWidth = Math.max(maxCoreLen, minFrame);

const target = cats.find((c) => c.id === CATEGORY_ID);
const prefix = String(target?.name || "").match(/^[⁰¹²³⁴⁵⁶⁷⁸⁹]+/)?.[0] || "¹⁰";
const coreDisplay = extractCore(target?.name || "PARTNER MANAGER").replace(/ +/g, padChar);
const coreLen = [...coreDisplay].length;
const extra = Math.max(0, frameWidth - coreLen);
const left = sidePad + Math.floor(extra / 2);
const right = sidePad + (extra - Math.floor(extra / 2));
const name = `${prefix}・${padChar.repeat(left)}${coreDisplay}${padChar.repeat(right)}・`.slice(0, 100);

const patch = await fetch(`https://discord.com/api/v10/channels/${CATEGORY_ID}`, {
  method: "PATCH",
  headers: {
    Authorization: `Bot ${token}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ name }),
});
const data = await patch.json();
console.log("status", patch.status);
console.log("name", JSON.stringify(data.name));
console.log("sidePad", sidePad, "frame", frameWidth, "left", left, "right", right);
