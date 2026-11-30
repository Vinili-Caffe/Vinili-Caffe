import { MongoClient } from "mongodb";
import { Client, GatewayIntentBits } from "discord.js";

const NEW = "1518584663801598244";
const GUILD = "1329080093599076474";
const MONGO = process.env.MONGODB_URI;
const TOKEN = process.env.DISCORD_TOKEN;

const c = await MongoClient.connect(MONGO);
const db = c.db();
const prof = await db.collection("activityuserprofiles").findOne({ userId: NEW, guildId: GUILD });
const stored = prof?.profile?.customRole || null;

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
await client.login(TOKEN);
await new Promise((r) => client.once("clientReady", r));
try {
  const guild = await client.guilds.fetch(GUILD);
  const member = await guild.members.fetch(NEW);
  const storedId = String(stored?.roleId || stored?.id || "").trim();
  const storedExists = storedId ? guild.roles.cache.has(storedId) : false;
  // ruolo custom live: spesso il ruolo personale assegnato all'utente
  const liveCustom = storedExists
    ? storedId
    : [...member.roles.cache.values()].find((r) => !r.managed && r.name && member.roles.cache.has(r.id)) || null;

  console.log(
    JSON.stringify(
      {
        stored,
        storedExists,
        liveRoleCount: member.roles.cache.size - 1,
        level: prof?.profile?.totals?.exp?.level,
        totalExp: prof?.profile?.totals?.exp?.totalExp,
        messagesTotal: prof?.profile?.totals?.messagesTotal,
        rankFont: prof?.profile?.rankCard?.fontKey,
      },
      null,
      2,
    ),
  );

  if (!storedExists && storedId) {
    // tieni i meta del customRole ma aggiorna id se troviamo un candidato dal leave roles già applicati
    // Non indovinare: solo segnala. Se esiste 1576286529712554094 sul membro, usalo.
    const known = "1576286529712554094";
    if (member.roles.cache.has(known)) {
      await db.collection("activityuserprofiles").updateOne(
        { _id: prof._id },
        {
          $set: {
            "profile.customRole.roleId": known,
            "profile.customRole.id": known,
            updatedAt: new Date(),
          },
        },
      );
      console.log("customRole id aggiornato a", known);
    } else {
      console.log("customRole backup mancante sul server; lascia stub");
    }
  }
} finally {
  client.destroy();
  await c.close();
}
