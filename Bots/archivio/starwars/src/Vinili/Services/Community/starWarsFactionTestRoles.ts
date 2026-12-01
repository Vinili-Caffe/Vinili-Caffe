/**
 * Sincronizza ruoli Discord fazione + partecipante dallo smistamento in DB.
 * Main only. Nomi Discord stagionali in inglese (Republic / Separatists, …).
 */
"use strict";

const __path = require("path") as typeof import("path");
const __eventCoreVinili = (rel: string) => __path.join(__path.resolve(__dirname, "../../../../../../src/Vinili"), rel);

const { ActivityUserProfile } = require(__eventCoreVinili("Community/schemas/communitySchemas"));
const IDs = require(__eventCoreVinili("Config/ids"));

const SW_FACTION_PATH = "profile.events.starwars.factionId";

const FACTION_ROLE_NAMES = Object.freeze({
  repubblica: "༄ Republic",
  separatisti: "༄ Separatists",
  ribellione: "༄ Rebellion",
  impero: "༄ Galactic Empire",
  nuova_repubblica: "༄ New Republic",
  nuovo_ordine: "༄ First Order",
});

/** ID stabili sul main (rename calendario → EN). */
const MAIN_FACTION_ROLE_IDS = Object.freeze({
  repubblica: "1567308320899997708", // ༄ Republic
  separatisti: "1567308282031243386", // ༄ Separatists
});

const FACTION_SLOT = Object.freeze({
  left: Object.freeze(["repubblica", "ribellione", "nuova_repubblica"]),
  right: Object.freeze(["separatisti", "impero", "nuovo_ordine"]),
});

function normalizeId(v?) {
  return String(v || "").trim();
}

function testGuildId() {
  return normalizeId(IDs.guilds?.test);
}

function walletGuildId(client?) {
  try {
    const fromCfg = normalizeId(client?.config?.mainGuildId);
    if (fromCfg) return fromCfg;
  } catch (_) {}
  return normalizeId(IDs.guilds?.main);
}

/** Ruoli evento pubblici: solo main. Il test non riceve più assign automatici. */
function eventGuildIds(client?) {
  return [...new Set([walletGuildId(client)].filter(Boolean))];
}

function normalizeFactionId(factionId?) {
  const f = normalizeId(factionId).toLowerCase();
  if (FACTION_SLOT.left.includes(f)) return "repubblica";
  if (FACTION_SLOT.right.includes(f)) return "separatisti";
  return "";
}

function guildReadyForRoles(guild?) {
  return Boolean(
    guild &&
      typeof guild.members?.fetch === "function" &&
      guild.roles?.cache &&
      typeof guild.roles.cache.get === "function",
  );
}

/** site-api mette stub `partial` in cache: forziamo fetch completo se manca members/roles. */
async function resolveGuildForRoles(client?, guildId?) {
  const gid = normalizeId(guildId);
  if (!client || !gid) return null;
  const cached = client.guilds?.cache?.get?.(gid) || null;
  if (guildReadyForRoles(cached) && !cached.partial) return cached;

  const lite = client.guilds?.fetchLite;
  if (typeof lite === "function") {
    const g = await lite(gid).catch(() => null);
    if (guildReadyForRoles(g)) return g;
  }
  const fetched = await client.guilds?.fetch?.(gid).catch(() => null);
  if (guildReadyForRoles(fetched)) return fetched;
  return guildReadyForRoles(cached) ? cached : null;
}

async function fetchMember(guild?, userId?) {
  const uid = normalizeId(userId);
  if (!guild || !uid) return null;
  const hit = guild.members?.cache?.get?.(uid) || null;
  if (hit?.roles?.cache) return hit;
  if (typeof guild.members?.fetch !== "function") return null;
  const m1 = await guild.members.fetch(uid).catch(() => null);
  if (m1?.roles?.cache) return m1;
  const m2 = await guild.members.fetch({ user: uid, force: true }).catch(() => null);
  return m2?.roles?.cache ? m2 : null;
}

