const { ActivityUserProfile } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const { isValidGuildUserId } = require("../../../shared/db/validateWriteIds") as typeof import("../../../shared/db/validateWriteIds");
const { getBotState } = require("../../../shared/botState/botStateStore") as typeof import("../../../shared/botState/botStateStore");
const IDs = require("../../Config/ids") as typeof import("../../Config/ids");
const TIME_ZONE = "Europe/Rome";
const TARGET_WEEKDAY = 6;
const MOVIE_NIGHT_STATE_KEY = "movieNightAnnouncement.v1";
const ROME_PARTS_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const WEEKDAY_INDEX = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function getRomeParts(date = new Date()) {
  const parts: Record<string, any> = {};
  for (const part of ROME_PARTS_FORMATTER.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const hour = Number(parts.hour) === 24 ? 0 : Number(parts.hour);
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAY_INDEX[parts.weekday] || 0,
    hour,
    minute: Number(parts.minute),
  };
}

function toDateKey(year?, month?, day?) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const ATTENDANCE_DEADLINE_HOUR = 20;
const ATTENDANCE_DEADLINE_MINUTE = 45;
/** Fallback se lo stage non chiude: domenica 04:00 Rome (fine recovery). */
const SERATA_HARD_UNLOCK_HOUR = 4;
const SERATA_HARD_UNLOCK_MINUTE = 0;

function getRomeOffsetMs(utcDate?) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    timeZoneName: "shortOffset",
    hour: "2-digit",
  });
  const zoneName = dtf.formatToParts(utcDate).find((part?) => part.type === "timeZoneName")?.value;
  const match = String(zoneName || "GMT+0").match(/^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/i);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  return sign * (hours * 60 + minutes) * 60 * 1000;
}

function createUtcFromRomeLocal(year?, month?, day?, hour?, minute?) {
  const baseUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const firstOffsetMs = getRomeOffsetMs(new Date(baseUtcMs));
  let utcMs = baseUtcMs - firstOffsetMs;
  const secondOffsetMs = getRomeOffsetMs(new Date(utcMs));
  if (secondOffsetMs !== firstOffsetMs) utcMs = baseUtcMs - secondOffsetMs;
  return utcMs;
}

function getSerataFilmAttendanceDeadlineMs(saturdayKey?) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(saturdayKey || "").trim());
  if (!m) return 0;
  return createUtcFromRomeLocal(
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
    ATTENDANCE_DEADLINE_HOUR,
    ATTENDANCE_DEADLINE_MINUTE,
  );
}

/** Domenica 04:00 Rome della settimana del sabato: sblocco di sicurezza se lo stage non chiude. */
function getSerataFilmHardUnlockMs(saturdayKey?) {
  const sundayKey = addDaysToDateKey(saturdayKey, 1);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(sundayKey || "").trim());
  if (!m) return 0;
  return createUtcFromRomeLocal(
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
    SERATA_HARD_UNLOCK_HOUR,
    SERATA_HARD_UNLOCK_MINUTE,
  );
}

function addDaysToDateKey(key?, days?) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || "").trim());
  if (!m) return "";
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Number(days || 0));
  const d = new Date(utc);
  return toDateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function getRomeSaturdayKeyForWeek(date = new Date()) {
  const parts = getRomeParts(date);
  const utcDate = Date.UTC(parts.year, parts.month - 1, parts.day);
  const saturdayUtc = utcDate + (TARGET_WEEKDAY - Math.max(1, parts.weekday)) * 24 * 60 * 60 * 1000;
  const saturday = new Date(saturdayUtc);
  return toDateKey(saturday.getUTCFullYear(), saturday.getUTCMonth() + 1, saturday.getUTCDate());
}

function saturdayKeyToMondayWeekKey(saturdayKey?) {
  return addDaysToDateKey(saturdayKey, -5);
}

function canEditSerataFilmAttendance(now = new Date(), saturdayKey = null) {
  const key = saturdayKey || getActiveSerataFilmAttendanceSaturdayKey(now);
  const deadlineMs = getSerataFilmAttendanceDeadlineMs(key);
  return Number.isFinite(deadlineMs) && deadlineMs > 0 && now.getTime() < deadlineMs;
}

function isMovieNightStateClosed(state?) {
  if (!state || typeof state !== "object") return false;
  const closeId = String(state.stageCloseMessageId || "").trim();
  if (closeId && closeId !== "pending") return true;
  return Boolean(String(state.stageClosedAt || "").trim());
}

/** True se lo stage della serata di questo sabato (o extra con weekKey = data) risulta chiuso. */
async function isSerataFilmEventClosed(now = new Date()) {
  const weekSat = getRomeSaturdayKeyForWeek(now);
  const weekKey = saturdayKeyToMondayWeekKey(weekSat);
  const parts = getRomeParts(now);
  const todayKey = toDateKey(parts.year, parts.month, parts.day);
  const state = await getBotState(MOVIE_NIGHT_STATE_KEY, null);
  if (!isMovieNightStateClosed(state)) return false;
  const sk = String(state?.weekKey || "").trim();
  if (!sk) return false;
  return sk === weekKey || sk === weekSat || sk === todayKey;
}

