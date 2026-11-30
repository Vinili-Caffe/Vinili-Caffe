import { MongoClient } from "mongodb";

const OLD = String(process.argv[2] || "").trim();
const NEW = String(process.argv[3] || "").trim();
const MONGO = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/test";

const client = await MongoClient.connect(MONGO);
const db = client.db();

const profiles = await db
  .collection("activityuserprofiles")
  .find({ userId: { $in: [OLD, NEW] } })
  .project({
    guildId: 1,
    userId: 1,
    "profile.totals.exp.totalExp": 1,
    "profile.totals.exp.level": 1,
    "profile.totals.exp.weeklyExp": 1,
    "profile.totals.messagesTotal": 1,
    "profile.rankCard.fontKey": 1,
  })
  .toArray();

const counts = {
  oldSiteDocs: await db.collection("sitedocuments").countDocuments({ userId: OLD }),
  newSiteDocs: await db.collection("sitedocuments").countDocuments({ userId: NEW }),
  oldTickets: await db.collection("sitewebtickets").countDocuments({ userId: OLD }),
  newTickets: await db.collection("sitewebtickets").countDocuments({ userId: NEW }),
  oldBoard: await db.collection("guildboardposts").countDocuments({
    $or: [
      { creatorUserId: OLD },
      { reposterUserId: OLD },
      { quotedUserId: OLD },
      { sourceAuthorId: OLD },
    ],
  }),
  oldProfiles: await db.collection("activityuserprofiles").countDocuments({ userId: OLD }),
  newProfiles: await db.collection("activityuserprofiles").countDocuments({ userId: NEW }),
  oldRequester: await db.collection("sitedocuments").countDocuments({ requesterId: OLD }),
  oldOwner: await db.collection("sitedocuments").countDocuments({ ownerId: OLD }),
};

console.log(JSON.stringify({ profiles, counts }, null, 2));
await client.close();
