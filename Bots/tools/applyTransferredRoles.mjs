#!/usr/bin/env node
/**
 * Copia i ruoli Discord da OLD → NEW (guild Vinili), usando snapshot Mongo + fetch live.
 *   node tools/applyTransferredRoles.mjs --from=OLD --to=NEW [--apply]
 */
import { MongoClient } from "mongodb";
import { Client, GatewayIntentBits, Partials } from "discord.js";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = String(a).match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true];
  }),
);

const FROM = String(args.from || "").trim();
const TO = String(args.to || "").trim();
const APPLY = Boolean(args.apply);
const MONGO = process.env.MONGODB_URI || "";
const TOKEN = process.env.DISCORD_TOKEN || process.env.TOKEN || "";
const GUILD_FALLBACK = "1329080093599076474";

if (!/^\d{16,22}$/.test(FROM) || !/^\d{16,22}$/.test(TO) || FROM === TO) {
  console.error("Serve --from e --to");
  process.exit(1);
}
if (!MONGO || !TOKEN) {
  console.error("Manca MONGODB_URI o DISCORD_TOKEN");
  process.exit(1);
}

function uniq(ids) {
  return [...new Set((ids || []).map((x) => String(x || "").trim()).filter((id) => /^\d{16,22}$/.test(id)))];
}

async function loadRoleIdsFromMongo(db) {
  const leave = await db.collection("userleavebackups").findOne({ userId: { $in: [FROM, TO] } });
  const hists = await db
    .collection("userfulldiscordstatehistories")
    .find({ userId: { $in: [FROM, TO] } })
    .sort({ capturedAt: -1 })
    .limit(10)
    .toArray();
  const prof = await db.collection("activityuserprofiles").findOne({ userId: TO });

  const fromHist = [];
  for (const h of hists) {
    const ids = h?.state?.roleIds;
    if (Array.isArray(ids) && ids.length) {
      fromHist.push(...ids);
      break; // latest non-empty
    }
  }

  const fromLeave = [
    ...(Array.isArray(leave?.restoreRoleIds) ? leave.restoreRoleIds : []),
    ...(Array.isArray(leave?.rejoinTrackedRoleIds) ? leave.rejoinTrackedRoleIds : []),
  ];
  const fromProf = [
    ...(Array.isArray(prof?.profile?.personalityRoleIds) ? prof.profile.personalityRoleIds : []),
    ...(Array.isArray(prof?.profile?.discordState?.roleIds) ? prof.profile.discordState.roleIds : []),
  ];

  return {
    guildId: String(prof?.guildId || leave?.guildId || hists[0]?.guildId || GUILD_FALLBACK),
    roleIds: uniq([...fromHist, ...fromLeave, ...fromProf]),
    sources: {
      hist: fromHist.length,
      leave: fromLeave.length,
      profile: fromProf.length,
      histCapturedAt: hists[0]?.capturedAt || null,
      histSource: hists[0]?.source || null,
    },
  };
}

async function main() {
  const mongo = await MongoClient.connect(MONGO);
  const db = mongo.db();
  const snap = await loadRoleIdsFromMongo(db);
  console.log("snapshot:", JSON.stringify(snap.sources));
  console.log("guildId:", snap.guildId);
  console.log("candidateRoles:", snap.roleIds.length);

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    partials: [Partials.GuildMember],
  });

  await client.login(TOKEN);
  await new Promise((resolve, reject) => {
    client.once("ready", resolve);
    client.once("error", reject);
    setTimeout(() => reject(new Error("ready timeout")), 30000);
  });

  try {
    const guild = await client.guilds.fetch(snap.guildId);
    await guild.roles.fetch().catch(() => null);
    const me = await guild.members.fetchMe();
    const myTop = me.roles.highest?.position ?? 0;

    let liveFrom = [];
    const fromMember = await guild.members.fetch(FROM).catch(() => null);
    if (fromMember) {
      liveFrom = [...fromMember.roles.cache.keys()].filter((id) => id !== guild.id);
      console.log("OLD still in guild, live roles:", liveFrom.length);
    } else {
      console.log("OLD not in guild (or unfetchable); uso snapshot Mongo");
    }

    const wanted = uniq([...liveFrom, ...snap.roleIds]);
    const toMember = await guild.members.fetch(TO).catch(() => null);
    if (!toMember) {
      console.error("NEW non è nel server — non posso assegnare ruoli finché non entra.");
      process.exitCode = 2;
      return;
    }

    const already = new Set([...toMember.roles.cache.keys()]);
    const skip = [];
    const add = [];

    for (const roleId of wanted) {
      if (already.has(roleId)) continue;
      const role = guild.roles.cache.get(roleId);
      if (!role) {
        skip.push({ roleId, reason: "missing_role" });
        continue;
      }
      if (role.managed) {
        skip.push({ roleId, name: role.name, reason: "managed" });
        continue;
      }
      if (role.id === guild.id) continue;
      if (role.position >= myTop) {
        skip.push({ roleId, name: role.name, reason: "above_bot", position: role.position });
        continue;
      }
      if (!me.permissions.has("ManageRoles")) {
        skip.push({ roleId, name: role.name, reason: "no_manage_roles" });
        continue;
      }
      add.push({ roleId, name: role.name, position: role.position });
    }

    console.log(
      JSON.stringify(
        {
          mode: APPLY ? "APPLY" : "DRY_RUN",
          alreadyCount: already.size - 1,
          toAdd: add,
          skipped: skip,
          nicknameFrom: fromMember?.nickname ?? null,
          nicknameTo: toMember.nickname,
          displayTo: toMember.displayName,
        },
        null,
        2,
      ),
    );

    if (!APPLY) {
      console.log("Dry-run ok. Rilancia con --apply");
      return;
    }

    if (!add.length) {
      console.log("Nessun ruolo da aggiungere.");
      return;
    }

    // Aggiungi a chunk per non martellare l'API
    const ids = add.map((r) => r.roleId);
    const chunkSize = 10;
    const added = [];
    const failed = [];
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      try {
        await toMember.roles.add(chunk, `transfer roles ${FROM} → ${TO}`);
        added.push(...chunk);
      } catch (err) {
        // fallback uno a uno
        for (const id of chunk) {
          try {
            await toMember.roles.add(id, `transfer roles ${FROM} → ${TO}`);
            added.push(id);
          } catch (e2) {
            failed.push({ roleId: id, error: e2?.message || String(e2) });
          }
        }
      }
    }

    // Nickname: se NEW non ha nick e OLD/snapshot sì
    const nick =
      (fromMember && fromMember.nickname) ||
      null;
    // dallo snapshot history
    const hist = await db
      .collection("userfulldiscordstatehistories")
      .find({ userId: { $in: [FROM, TO] } })
      .sort({ capturedAt: -1 })
      .limit(1)
      .next();
    const snapNick = hist?.state?.nickname || null;
    const wantNick = nick || snapNick;
    if (wantNick && !toMember.nickname) {
      try {
        await toMember.setNickname(wantNick, `transfer nick ${FROM} → ${TO}`);
        console.log("nickname set:", wantNick);
      } catch (e) {
        console.log("nickname skip:", e?.message || e);
      }
    }

    console.log(JSON.stringify({ added: added.length, failed }, null, 2));
  } finally {
    client.destroy();
    await mongo.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
