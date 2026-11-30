import { MongoClient } from "mongodb";
import { Client, GatewayIntentBits } from "discord.js";

const OLD = "1397724990694101083";
const NEW = "1518584663801598244";
const GUILD = "1329080093599076474";
const MONGO = process.env.MONGODB_URI;
const TOKEN = process.env.DISCORD_TOKEN;

const c = await MongoClient.connect(MONGO);
const db = c.db();

const leave = await db.collection("userleavebackups").findOne({ guildId: GUILD, userId: { $in: [OLD, NEW] } });
const neu = await db.collection("activityuserprofiles").findOne({ guildId: GUILD, userId: NEW });
const oldProfiles = await db.collection("activityuserprofiles").countDocuments({ userId: OLD });
const oldSite = await db.collection("sitedocuments").countDocuments({
  $or: [{ userId: OLD }, { requesterId: OLD }, { ownerId: OLD }],
});

const bak = leave?.backupDoc?.profile?.totals || {};
const cur = neu?.profile?.totals || {};
const bakExp = bak.exp || {};
const curExp = cur.exp || {};

const fields = [
  ["level", bakExp.level, curExp.level],
  ["totalExp", bakExp.totalExp, curExp.totalExp],
  ["weeklyExp", bakExp.weeklyExp, curExp.weeklyExp],
  ["activityExpTotal", bakExp.activityExpTotal, curExp.activityExpTotal],
  ["messagesTotal", bak.messagesTotal, cur.messagesTotal],
  ["voiceTotalSeconds", bak.voiceTotalSeconds, cur.voiceTotalSeconds],
];

const mismatches = fields.filter(([, a, b]) => String(a) !== String(b));

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
await client.login(TOKEN);
await new Promise((r) => client.once("clientReady", r));
let roles = null;
try {
  const guild = await client.guilds.fetch(GUILD);
  const member = await guild.members.fetch(NEW);
  const live = new Set([...member.roles.cache.keys()].filter((id) => id !== guild.id));
  const snap = new Set((leave?.backupDoc?.profile?.discordState?.roleIds || leave?.restoreRoleIds || []).map(String));
  // hist latest
  const hist = await db
    .collection("userfulldiscordstatehistories")
    .find({ userId: NEW, guildId: GUILD })
    .sort({ capturedAt: -1 })
    .limit(1)
    .next();
  const histRoles = new Set((hist?.state?.roleIds || []).map(String));
  roles = {
    live: live.size,
    histMatch: [...histRoles].every((id) => live.has(id)),
    histCount: histRoles.size,
    customRoleId: neu?.profile?.customRole?.roleId || null,
    customRoleOnMember: member.roles.cache.has(String(neu?.profile?.customRole?.roleId || "")),
  };
} finally {
  client.destroy();
}

console.log(
  JSON.stringify(
    {
      dbOldGone: { profiles: oldProfiles, siteDocs: oldSite },
      totalsMatchLeaveBackup: mismatches.length === 0,
      mismatches,
      current: Object.fromEntries(fields.map(([k, , b]) => [k, b])),
      roles,
      notClonable: [
        "Discord user id / username / avatar globale / email",
        "OAuth sessioni sito (login col nuovo account)",
        "2 ruoli custom vecchi non più esistenti sul server (id aggiornato a quello live)",
      ],
    },
    null,
    2,
  ),
);

await c.close();
