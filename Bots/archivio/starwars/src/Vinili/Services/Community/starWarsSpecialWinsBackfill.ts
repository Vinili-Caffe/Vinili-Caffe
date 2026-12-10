/**
 * One-shot: somma le vittorie speciali Discord a quizCorrectTotal (“Minigames vinti”).
 * Fonte: profile.events.starwars.rewardLog (ultime ~40 grant). La chat non tiene i win
 * (board/annunci vengono ripuliti).
 */
"use strict";

const __path = require("path") as typeof import("path");
const __eventCoreVinili = (rel: string) => __path.join(__path.resolve(__dirname, "../../../../../../src/Vinili"), rel);

const { ActivityUserProfile } = require(__eventCoreVinili("Community/schemas/communitySchemas"));
const { getBotState, setBotState } = require(__eventCoreVinili("../shared/botState/botStateStore")) as typeof import("../../../../../../src/shared/botState/botStateStore");
const { ROOT } = require("./starWarsEventWalletService") as typeof import("./starWarsEventWalletService");
const { isStarWarsSpecialDiscordType } = require("../../Utils/Minigames/starWarsMinigameHooks") as typeof import("../../Utils/Minigames/starWarsMinigameHooks");

const FLAG_KEY = "swSpecialEventWinsBackfill.v4";
/** Prima del fix live (~14:43 Rome del 9): evita doppio conteggio. */
const UNTIL_MS = Date.parse("2026-12-09T13:40:00.000Z");

const REASON_ALIASES = Object.freeze({
  convoglio_escort: "convoglio",
  deck_pg: "pg",
  deck_relic: "reliquie",
});

function normalizeId(v?) {
  return String(v || "").trim();
}

function resolveSpecialReason(raw?) {
  const r = normalizeId(raw);
  if (!r) return null;
  const mapped = REASON_ALIASES[r] || r;
  if (!isStarWarsSpecialDiscordType(mapped)) return null;
  return mapped;
}

function entryAtMs(entry?) {
  const t = Date.parse(String(entry?.at || ""));
  return Number.isFinite(t) ? t : 0;
}

/**
 * Conta dal rewardLog le grant speciali con timestamp < UNTIL_MS e le somma a quizCorrectTotal.
 */
async function backfillSpecialDiscordWinsIntoEventTotal(client?, opts: { guildId?: string | null; force?: boolean } = {}) {
  if (!opts.force) {
    const done = await getBotState(FLAG_KEY, null).catch(() => null);
    if (done) return { ok: true, skipped: true, done };
  }

  let guildId = normalizeId(opts.guildId);
  if (!guildId) {
    try {
      guildId = normalizeId(client?.config?.mainGuildId);
    } catch (_) {}
  }
  if (!guildId) {
    try {
      const IDs = require(__eventCoreVinili("Config/ids"));
      guildId = normalizeId(IDs.guilds?.main);
    } catch (_) {}
  }
  if (!guildId) return { ok: false, error: "no_guild" };

  global.logger?.info?.("[SW MG] backfill speciali → Minigames vinti: scan rewardLog…");

  const cursor = ActivityUserProfile.find({
    guildId,
    [`${ROOT}.rewardLog.0`]: { $exists: true },
  })
    .select(`userId ${ROOT}.rewardLog ${ROOT}.quizCorrectTotal`)
    .lean()
    .cursor();

  const byKind: Record<string, number> = {};
  let users = 0;
  let wins = 0;
  let scanned = 0;
  const nowIso = new Date().toISOString();

  for await (const doc of cursor) {
    scanned += 1;
    const uid = normalizeId(doc?.userId);
    const log = Array.isArray(doc?.profile?.events?.starwars?.rewardLog)
      ? doc.profile.events.starwars.rewardLog
      : [];
    let add = 0;
    for (const entry of log) {
      if (entryAtMs(entry) >= UNTIL_MS) continue;
      const kind = resolveSpecialReason(entry?.reason);
      if (!kind) continue;
      add += 1;
      byKind[kind] = (byKind[kind] || 0) + 1;
    }
    if (add < 1 || !uid) continue;
    const ok = await ActivityUserProfile.updateOne(
      { guildId, userId: uid },
      {
        $inc: { [`${ROOT}.quizCorrectTotal`]: add },
        $set: { [`${ROOT}.updatedAt`]: nowIso },
      },
    ).catch((err?) => {
      global.logger?.warn?.(`[SW MG] backfill user=${uid}:`, err?.message || err);
      return null;
    });
    if (ok) {
      users += 1;
      wins += add;
    }
    if (scanned % 200 === 0) {
      global.logger?.info?.(`[SW MG] backfill rewardLog… scanned=${scanned} users+=${users} wins+=${wins}`);
    }
  }

  const summary = {
    at: nowIso,
    untilMs: UNTIL_MS,
    source: "rewardLog",
    scanned,
    users,
    wins,
    byKind,
  };
  await setBotState(FLAG_KEY, summary).catch(() => null);
  global.logger?.info?.(
    `[SW MG] backfill speciali ok: +${wins} win su ${users} utenti · ${JSON.stringify(byKind)}`,
  );
  return { ok: true, skipped: false, ...summary };
}

export = {
  FLAG_KEY,
  backfillSpecialDiscordWinsIntoEventTotal,
};
