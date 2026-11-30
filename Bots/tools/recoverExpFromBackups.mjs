import { MongoClient } from "mongodb";

const OLD = "1397724990694101083";
const NEW = "1518584663801598244";
const GUILD = "1329080093599076474";
const MONGO = process.env.MONGODB_URI;
const c = await MongoClient.connect(MONGO);
const db = c.db();

function expBrief(doc, label) {
  const t = doc?.profile?.totals || doc?.totals || {};
  const e = t.exp || doc?.exp || {};
  return {
    label,
    userId: doc?.userId,
    level: e.level ?? doc?.level,
    totalExp: e.totalExp ?? doc?.totalExp,
    weeklyExp: e.weeklyExp,
    activityExpTotal: e.activityExpTotal,
    messagesTotal: t.messagesTotal ?? doc?.messagesTotal,
    voice: t.voiceMinutesTotal ?? t.voiceTotal ?? doc?.voiceMinutesTotal,
    updatedAt: doc?.updatedAt,
    createdAt: doc?.createdAt,
  };
}

const leave = await db.collection("userleavebackups").findOne({ userId: { $in: [OLD, NEW] } });
const leaveExp = leave?.backupDoc ? expBrief(leave.backupDoc, "leave.backupDoc") : null;

const neu = await db.collection("activityuserprofiles").findOne({ userId: NEW });
const histLevels = await db
  .collection("levelhistories")
  .find({ userId: { $in: [OLD, NEW] }, guildId: GUILD })
  .sort({ createdAt: -1 })
  .limit(20)
  .toArray()
  .catch(() => []);

const levelUsers = await db
  .collection("levelhistoryusers")
  .find({ userId: { $in: [OLD, NEW] } })
  .toArray()
  .catch(() => []);

const expusers = await db
  .collection("expusers")
  .find({ userId: { $in: [OLD, NEW] } })
  .toArray()
  .catch(() => []);

const activityusers = await db
  .collection("activityusers")
  .find({ userId: { $in: [OLD, NEW] } })
  .toArray()
  .catch(() => []);

// Cerca in transfer report / backup directories locali note
const stateHists = await db
  .collection("userfulldiscordstatehistories")
  .find({ userId: NEW })
  .sort({ capturedAt: -1 })
  .limit(5)
  .project({ capturedAt: 1, source: 1, "state.nickname": 1, "state.displayName": 1, "state.roleIds": 1 })
  .toArray();

// Qualunque doc che menzioni totalExp alto per questi user in sitedocuments? no.
// Controlla se backupDoc ha path diversi
let leaveRawExp = null;
if (leave?.backupDoc) {
  const bd = leave.backupDoc;
  leaveRawExp = {
    keys: Object.keys(bd),
    profileTotalsKeys: bd.profile?.totals ? Object.keys(bd.profile.totals) : null,
    exp: bd.profile?.totals?.exp || null,
    messages: bd.profile?.totals?.messagesTotal,
    voiceMinutes: bd.profile?.totals?.voiceMinutesTotal,
    voiceSeconds: bd.profile?.totals?.voiceSecondsTotal,
  };
}

console.log(
  JSON.stringify(
    {
      currentNew: expBrief(neu, "currentNEW"),
      leaveMeta: leave
        ? { userId: leave.userId, leftAt: leave.leftAt, expiresAt: leave.expiresAt, hasBackupDoc: Boolean(leave.backupDoc) }
        : null,
      leaveExp,
      leaveRawExp,
      levelhistories: histLevels.map((h) => ({
        userId: h.userId,
        level: h.level,
        exp: h.exp,
        totalExp: h.totalExp,
        action: h.action,
        createdAt: h.createdAt,
        keys: Object.keys(h).slice(0, 20),
      })),
      levelhistoryusers: levelUsers.map((d) => expBrief(d, "levelhistoryusers")),
      expusers: expusers.map((d) => ({ ...d, _id: String(d._id) })),
      activityusers: activityusers.map((d) => expBrief(d, "activityusers")),
      recentStateSources: stateHists,
    },
    null,
    2,
  ),
);

await c.close();
