import { MongoClient } from "mongodb";

const OLD = "1397724990694101083";
const NEW = "1518584663801598244";
const MONGO = process.env.MONGODB_URI;

const c = await MongoClient.connect(MONGO);
const db = c.db();

const hist = await db
  .collection("userfulldiscordstatehistories")
  .find({ userId: { $in: [OLD, NEW] } })
  .sort({ capturedAt: -1 })
  .limit(5)
  .toArray();

const leave = await db.collection("userleavebackups").find({ userId: { $in: [OLD, NEW] } }).toArray();
const prof = await db.collection("activityuserprofiles").findOne(
  { userId: NEW },
  {
    projection: {
      guildId: 1,
      userId: 1,
      "profile.discordState": 1,
      "profile.personalityRoleIds": 1,
      "profile.customRole": 1,
      "profile.muteRoleSnapshot": 1,
      staff: 1,
    },
  },
);

function summarize(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return JSON.parse(
    JSON.stringify(rest, (_k, v) => {
      if (v && typeof v === "object" && typeof v.toHexString === "function") return String(v);
      return v;
    }),
  );
}

console.log(
  JSON.stringify(
    {
      hist: hist.map(summarize),
      leave: leave.map(summarize),
      profile: summarize(prof),
    },
    null,
    2,
  ),
);

await c.close();
