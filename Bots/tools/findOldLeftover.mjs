import { MongoClient } from "mongodb";
const OLD = "1397724990694101083";
const MONGO = process.env.MONGODB_URI;
const c = await MongoClient.connect(MONGO);
const db = c.db();
const col = db.collection("activityuserprofiles");
const asUser = await col.find({ userId: OLD }).project({ guildId: 1, userId: 1 }).toArray();
const asInviter = await col
  .find({ "profile.inviteTrack.inviterId": OLD })
  .project({ guildId: 1, userId: 1, "profile.inviteTrack": 1 })
  .toArray();
const asManager = await col
  .find({ "staff.managerId": OLD })
  .project({ guildId: 1, userId: 1, "staff.managerId": 1 })
  .toArray();
console.log(JSON.stringify({ asUser, asInviter, asManager }, null, 2));
await c.close();
