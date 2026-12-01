const { ActivityUserProfile } = require("../../Community/schemas/communitySchemas") as typeof import("../../Community/schemas/communitySchemas");
const { isValidGuildUserId } = require("../../../shared/db/validateWriteIds") as typeof import("../../../shared/db/validateWriteIds");
const TIME_ZONE = "Europe/Rome";
const TARGET_WEEKDAY = 6;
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

function canEditSerataFilmAttendance(now = new Date(), saturdayKey = null) {
  const key = saturdayKey || getActiveSerataFilmAttendanceSaturdayKey(now);
  const deadlineMs = getSerataFilmAttendanceDeadlineMs(key);
  return Number.isFinite(deadlineMs) && deadlineMs > 0 && now.getTime() < deadlineMs;
}

function getActiveSerataFilmAttendanceSaturdayKey(now = new Date()) {
  const weekSat = getRomeSaturdayKeyForWeek(now);
  const deadlineMs = getSerataFilmAttendanceDeadlineMs(weekSat);
  if (Number.isFinite(deadlineMs) && deadlineMs > 0 && now.getTime() < deadlineMs) {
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

/** Stacca la matrice → presente bloccato. `willAttend: false` non è più ammesso (usa assenza di default). */
async function setSerataFilmWillAttend(guildId?, userId?, willAttend?, now = new Date()) {
  if (!isValidGuildUserId(guildId, userId)) return { ok: false, code: "bad_input" };
  const saturdayKey = getActiveSerataFilmAttendanceSaturdayKey(now);
  if (!canEditSerataFilmAttendance(now, saturdayKey)) return { ok: false, code: "closed" };
  if (willAttend !== true) return { ok: false, code: "ticket_only" };

  const existing = await ActivityUserProfile.findOne({ guildId: String(guildId), userId: String(userId) })
    .select("staff.serataFilmAttendanceSaturdayKey staff.serataFilmWillAttend")
    .lean()
    .catch(() => null);
  const sf = resolveSerataFilmAttendanceForWeek(existing?.staff || {}, now);
  if (sf.stubTorn) return { ok: true, already: true };

  const setRes = await ActivityUserProfile.findOneAndUpdate(
    { guildId: String(guildId), userId: String(userId) },
    { $set: { "staff.serataFilmAttendanceSaturdayKey": saturdayKey, "staff.serataFilmWillAttend": true } },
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

export = {
  getRomeSaturdayKeyForWeek,
  getSerataFilmSaturdayKeyForSession,
  canEditSerataFilmAttendance,
  resolveSerataFilmAttendanceForWeek,
  isSerataFilmAbsentExcused,
  setSerataFilmWillAttend,
  loadSerataFilmStaffAttendanceByUserId,
};