function resolveFactionRoleByName(guild?, factionId?) {
  if (!guild?.roles?.cache) return null;
  const slot = normalizeFactionId(factionId);
  if (!slot) return null;
  try {
    const { resolveFeatureStateNow, EPOCHS } = require("../../Utils/Eventi/starWarsEventCalendar") as typeof import("../../Utils/Eventi/starWarsEventCalendar");
    const { FACTION_SLOT_NAMES } = require("./starWarsCalendarRoleSync") as typeof import("./starWarsCalendarRoleSync");
    const epoch = resolveFeatureStateNow(new Date()).epoch || EPOCHS.CLONE_WARS;
    const names = FACTION_SLOT_NAMES[epoch] || FACTION_SLOT_NAMES[EPOCHS.CLONE_WARS];
    const wantName = String(slot === "repubblica" ? names.left : names.right)
      .normalize("NFC")
      .trim()
      .toLowerCase();
    const aliases =
      slot === "repubblica"
        ? [
            "༄ Republic",
            "༄ Repubblica",
            "༄ Rebellion",
            "༄ Ribellione",
            "༄ New Republic",
            "༄ Nuova Repubblica",
            "Republic",
            "Repubblica",
            "Rebellion",
            "Ribellione",
            "New Republic",
            "Nuova Repubblica",
          ]
        : [
            "༄ Separatists",
            "༄ Separatisti",
            "༄ Galactic Empire",
            "༄ Impero Galattico",
            "༄ First Order",
            "༄ Primo Ordine",
            "Separatists",
            "Separatisti",
            "Galactic Empire",
            "Impero Galattico",
            "First Order",
            "Primo Ordine",
            "Empire",
            "Impero",
          ];
    const wanted = new Set(aliases.map((a?) => String(a).normalize("NFC").trim().toLowerCase()));
    const bareWanted = new Set([...wanted].map((a?) => a.replace(/^༄\s*/u, "").trim()));
    for (const role of guild.roles.cache.values()) {
      const full = String(role?.name || "").normalize("NFC").trim().toLowerCase();
      const bare = full.replace(/^༄\s*/u, "").trim();
      if (wanted.has(full) || bareWanted.has(bare) || full === wantName) {
        return role;
      }
    }
  } catch (_) {}
  /* Fallback ID noti sul main (evita no_role se i nomi sono ancora EN). */
  try {
    const mainId = walletGuildId();
    const gid = normalizeId(guild?.id);
    const byId = MAIN_FACTION_ROLE_IDS[slot];
    if (gid && mainId && gid === mainId && byId) {
      const hit = guild.roles.cache.get(byId) || null;
      if (hit) return hit;
    }
  } catch (_) {}
  const wanted = String(FACTION_ROLE_NAMES[slot] || "")
    .normalize("NFC")
    .trim()
    .toLowerCase();
  if (!wanted) return null;
  return (
    [...guild.roles.cache.values()].find((r?) => {
      const bare = String(r?.name || "")
        .normalize("NFC")
        .replace(/^༄\s*/u, "")
        .trim()
        .toLowerCase();
      const full = String(r?.name || "").normalize("NFC").trim().toLowerCase();
      return full === wanted || bare === wanted.replace(/^༄\s*/u, "").trim();
    }) || null
  );
}

function allFactionRoles(guild?) {
  return {
    repubblica: resolveFactionRoleByName(guild, "repubblica"),
    separatisti: resolveFactionRoleByName(guild, "separatisti"),
  };
}

function participantRoleId() {
  return normalizeId(IDs.roles?.StarWarsEventParticipant || "1572319166638194779");
}

/**
 * Ruolo partecipante evento (oltre alla fazione), su main e test se il ruolo esiste.
 */
async function applyStarWarsParticipantRole(client?, userId?) {
  const uid = normalizeId(userId);
  const rid = participantRoleId();
  if (!client || !uid || !rid) return { ok: false, error: "bad_args", granted: [] as string[] };

  const granted: string[] = [];
  const errors: Array<{ guildId: string; error: string }> = [];
  for (const gid of eventGuildIds(client)) {
    const guild = await resolveGuildForRoles(client, gid);
    if (!guild) {
      errors.push({ guildId: gid, error: "no_guild" });
      continue;
    }
    if (typeof guild.roles?.fetch === "function") await guild.roles.fetch().catch(() => null);
    const role =
      guild.roles.cache.get(rid) ||
      (typeof guild.roles.fetch === "function" ? await guild.roles.fetch(rid).catch(() => null) : null);
    if (!role) {
      errors.push({ guildId: gid, error: "no_participant_role" });
      continue;
    }
    const member = await fetchMember(guild, uid);
    if (!member) {
      errors.push({ guildId: gid, error: "not_in_guild" });
      continue;
    }
    if (member.roles.cache.has(role.id)) {
      granted.push(gid);
      continue;
    }
    const addErr = { message: "" };
    const added = await member.roles
      .add(role, "SW smistamento — partecipante evento")
      .then(() => true)
      .catch((err?) => {
        addErr.message = String(err?.message || err || "role_add_failed");
        return false;
      });
    if (added) granted.push(gid);
    else errors.push({ guildId: gid, error: addErr.message || "role_add_failed" });
  }
  if (errors.length) {
    global.logger?.warn?.("[SW ROLES] participant", uid, granted, errors);
  }
  return { ok: granted.length > 0, roleId: rid, granted, errors };
}

/**
 * Assegna/allinea ruolo fazione su un guild (main o test).
 */