/**
 * Sabato 20:45 → chiusura evento serata film: pagina chiusa (matrice già non strappabile).
 * Fallback domenica 04:00 se lo stage non chiude.
 */
async function canAccessSerataFilmPage(now = new Date()) {
  const weekSat = getRomeSaturdayKeyForWeek(now);
  const lockFromMs = getSerataFilmAttendanceDeadlineMs(weekSat);
  if (!Number.isFinite(lockFromMs) || lockFromMs <= 0) return true;
  const t = now.getTime();
  if (t < lockFromMs) return true;
  const hardUnlockMs = getSerataFilmHardUnlockMs(weekSat);
  if (Number.isFinite(hardUnlockMs) && hardUnlockMs > 0 && t >= hardUnlockMs) return true;
  if (await isSerataFilmEventClosed(now)) return true;
  return false;
}

/**
 * Stream: resta attivo durante la serata e si spegne con la chiusura evento (non a orario fisso).
 * Prima delle 20:45 e dopo lo sblocco soft/hard torna disponibile con la pagina.
 */
async function canServeSerataFilmStream(now = new Date()) {
  const weekSat = getRomeSaturdayKeyForWeek(now);
  const lockFromMs = getSerataFilmAttendanceDeadlineMs(weekSat);
  if (!Number.isFinite(lockFromMs) || lockFromMs <= 0) return true;
  const t = now.getTime();
  if (t < lockFromMs) return true;
  const hardUnlockMs = getSerataFilmHardUnlockMs(weekSat);
  if (Number.isFinite(hardUnlockMs) && hardUnlockMs > 0 && t >= hardUnlockMs) return true;
  /* Sabato sera (dalle 20:45 per ~6 ore) il film resta sempre visibile: prima, se lo stato risultava
     «palco chiuso» per sbaglio (es. dopo un riavvio), il film veniva bloccato a tutti a metà serata. */
  if (t < lockFromMs + 6 * 60 * 60 * 1000) return true;
  /* Dopo: stream ok finché l'evento non è chiuso; alla chiusura si spegne. */
  if (await isSerataFilmEventClosed(now)) return false;
  return true;
}

function getActiveSerataFilmAttendanceSaturdayKey(now = new Date()) {
  const weekSat = getRomeSaturdayKeyForWeek(now);
  /* Resta la settimana corrente fino allo sblocco hard (dom 04:00): dopo le 20:45
   * non si apre subito lo strappo della settimana successiva a metà serata. */
  const hardUnlockMs = getSerataFilmHardUnlockMs(weekSat);
  if (Number.isFinite(hardUnlockMs) && hardUnlockMs > 0 && now.getTime() < hardUnlockMs) {
    return weekSat;
  }
  return addDaysToDateKey(weekSat, 7) || weekSat;
}

function getSerataFilmSaturdayKeyForSession(session?) {
  const startedAt = Number(session?.startedAt || 0);
  return getRomeSaturdayKeyForWeek(startedAt > 0 ? new Date(startedAt) : new Date());
}

/**
 * Presenza = matrice staccata sul biglietto `/seratafilm`.
 * Default assente; dopo lo strappo → presente e bloccato fino alla prossima settimana.
 */
function resolveSerataFilmAttendanceForWeek(staff?, now = new Date()) {
  const saturdayKey = getActiveSerataFilmAttendanceSaturdayKey(now);
  const keyMatch = String(staff?.serataFilmAttendanceSaturdayKey || "") === saturdayKey;
  const stubTorn = keyMatch && staff?.serataFilmWillAttend === true;
  const canEdit = canEditSerataFilmAttendance(now, saturdayKey);
  return {
    saturdayKey,
    willAttend: stubTorn,
    declaredAbsent: !stubTorn,
    stubTorn,
    /* si può solo strappare (non tornare assenti) */
    editable: canEdit && !stubTorn,
  };
}

/** Assenza giustificata per auto-val: non ha staccato la matrice questa settimana. */
function isSerataFilmAbsentExcused(staff?, saturdayKey?) {
  if (!staff) return true;
  if (String(staff.serataFilmAttendanceSaturdayKey || "") !== String(saturdayKey || "")) return true;
  return staff.serataFilmWillAttend !== true;
}

/**
 * Biglietto della settimana da un profilo: staff.* (staff) oppure profile.events.serataFilm (ruolo dell'evento).
 * Restituisce la forma di staff.* così `resolveSerataFilmAttendanceForWeek` funziona per entrambi.
 */
