const { ActivityUserProfile } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const { isValidGuildUserId } = require("../../../shared/db/validateWriteIds") as typeof import("../../../shared/db/validateWriteIds");
const { ensureMongoReady } = require("../../../shared/db/mongoConnect") as typeof import("../../../shared/db/mongoConnect");

const DEFAULT_RESTORE_ANNOUNCE_SUPPRESS_MS = 5 * 60 * 1000;
const muteRestoreAnnounceSuppressByMember = new Map();

function memberSuppressKey(guildId?, userId?) {
  return `${String(guildId || "").trim()}:${String(userId || "").trim()}`;
}

function cleanupMuteRestoreAnnounceSuppress(now = Date.now()) {
  for (const [key, entry] of muteRestoreAnnounceSuppressByMember.entries()) {
    if (!entry || now >= Number(entry.until || 0)) muteRestoreAnnounceSuppressByMember.delete(key);
  }
}

function isSocialRoleAnnounceGloballySuppressed() {
  return String(process.env.VC_SUPPRESS_SOCIAL_ROLE_ANNOUNCES || "").trim() === "1";
}

function memoryQuietActive(guildId?, userId?, now = Date.now()) {
  cleanupMuteRestoreAnnounceSuppress(now);
  const entry = muteRestoreAnnounceSuppressByMember.get(memberSuppressKey(guildId, userId));
  return Boolean(entry && now < Number(entry.until || 0));
}

function rememberQuiet(guildId?, userId?, untilMs?, roleIds?, suppressAll?) {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return;
  const now = Date.now();
  cleanupMuteRestoreAnnounceSuppress(now);
  const key = memberSuppressKey(gid, uid);
  const prev = muteRestoreAnnounceSuppressByMember.get(key);
  const merged = new Set(prev?.roleIds instanceof Set ? [...prev.roleIds] : []);
  for (const id of Array.isArray(roleIds) ? roleIds : []) {
    const rid = String(id || "").trim();
    if (rid) merged.add(rid);
  }
  const until = Math.max(Number(prev?.until || 0), Number(untilMs || 0), now + 1000);
  muteRestoreAnnounceSuppressByMember.set(key, {
    until,
    roleIds: merged,
    suppressAll: Boolean(suppressAll || prev?.suppressAll),
  });
}

async function persistQuietUntil(guildId?, userId?, untilMs?) {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!isValidGuildUserId(gid, uid)) return;
  await ensureMongoReady({ maxWaitMs: 3000 }).catch(() => false);
  const until = new Date(Math.max(Date.now() + 1000, Number(untilMs || 0)));
  await ActivityUserProfile.updateOne(
    { guildId: gid, userId: uid },
    { $set: { "moderation.muteRestoreQuietUntil": until } },
    { upsert: true },
  ).catch(() => null);
}

function registerMuteMirrorRestoreRoleSuppress(guildId?, userId?, roleIds?, opts: Record<string, any> = {}) {
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return;
  const ids = (Array.isArray(roleIds) ? roleIds : [])
    .map((x?) => String(x || "").trim())
    .filter(Boolean);
  const suppressAll = opts.suppressAll !== false; /* default: silenzia tutti gli annunci membro */
  if (!ids.length && !suppressAll) return;
  const now = Date.now();
  const ttlMs = Math.max(
    1000,
    Number(opts.ttlMs || DEFAULT_RESTORE_ANNOUNCE_SUPPRESS_MS) || DEFAULT_RESTORE_ANNOUNCE_SUPPRESS_MS,
  );
  const until = now + ttlMs;
  rememberQuiet(gid, uid, until, ids, suppressAll);
  /* Cross-process (bot-workers restore → bots-vinyls annunci): quiet su Mongo. */
  void persistQuietUntil(gid, uid, until);
}

function wasRoleRestoredByMuteMirror(guildId?, userId?, roleId?) {
  if (isSocialRoleAnnounceGloballySuppressed()) return true;
  const now = Date.now();
  cleanupMuteRestoreAnnounceSuppress(now);
  const entry = muteRestoreAnnounceSuppressByMember.get(memberSuppressKey(guildId, userId));
  if (!entry || now >= Number(entry.until || 0)) return false;
  if (entry.suppressAll) return true;
  const rid = String(roleId || "").trim();
  if (!rid) return false;
  return entry.roleIds instanceof Set && entry.roleIds.has(rid);
}

async function isMuteRestoreQuietActive(guildId?, userId?) {
  if (isSocialRoleAnnounceGloballySuppressed()) return true;
  const gid = String(guildId || "").trim();
  const uid = String(userId || "").trim();
  if (!gid || !uid) return false;
  if (memoryQuietActive(gid, uid)) return true;
  if (!isValidGuildUserId(gid, uid)) return false;
  await ensureMongoReady({ maxWaitMs: 2500 }).catch(() => false);
  const doc = await ActivityUserProfile.findOne({ guildId: gid, userId: uid })
    .select("moderation.muteRestoreQuietUntil")
    .lean()
    .catch(() => null);
  const until = new Date(doc?.moderation?.muteRestoreQuietUntil || 0).getTime();
  if (!Number.isFinite(until) || until <= Date.now()) return false;
  rememberQuiet(gid, uid, until, [], true);
  return true;
}

export = {
  registerMuteMirrorRestoreRoleSuppress,
  isSocialRoleAnnounceGloballySuppressed,
  wasRoleRestoredByMuteMirror,
  isMuteRestoreQuietActive,
  DEFAULT_RESTORE_ANNOUNCE_SUPPRESS_MS,
};
