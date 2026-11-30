import { MongoClient, ObjectId } from "mongodb";

const OLD = "1397724990694101083";
const NEW = "1518584663801598244";
const GUILD = "1329080093599076474";
const APPLY = process.argv.includes("--apply");
const MONGO = process.env.MONGODB_URI;

function isPlain(v) {
  return v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof ObjectId);
}

/** Per totals/exp: preferisci il backup (valori alti). Altrove: unisci. */
function mergePreferBackup(current, backup, path = "") {
  if (backup == null) return current;
  if (current == null) return structuredClone(backup);
  if (typeof current === "number" && typeof backup === "number") {
    // path sotto totals: tieni il max (o somma messaggi? meglio max per snapshot leave = stato reale)
    if (path.includes("totals") || path.includes(".exp")) return Math.max(current, backup);
    return Math.max(current, backup);
  }
  if (Array.isArray(current) && Array.isArray(backup)) {
    // levelHistory: concat backup + current unici
    if (path.endsWith("levelHistory")) {
      const out = [...backup];
      for (const row of current) {
        const k = JSON.stringify(row);
        if (!out.some((x) => JSON.stringify(x) === k)) out.push(row);
      }
      return out;
    }
    if (backup.length >= current.length) return structuredClone(backup);
    return current;
  }
  if (isPlain(current) && isPlain(backup)) {
    const out = { ...current };
    for (const [k, bv] of Object.entries(backup)) {
      const nextPath = path ? `${path}.${k}` : k;
      if (!(k in out) || out[k] == null || out[k] === "") out[k] = bv;
      else out[k] = mergePreferBackup(out[k], bv, nextPath);
    }
    return out;
  }
  // stringhe/bool: se backup ha contenuto più ricco sotto profile.totals usa backup
  if (path.includes("totals") || path.includes("rankCard") || path.includes("customRole") || path.includes("personality")) {
    return backup;
  }
  return current;
}

const c = await MongoClient.connect(MONGO);
const db = c.db();
const leave = await db.collection("userleavebackups").findOne({
  guildId: GUILD,
  userId: { $in: [OLD, NEW] },
});
if (!leave?.backupDoc?.profile) {
  console.error("Nessun leave.backupDoc.profile");
  process.exit(1);
}

const neu = await db.collection("activityuserprofiles").findOne({ guildId: GUILD, userId: NEW });
if (!neu) {
  console.error("Profilo NEW mancante");
  process.exit(1);
}

const bak = leave.backupDoc;
const before = {
  level: neu?.profile?.totals?.exp?.level,
  totalExp: neu?.profile?.totals?.exp?.totalExp,
  messagesTotal: neu?.profile?.totals?.messagesTotal,
};
const afterProfile = mergePreferBackup(neu.profile || {}, bak.profile, "profile");

// Forza totals.exp dal backup (fonte di verità leave)
if (bak.profile?.totals) {
  afterProfile.totals = structuredClone(bak.profile.totals);
  // conserva eventuali chiavi solo-NEW non nel backup (es. sessioni recenti) se utili
  const curTotals = neu.profile?.totals || {};
  for (const k of ["sessionChannelId", "sessionStartedAt"]) {
    if (curTotals[k] != null && afterProfile.totals[k] == null) afterProfile.totals[k] = curTotals[k];
  }
}

const patch = {
  profile: afterProfile,
  updatedAt: new Date(),
};
if (bak.moderation && typeof bak.moderation === "object") {
  patch.moderation = mergePreferBackup(neu.moderation || {}, bak.moderation, "moderation");
}
if (bak.staff && typeof bak.staff === "object") {
  patch.staff = mergePreferBackup(neu.staff || {}, bak.staff, "staff");
}
if (bak.staffRolesHistoryRetention != null) {
  patch.staffRolesHistoryRetention = bak.staffRolesHistoryRetention;
}
if (bak.bumpState != null) patch.bumpState = bak.bumpState;
if (bak.staffPexImported != null) patch.staffPexImported = bak.staffPexImported;

const preview = {
  before,
  after: {
    level: afterProfile?.totals?.exp?.level,
    totalExp: afterProfile?.totals?.exp?.totalExp,
    weeklyExp: afterProfile?.totals?.exp?.weeklyExp,
    activityExpTotal: afterProfile?.totals?.exp?.activityExpTotal,
    messagesTotal: afterProfile?.totals?.messagesTotal,
    voiceTotalSeconds: afterProfile?.totals?.voiceTotalSeconds,
    rankFont: afterProfile?.rankCard?.fontKey,
    customRole: afterProfile?.customRole?.roleId || afterProfile?.customRole?.id,
    personalityN: Array.isArray(afterProfile?.personalityRoleIds) ? afterProfile.personalityRoleIds.length : 0,
  },
  mode: APPLY ? "APPLY" : "DRY_RUN",
  leaveUserId: leave.userId,
  leaveLeftAt: leave.leftAt,
};

console.log(JSON.stringify(preview, null, 2));

if (APPLY) {
  await db.collection("activityuserprofiles").updateOne(
    { _id: neu._id },
    {
      $set: patch,
      $unset: { staffPendingPurgeAt: "" },
    },
  );
  const check = await db.collection("activityuserprofiles").findOne(
    { _id: neu._id },
    { projection: { "profile.totals.exp.level": 1, "profile.totals.exp.totalExp": 1, "profile.totals.messagesTotal": 1 } },
  );
  console.log(
    "saved:",
    JSON.stringify({
      level: check?.profile?.totals?.exp?.level,
      totalExp: check?.profile?.totals?.exp?.totalExp,
      messagesTotal: check?.profile?.totals?.messagesTotal,
    }),
  );
} else {
  console.log("Dry-run ok. Rilancia con --apply");
}

await c.close();
