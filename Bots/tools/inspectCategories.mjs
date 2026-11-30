#!/usr/bin/env node
import { execSync } from "child_process";

const env = execSync("pm2 env 9", { encoding: "utf8" });
const token =
  env.split("\n").find((l) => l.startsWith("DISCORD_TOKEN_OFFICIAL:"))?.replace("DISCORD_TOKEN_OFFICIAL: ", "").trim() ||
  "";
const guild = "1329080093599076474";
const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/channels`, {
  headers: { Authorization: `Bot ${token}` },
});
const chs = await res.json();
for (const c of chs) {
  if (c.type !== 4) continue;
  const n = String(c.name || "");
  if (!/partner|blogger|manager|staff/i.test(n)) continue;
  console.log("---");
  console.log("id:", c.id);
  console.log("name:", JSON.stringify(n));
  console.log(
    "chars:",
    [...n].map((ch) => `${ch} U+${ch.codePointAt(0).toString(16).toUpperCase()}`).join(" | "),
  );
}