function serataFilmTicketFromDoc(doc?, now = new Date()) {
  const staff = doc?.staff || {};
  const fromStaff = resolveSerataFilmAttendanceForWeek(staff, now);
  if (fromStaff.stubTorn) return staff;
  const ev = doc?.profile?.events?.serataFilm;
  if (ev && typeof ev === "object") {
    return {
      serataFilmAttendanceSaturdayKey: String(ev.saturdayKey || ""),
      serataFilmWillAttend: ev.willAttend === true,
    };
  }
  return staff;
}

/**
 * Stacca la matrice → presente bloccato. `willAttend: false` non è più ammesso (usa assenza di default).
 * `asStaff: false` (chi entra col ruolo dell'evento) salva in profile.events.serataFilm, per non creare un profilo staff.
 */
async function setSerataFilmWillAttend(guildId?, userId?, willAttend?, now = new Date(), opts: { asStaff?: boolean } = {}) {
  if (!isValidGuildUserId(guildId, userId)) return { ok: false, code: "bad_input" };
  const saturdayKey = getActiveSerataFilmAttendanceSaturdayKey(now);
  if (!canEditSerataFilmAttendance(now, saturdayKey)) return { ok: false, code: "closed" };
  if (willAttend !== true) return { ok: false, code: "ticket_only" };
  const asStaff = opts.asStaff !== false;

  const existing = await ActivityUserProfile.findOne({ guildId: String(guildId), userId: String(userId) })
    .select("staff.serataFilmAttendanceSaturdayKey staff.serataFilmWillAttend profile.events.serataFilm")
    .lean()
    .catch(() => null);
  const sf = resolveSerataFilmAttendanceForWeek(serataFilmTicketFromDoc(existing, now), now);
  if (sf.stubTorn) return { ok: true, already: true };

  const $set = asStaff
    ? { "staff.serataFilmAttendanceSaturdayKey": saturdayKey, "staff.serataFilmWillAttend": true }
    : { "profile.events.serataFilm": { saturdayKey, willAttend: true, tornAt: now.toISOString() } };
  const setRes = await ActivityUserProfile.findOneAndUpdate(
    { guildId: String(guildId), userId: String(userId) },
    { $set },
    { upsert: true, setDefaultsOnInsert: true },
  ).catch(() => null);
  if (!setRes) return { ok: false, code: "db_error" };
  return { ok: true };
}

async function loadSerataFilmStaffAttendanceByUserId(guildId?, userIds?) {
  const ids = [...new Set(userIds.map((id?) => String(id || "")).filter(Boolean))];
  const map = new Map();
  if (!ids.length) return map;
  const docs = await ActivityUserProfile.find(
    { guildId: String(guildId), userId: { $in: ids } },
    { userId: 1, "staff.serataFilmAttendanceSaturdayKey": 1, "staff.serataFilmWillAttend": 1 },
  )
    .lean()
    .catch(() => []);
  for (const doc of docs) {
    const uid = String(doc?.userId || "");
    if (!uid) continue;
    map.set(uid, doc?.staff || {});
  }
  return map;
}

/** Ruolo commemorativo dell'evento in corso (Star Wars): apre la pagina serata film anche ai partecipanti. */
const SERATA_EVENT_ROLE_ID = String(IDs.roles?.StarWarsEventParticipant || "1572319166638194779").trim();
/** Penalità: matrice staccata ma meno di 30 minuti nel palco → crediti evento tolti. */
const SERATA_NO_SHOW_MIN_MS = 30 * 60 * 1000;
const SERATA_NO_SHOW_PENALTY_CREDITS = 10_000;

/** True se in questa settimana la serata film fa parte dell'evento in corso (Star Wars). */
function isSerataFilmEventWeek(now = new Date()) {
  try {
    const { isStarWarsMovieNightWeek } = require("../../Community/services/movieNightSchedule") as typeof import("../../Community/services/movieNightSchedule");
    return Boolean(isStarWarsMovieNightWeek(now));
  } catch (_) {
    return false;
  }
}

/** Chi ha il ruolo commemorativo dell'evento in corso, solo nelle settimane in cui la serata è dell'evento. */
function memberHasSerataEventRoleAccess(member?, now = new Date()) {
  if (!SERATA_EVENT_ROLE_ID || !member?.roles?.cache) return false;
  if (!member.roles.cache.has(SERATA_EVENT_ROLE_ID)) return false;
  return isSerataFilmEventWeek(now);
}

export = {
  SERATA_EVENT_ROLE_ID,
  SERATA_NO_SHOW_MIN_MS,
  SERATA_NO_SHOW_PENALTY_CREDITS,
  isSerataFilmEventWeek,
  memberHasSerataEventRoleAccess,
  getRomeSaturdayKeyForWeek,
  getSerataFilmSaturdayKeyForSession,
  canEditSerataFilmAttendance,
  canAccessSerataFilmPage,
  canServeSerataFilmStream,
  isSerataFilmEventClosed,
  resolveSerataFilmAttendanceForWeek,
  serataFilmTicketFromDoc,
  isSerataFilmAbsentExcused,
  setSerataFilmWillAttend,
  loadSerataFilmStaffAttendanceByUserId,
};
