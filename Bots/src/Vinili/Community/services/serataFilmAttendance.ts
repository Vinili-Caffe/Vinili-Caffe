/**
 * Presenze in voce durante la serata film (canale stage): chi c'era e per quanto.
 * Le usano le convalide automatiche dello staff alla chiusura della serata.
 * Era dentro la classifica case di Hogwarts (ora in Bots/archivio), che ci calcolava i punti casa.
 */
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const { getGuildChannelCached } = require("../../../shared/discord/interactionEntityCache") as typeof import("../../../shared/discord/interactionEntityCache");
const path = require("path") as typeof import("path");
const fs = require("fs") as typeof import("fs");
const attendanceSessions = new Map();
const SERATA_FILM_VOICE_CHANNEL_ID = String(IDs.channels?.serataFilm || "1497535199813042306").trim();
/* Su disco: un riavvio del bot a metà serata non deve azzerare il tempo nel palco (serve alla penalità matrice). */
const ATTENDANCE_FILE = path.join(__dirname, "../../Data/serataFilmCommunityAttendance.json");
/* Sessione più vecchia di così = residuo di un'altra serata: si ignora. */
const ATTENDANCE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
let persistTimer = null;
let hydrated = false;

function persistAttendanceSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      if (!attendanceSessions.size) {
        if (fs.existsSync(ATTENDANCE_FILE)) fs.unlinkSync(ATTENDANCE_FILE);
        return;
      }
      const sessions = [];
      for (const session of attendanceSessions.values()) {
        sessions.push({
          guildId: session.guildId,
          startedAt: session.startedAt,
          presentSince: [...session.presentSince.entries()],
          attendanceMs: [...session.attendanceMs.entries()],
        });
      }
      fs.mkdirSync(path.dirname(ATTENDANCE_FILE), { recursive: true });
      fs.writeFileSync(ATTENDANCE_FILE, JSON.stringify({ ts: Date.now(), sessions }), "utf8");
    } catch (err) {
      global.logger?.warn?.("[SERATA FILM] attendance persist failed:", err?.message || err);
    }
  }, 500);
  persistTimer.unref?.();
}