async function applyStarWarsFactionRoleOnGuild(
  client?,
  {
    guildId,
    userId,
    factionId,
  }: { guildId?: string | null; userId?: string | null; factionId?: string | null } = {},
) {
  const gid = normalizeId(guildId);
  const uid = normalizeId(userId);
  const fid = normalizeFactionId(factionId);
  if (!client || !gid || !uid || !fid) return { ok: false, error: "bad_args" };

  const guild = await resolveGuildForRoles(client, gid);
  if (!guild) return { ok: false, error: "no_guild", guildId: gid };

  if (typeof guild.roles?.fetch === "function") await guild.roles.fetch().catch(() => null);
  const roles = allFactionRoles(guild);
  const targetRole = roles[fid];
  if (!targetRole) return { ok: false, error: "no_role", factionId: fid, guildId: gid };

  const member = await fetchMember(guild, uid);
  if (!member) return { ok: false, error: "not_in_guild", guildId: gid };

  const otherId = fid === "repubblica" ? "separatisti" : "repubblica";
  const otherRole = roles[otherId];
  if (otherRole && member.roles.cache.has(otherRole.id)) {
    await member.roles.remove(otherRole, "SW smistamento — swap fazione").catch(() => null);
  }
  if (!member.roles.cache.has(targetRole.id)) {
    const addErr = { message: "" };
    const added = await member.roles
      .add(targetRole, "SW smistamento — fazione da DB")
      .then(() => true)
      .catch((err?) => {
        addErr.message = String(err?.message || err || "role_add_failed");
        return false;
      });
    if (!added) {
      global.logger?.warn?.("[SW ROLES] faction add failed", { guildId: gid, userId: uid, factionId: fid, err: addErr.message });
      return { ok: false, error: addErr.message || "role_add_failed", roleId: targetRole.id, guildId: gid };
    }
  }
  return { ok: true, guildId: gid, roleId: targetRole.id, factionId: fid };
}

/**
 * Assegna fazione su main + test, poi ruolo partecipante.
 * (ex OnTest: ora anche sul main — l'evento è pubblico.)
 */
async function applyStarWarsFactionRoles(
  client?,
  { userId, factionId }: { userId?: string | null; factionId?: string | null } = {},
) {
  const uid = normalizeId(userId);
  const fid = normalizeFactionId(factionId);
  if (!client || !uid || !fid) return { ok: false, error: "bad_args", granted: [] as string[] };

  const granted: string[] = [];
  const errors: Array<{ guildId: string; error: string }> = [];
  for (const gid of eventGuildIds(client)) {
    const res = await applyStarWarsFactionRoleOnGuild(client, { guildId: gid, userId: uid, factionId: fid });
    if (res.ok) granted.push(gid);
    else errors.push({ guildId: gid, error: String(res.error || "failed") });
  }
  try {
    await applyStarWarsParticipantRole(client, uid);
  } catch (err) {
    global.logger?.warn?.("[SW ROLES] participant after faction", uid, err);
  }
  if (errors.length) {
    global.logger?.warn?.("[SW ROLES] faction", uid, fid, granted, errors);
  }
  return {
    ok: granted.length > 0,
    factionId: fid,
    granted,
    errors,
  };
}

/** @deprecated alias → applyStarWarsFactionRoles (main+test). */
async function applyStarWarsFactionRoleOnTest(
  client?,
  opts: { userId?: string | null; factionId?: string | null } = {},
) {
  return applyStarWarsFactionRoles(client, opts);
}

/** Legge smistati dal DB (wallet main) e assegna ruoli su main + test. */
async function syncStarWarsFactionRolesFromDb(client?) {
  if (!client) return { ok: false, error: "bad_args", synced: 0 };

  const profileGuild = walletGuildId(client);
  if (!profileGuild) return { ok: false, error: "no_main_guild", synced: 0 };
  const rows = await ActivityUserProfile.find({
    guildId: profileGuild,
    [SW_FACTION_PATH]: { $exists: true, $nin: [null, ""] },
  })
    .select({ userId: 1, "profile.events.starwars.factionId": 1 })
    .lean()
    .catch(() => []);

  let synced = 0;
  let skipped = 0;
  const seen = new Set();
  const failures: Array<{ userId: string; error: string }> = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const uid = normalizeId(row?.userId);
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    const faction = normalizeFactionId(row?.profile?.events?.starwars?.factionId);
    if (!faction) {
      skipped += 1;
      continue;
    }
    const res = await applyStarWarsFactionRoles(client, { userId: uid, factionId: faction });
    if (res.ok) synced += 1;
    else {
      skipped += 1;
      failures.push({ userId: uid, error: String(res.errors?.[0]?.error || res.error || "failed") });
    }
  }
  return { ok: true, synced, skipped, total: seen.size, profileGuild, failures: failures.slice(0, 30) };
}

/** @deprecated alias → syncStarWarsFactionRolesFromDb */
async function syncStarWarsFactionRolesOnTestFromDb(client?) {
  return syncStarWarsFactionRolesFromDb(client);
}

export = {
  FACTION_ROLE_NAMES,
  testGuildId,
  walletGuildId,
  normalizeFactionId,
  resolveFactionRoleByName,
  applyStarWarsFactionRoleOnGuild,
  applyStarWarsFactionRoles,
  applyStarWarsFactionRoleOnTest,
  applyStarWarsParticipantRole,
  syncStarWarsFactionRolesFromDb,
  syncStarWarsFactionRolesOnTestFromDb,
};
