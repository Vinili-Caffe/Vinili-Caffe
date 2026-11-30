const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.GUILD_ID || "1329080093599076474";
if (!token || !clientId) {
  console.error("missing token/clientId");
  process.exit(1);
}
const url = `https://discord.com/api/v10/applications/${clientId}/guilds/${guildId}/commands`;
const res = await fetch(url, { headers: { Authorization: `Bot ${token}` } });
const data = await res.json();
if (!Array.isArray(data)) {
  console.log(JSON.stringify(data, null, 2));
  process.exit(1);
}
const hit = data.filter((c) => /traduci|partner messaggio|sanziona/i.test(String(c.name || "")));
console.log(
  JSON.stringify(
    {
      total: data.length,
      hit: hit.map((c) => ({ name: c.name, type: c.type, id: c.id })),
    },
    null,
    2,
  ),
);
