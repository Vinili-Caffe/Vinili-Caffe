#!/usr/bin/env node
import { execSync } from "child_process";

const env = execSync("pm2 env 9", { encoding: "utf8" });
const token = env
  .split("\n")
  .find((l) => l.startsWith("DISCORD_TOKEN_OFFICIAL:"))
  ?.replace("DISCORD_TOKEN_OFFICIAL: ", "")
  .trim();
const guild = "1329080093599076474";
const BLOGGER = "1557507157899878533";
const FORUM = "1557691952840056882";

const rules = await (
  await fetch(`https://discord.com/api/v10/guilds/${guild}/auto-moderation/rules`, {
    headers: { Authorization: `Bot ${token}` },
  })
).json();

for (const rule of rules) {
  if (!String(rule.name || "").startsWith("[VC] ")) continue;
  const roles = [...new Set([...(rule.exempt_roles || []).map(String), BLOGGER])];
  const channels = [...new Set([...(rule.exempt_channels || []).map(String), FORUM])];
  const body = {
    name: rule.name,
    event_type: rule.event_type,
    trigger_type: rule.trigger_type,
    trigger_metadata: rule.trigger_metadata || {},
    actions: rule.actions,
    enabled: rule.enabled,
    exempt_roles: roles,
    exempt_channels: channels,
  };
  const res = await fetch(`https://discord.com/api/v10/guilds/${guild}/auto-moderation/rules/${rule.id}`, {
    method: "PATCH",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  console.log(
    res.status,
    rule.name,
    "roles",
    (j.exempt_roles || []).includes(BLOGGER),
    "forum",
    (j.exempt_channels || []).includes(FORUM),
  );
  await new Promise((r) => setTimeout(r, 800));
}