function hydrateAttendanceFromDisk() {
  if (hydrated) return;
  hydrated = true;
  try {
    if (!fs.existsSync(ATTENDANCE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(ATTENDANCE_FILE, "utf8"));
    const list = Array.isArray(raw?.sessions) ? raw.sessions : [];
    const now = Date.now();
    for (const row of list) {
      const guildId = String(row?.guildId || "").trim();
      const startedAt = Number(row?.startedAt || 0);
      if (!guildId || attendanceSessions.has(guildId)) continue;
      if (!startedAt || now - startedAt > ATTENDANCE_MAX_AGE_MS) continue;
      const session = { guildId, startedAt, presentSince: new Map(), attendanceMs: new Map() };
      for (const [uid, ms] of Array.isArray(row.attendanceMs) ? row.attendanceMs : []) {
        if (uid) session.attendanceMs.set(String(uid), Math.max(0, Number(ms) || 0));
      }
      /* Chi era nel palco al momento del salvataggio: il tempo fino al riavvio non si conosce,
       * si chiude all'ultimo salvataggio e si riapre al riavvio se è ancora dentro. */
      const savedAt = Number(raw?.ts || 0) || now;
      for (const [uid, since] of Array.isArray(row.presentSince) ? row.presentSince : []) {
        const start = Number(since || 0);
        if (!uid || !start) continue;
        const add = Math.max(0, Math.min(savedAt, now) - start);
        session.attendanceMs.set(String(uid), Number(session.attendanceMs.get(String(uid)) || 0) + add);
      }
      attendanceSessions.set(guildId, session);
    }
  } catch (err) {
    global.logger?.warn?.("[SERATA FILM] attendance hydrate failed:", err?.message || err);
  }
}

function getAttendanceSession(guildId?) {
  hydrateAttendanceFromDisk();
  return attendanceSessions.get(String(guildId || "").trim()) || null;
}

function closeAttendance(session?, userId?, now = Date.now()) {
  const uid = String(userId || "").trim();
  const started = Number(session?.presentSince?.get(uid) || 0);
  if (!started) return;
  session.presentSince.delete(uid);
  session.attendanceMs.set(uid, Number(session.attendanceMs.get(uid) || 0) + Math.max(0, now - started));
  persistAttendanceSoon();
}

async function startSerataFilmAttendanceSession(guild?) {
  const guildId = String(guild?.id || "").trim();
  if (!guildId || getAttendanceSession(guildId)) return;
  const session = {
    guildId,
    startedAt: Date.now(),
    presentSince: new Map(),
    attendanceMs: new Map(),
  };
  attendanceSessions.set(guildId, session);
  persistAttendanceSoon();
  await seedPresentMembers(guild, session);
}

/** Chi è già nel palco (avvio sessione o ripresa dopo un riavvio). */
async function seedPresentMembers(guild?, session?) {
  const channel = guild.channels.cache.get(SERATA_FILM_VOICE_CHANNEL_ID)
    || (await getGuildChannelCached(guild, SERATA_FILM_VOICE_CHANNEL_ID).catch(() => null));
  if (!channel?.members?.size) return;
  const now = Date.now();
  for (const member of channel.members.values()) {
    if (member?.user?.bot) continue;
    const uid = String(member.id);
    if (!session.presentSince.has(uid)) session.presentSince.set(uid, now);
  }
  persistAttendanceSoon();
}

function handleSerataFilmAttendanceVoiceState(oldState?, newState?) {
  hydrateAttendanceFromDisk();
  if (!attendanceSessions.size) return;
  const guildId = String(newState?.guild?.id || oldState?.guild?.id || "").trim();
  const userId = String(newState?.id || oldState?.id || "").trim();
  if (!guildId || !userId || newState?.member?.user?.bot || oldState?.member?.user?.bot) return;
  const session = getAttendanceSession(guildId);
  if (!session) return;
  const now = Date.now();
  const oldInChannel = String(oldState?.channelId || "") === SERATA_FILM_VOICE_CHANNEL_ID;
  const newInChannel = String(newState?.channelId || "") === SERATA_FILM_VOICE_CHANNEL_ID;
  if (!oldInChannel && newInChannel) {
    session.presentSince.set(userId, now);
    persistAttendanceSoon();
  }
  if (oldInChannel && !newInChannel) closeAttendance(session, userId, now);
}

function snapshotSerataFilmAttendance(guildId?, nowMs = Date.now()) {
  const session = getAttendanceSession(guildId);
  if (!session) return new Map();
  const out = new Map();
  for (const [uid, ms] of session.attendanceMs.entries()) {
    const key = String(uid || "").trim();
    if (!key) continue;
    out.set(key, Math.max(0, Number(ms) || 0));
  }
  for (const [uid, started] of session.presentSince.entries()) {
    const key = String(uid || "").trim();
    if (!key) continue;
    const pending = Math.max(0, nowMs - Number(started || 0));
    out.set(key, (out.get(key) || 0) + pending);
  }
  return out;
}

function clearSerataFilmAttendanceSession(guildId?) {
  hydrateAttendanceFromDisk();
  attendanceSessions.delete(String(guildId || "").trim());
  persistAttendanceSoon();
}

/** True se c'è una sessione presenze per la serata (senza, la penalità matrice non si applica). */
function hasSerataFilmAttendanceSession(guildId?) {
  return Boolean(getAttendanceSession(guildId));
}

async function restoreSerataFilmAttendanceSession(guild?) {
  if (!guild?.id) return;
  const restored = getAttendanceSession(guild.id);
  if (restored) {
    await seedPresentMembers(guild, restored);
    return;
  }
  const channel = guild.channels.cache.get(SERATA_FILM_VOICE_CHANNEL_ID)
    || (await getGuildChannelCached(guild, SERATA_FILM_VOICE_CHANNEL_ID).catch(() => null));
  const hasStageInstance = Boolean(channel?.stageInstance);
  let hasHumans = false;
  if (channel?.members?.size) {
    for (const member of channel.members.values()) {
      if (!member?.user?.bot) {
        hasHumans = true;
        break;
      }
    }
  }
  if (!hasStageInstance && !hasHumans) return;
  await startSerataFilmAttendanceSession(guild);
}


export = {
  startSerataFilmAttendanceSession,
  handleSerataFilmAttendanceVoiceState,
  snapshotSerataFilmAttendance,
  clearSerataFilmAttendanceSession,
  restoreSerataFilmAttendanceSession,
  hasSerataFilmAttendanceSession,
};
