import { MongoClient } from "mongodb";

const uid = String(process.argv[2] || "").trim();
const MONGO = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/test";
if (!/^\d{16,22}$/.test(uid)) {
  console.error("usage: scanUserIdLeftovers.mjs <userId>");
  process.exit(1);
}

const client = await MongoClient.connect(MONGO);
const db = client.db();
const cols = await db.listCollections().toArray();
const hits = [];

for (const { name } of cols) {
  const col = db.collection(name);
  // Cerca il snowflake come valore stringa in qualsiasi campo (sample via $where è lento;
  // usiamo regex su BSON serializzato via aggregation $convert dove possibile).
  let n = 0;
  try {
    n = await col.countDocuments({
      $or: [
        { $expr: { $gte: [{ $indexOfBytes: [{ $toString: "$$ROOT" }, uid] }, 0] } },
      ],
    });
  } catch {
    // fallback: campi noti + nested comuni
    const filters = [
      { userId: uid },
      { requesterId: uid },
      { ownerId: uid },
      { staffUserId: uid },
      { authorId: uid },
      { modId: uid },
      { hostId: uid },
      { claimedBy: uid },
      { subjectUserId: uid },
      { creatorUserId: uid },
      { quotedUserId: uid },
      { reposterUserId: uid },
      { sourceAuthorId: uid },
      { firstReactorId: uid },
      { pmUserId: uid },
      { actorUserId: uid },
      { actorId: uid },
      { [`users.${uid}`]: { $exists: true } },
      { "votes": { [uid]: { $exists: true } } },
    ];
    for (const f of filters) {
      try {
        n += await col.countDocuments(f);
      } catch {
        /* ignore */
      }
    }
  }
  if (n > 0) hits.push({ name, n });
}

console.log(JSON.stringify({ userId: uid, hits }, null, 2));
await client.close();
