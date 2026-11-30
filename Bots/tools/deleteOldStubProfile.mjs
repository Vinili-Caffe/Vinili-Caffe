import { MongoClient } from "mongodb";
const OLD = "1397724990694101083";
const NEW = "1518584663801598244";
const MONGO = process.env.MONGODB_URI;
const c = await MongoClient.connect(MONGO);
const db = c.db();
const old = await db.collection("activityuserprofiles").findOne({ userId: OLD });
if (!old) {
  console.log("no old profile");
  await c.close();
  process.exit(0);
}
const exp = Number(old?.profile?.totals?.exp?.totalExp || 0);
const msgs = Number(old?.profile?.totals?.messagesTotal || 0);
const level = Number(old?.profile?.totals?.exp?.level || 0);
if (exp > 0 || msgs > 0 || level > 0) {
  console.error("OLD profile non è uno stub, abort", { exp, msgs, level });
  await c.close();
  process.exit(2);
}
const res = await db.collection("activityuserprofiles").deleteOne({ _id: old._id, userId: OLD });
const left = await db.collection("activityuserprofiles").countDocuments({ userId: OLD });
const neu = await db.collection("activityuserprofiles").countDocuments({ userId: NEW });
console.log(JSON.stringify({ deleted: res.deletedCount, oldLeft: left, newProfiles: neu }, null, 2));
await c.close();
