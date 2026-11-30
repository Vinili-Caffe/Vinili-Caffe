import { MongoClient } from "mongodb";
const OLD = "1397724990694101083";
const NEW = "1518584663801598244";
const MONGO = process.env.MONGODB_URI;
const c = await MongoClient.connect(MONGO);
const db = c.db();
const old = await db.collection("activityuserprofiles").findOne({ userId: OLD });
const neu = await db.collection("activityuserprofiles").findOne({ userId: NEW });
function brief(p) {
  if (!p) return null;
  return {
    _id: String(p._id),
    guildId: p.guildId,
    userId: p.userId,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    level: p?.profile?.totals?.exp?.level,
    totalExp: p?.profile?.totals?.exp?.totalExp,
    weeklyExp: p?.profile?.totals?.exp?.weeklyExp,
    messagesTotal: p?.profile?.totals?.messagesTotal,
    voice: p?.profile?.totals?.voiceMinutesTotal,
    rankFont: p?.profile?.rankCard?.fontKey,
    hasStaff: Boolean(p?.staff && Object.keys(p.staff).length),
    personalityN: Array.isArray(p?.profile?.personalityRoleIds) ? p.profile.personalityRoleIds.length : 0,
    customRole: p?.profile?.customRole?.roleId || p?.profile?.customRole?.id || null,
    chrome: Boolean(p?.profile?.siteChromePrefs),
  };
}
console.log(JSON.stringify({ old: brief(old), new: brief(neu) }, null, 2));
await c.close();
