#!/usr/bin/env node
import { execSync } from "child_process";
const env = execSync("pm2 env 9", { encoding: "utf8" });
const token = env
  .split("\n")
  .find((l) => l.startsWith("DISCORD_TOKEN_OFFICIAL:"))
  ?.replace("DISCORD_TOKEN_OFFICIAL: ", "")
  .trim();
const id = "1522558195439239279";
const name = "⁰⁷・　　　　　PRIVATE　　　　　・";

const get = await fetch(`https://discord.com/api/v10/channels/${id}`, {
  headers: { Authorization: `Bot ${token}` },
});
const cur = await get.json();
console.log("current", JSON.stringify(cur.name));
if (cur.name === name) {
  console.log("already ok");
  process.exit(0);
}

for (let i = 0; i < 8; i++) {
  const r = await fetch(`https://discord.com/api/v10/channels/${id}`, {
    method: "PATCH",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 200) {
    console.log("ok", JSON.stringify(j.name));
    process.exit(0);
  }
  const wait = Math.ceil(Number(j.retry_after || 15) * 1000) + 500;
  console.log(r.status, "retry in", wait, "ms");
  await new Promise((r) => setTimeout(r, wait));
}
console.log("give up");
process.exit(1);
