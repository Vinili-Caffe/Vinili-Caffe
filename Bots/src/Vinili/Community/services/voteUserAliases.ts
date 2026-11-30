/**
 * Alias voto Top.gg/Discadia: se qualcuno vota ancora col Discord ID vecchio
 * dopo un transfer account, i reward vanno al nuovo ID.
 */
const { getBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");

const STATE_KEY = "voteUserAliases.v1";

/** Seed noti (transfer Lu OLD→NEW). Estendibile via BotState. */
const STATIC_VOTE_USER_ALIASES: Record<string, string> = {
  "1397724990694101083": "1518584663801598244",
};

function isSnowflake(id?) {
  return /^\d{17,22}$/.test(String(id || "").trim());
}

async function resolveVoteRewardUserId(userId?) {
  const uid = String(userId || "").trim();
  if (!isSnowflake(uid)) return uid;
  const staticTo = STATIC_VOTE_USER_ALIASES[uid];
  if (isSnowflake(staticTo) && staticTo !== uid) return staticTo;
  try {
    const map = await getBotState(STATE_KEY, null);
    const to = map && typeof map === "object" ? String((map as any)[uid] || "").trim() : "";
    if (isSnowflake(to) && to !== uid) return to;
  } catch {
    /* ignore */
  }
  return uid;
}

export = {
  STATE_KEY,
  STATIC_VOTE_USER_ALIASES,
  resolveVoteRewardUserId,
};
