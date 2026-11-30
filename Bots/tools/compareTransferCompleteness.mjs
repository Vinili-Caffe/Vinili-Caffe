import { MongoClient } from "mongodb";
import { Client, GatewayIntentBits } from "discord.js";

const OLD = String(process.argv[2] || "1397724990694101083").trim();
const NEW = String(process.argv[3] || "1518584663801598244").trim();
const MONGO = process.env.MONGODB_URI;
const TOKEN = process.env.DISCORD_TOKEN;
const GUILD = "1329080093599076474";

const FIELD_FILTERS = (uid) => [
  { userId: uid },
  { requesterId: uid },
  { ownerId: uid },
  { staffUserId: uid },
  { pmUserId: uid },
  { actorUserId: uid },
  { actorId: uid },
  { modId: uid },
  { authorId: uid },
  { hostId: uid },
  { claimedBy: uid },
  { closedBy: uid },
  { closeRequestedBy: uid },
  { ratingBy: uid },
  { ratedStafferId: uid },
  { subjectUserId: uid },
  { creatorUserId: uid },
  { quotedUserId: uid },
  { reposterUserId: uid },
  { sourceAuthorId: uid },
  { firstReactorId: uid },
  { reporterUserId: uid },
  { reviewerUserId: uid },
  { "profile.inviteTrack.inviterId": uid },
  { "staff.managerId": uid },
  { "rawOrder.lostLastUser": uid },
  { "boardTransfer.fromUserId": uid },
  { "boardTransfer.toUserId": uid },
  { "comments.userId": uid },
  { upvoterUserIds: uid },
  { downvoterUserIds: uid },
  { likedUserIds: uid },
  { "addedUsers.id": uid },
  { "readBy.userId": uid },
  { "reactions.userIds": uid },
  { [`users.${uid}`]: { $exists: true } },
];

async function countUid(db, uid) {
  const cols = await db.listCollections().toArray();
  const hits = [];
  let total = 0;
  for (const { name } of cols) {
    const col = db.collection(name);
    let n = 0;
    for (const f of FIELD_FILTERS(uid)) {
      try {
        n += await col.countDocuments(f);
      } catch {
        /* ignore */
      }
    }
    if (n > 0) {
      hits.push({ name, n });
      total += n;
    }
  }
  return { total, hits };
}

const mongo = await MongoClient.connect(MONGO);
const db = mongo.db();

const oldScan = await countUid(db, OLD);
const newScan = await countUid(db, NEW);

const profile = await db.collection("activityuserprofiles").findOne(
  { userId: NEW, guildId: GUILD },
  {
    projection: {
      "profile.totals.exp": 1,
      "profile.totals.messagesTotal": 1,
      "profile.totals.voiceMinutesTotal": 1,
      "profile.rankCard.fontKey": 1,
      "profile.personalityRoleIds": 1,
      "profile.customRole": 1,
      "profile.siteChromePrefs": 1,
    },
  },
);

const hist = await db
  .collection("userfulldiscordstatehistories")
  .find({ userId: NEW, guildId: GUILD })
  .sort({ capturedAt: -1 })
  .limit(1)
  .next();

const snapRoles = new Set((hist?.state?.roleIds || []).map(String));
const leave = await db.collection("userleavebackups").findOne({ userId: NEW, guildId: GUILD });
const leaveRoles = new Set([
  ...(leave?.restoreRoleIds || []),
  ...(leave?.rejoinTrackedRoleIds || []),
].map(String));

let discord = null;
if (TOKEN) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
  await client.login(TOKEN);
  await new Promise((r) => client.once("clientReady", r));
  try {
    const guild = await client.guilds.fetch(GUILD);
    const member = await guild.members.fetch(NEW).catch(() => null);
    const oldMember = await guild.members.fetch(OLD).catch(() => null);
    const live = member ? [...member.roles.cache.keys()].filter((id) => id !== guild.id) : [];
    const liveSet = new Set(live);
    const missingFromSnap = [...snapRoles].filter((id) => !liveSet.has(id));
    const missingFromLeave = [...leaveRoles].filter((id) => !liveSet.has(id) && guild.roles.cache.has(id));
    discord = {
      newInGuild: Boolean(member),
      oldInGuild: Boolean(oldMember),
      liveRoleCount: live.length,
      snapRoleCount: snapRoles.size,
      leaveRoleCount: leaveRoles.size,
      missingFromLatestSnap: missingFromSnap,
      missingFromLeaveStillExist: missingFromLeave,
      nickname: member?.nickname ?? null,
      displayName: member?.displayName ?? null,
      premiumSince: member?.premiumSince?.toISOString?.() ?? null,
      avatar: member?.user?.avatar ?? null,
      globalName: member?.user?.globalName ?? null,
      username: member?.user?.username ?? null,
    };
  } finally {
    client.destroy();
  }
}

console.log(
  JSON.stringify(
    {
      db: {
        oldLeftovers: oldScan,
        newHits: { total: newScan.total, collections: newScan.hits.length, sample: newScan.hits.slice(0, 15) },
        profileExp: profile?.profile?.totals?.exp || null,
        messagesTotal: profile?.profile?.totals?.messagesTotal ?? null,
        rankFont: profile?.profile?.rankCard?.fontKey ?? null,
        personalityRoleCount: Array.isArray(profile?.profile?.personalityRoleIds)
          ? profile.profile.personalityRoleIds.length
          : 0,
        hasChromePrefs: Boolean(profile?.profile?.siteChromePrefs),
        hasCustomRole: Boolean(profile?.profile?.customRole?.roleId || profile?.profile?.customRole?.id),
      },
      discord,
      caveats: [
        "Discord account identity (username/avatar globale/email/OAuth) resta del nuovo account",
        "Ruoli managed (boost/integration) non si copiano",
        "Server avatar/banner custom se legati all'utente Discord non sono in Mongo",
        "Sessioni sito: serve login OAuth col nuovo Discord",
      ],
    },
    null,
    2,
  ),
);

await mongo.close();
