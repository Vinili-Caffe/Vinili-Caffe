/**
 * Rebrand Vinili: mette le nuove icone 3D sui ruoli del server principale (una volta sola, riprende se il bot
 * si riavvia a metà). Le icone stanno in Vinili/Data/role-icons-vinili/<idRuolo>.png.
 * In più scrive in /tmp/vc_emoji_elenco.json nomi e id delle emoji del bot e dei server (solo nomi, niente segreti),
 * per allineare il catalogo emoji ai nomi nuovi.
 */
const fs = require("node:fs") as typeof import("node:fs");
const path = require("node:path") as typeof import("node:path");
const { getBotState, setBotState } = require("../../shared/botState/botStateStore") as typeof import("../../shared/botState/botStateStore");
const { isMongoReady } = require("../../shared/db/mongoConnect") as typeof import("../../shared/db/mongoConnect");
const IDs: any = require("../../Vinili/Config/ids");

/* v2: v1 è fallita su tutti i ruoli (via cache); ora PATCH diretto via REST + log degli errori */
/* v3: rifà solo le icone ridisegnate dopo (Director, Fiancé, 1st Place, Famous, Fan, Supporter, Gaming, Patron) */
/* v4: set con un colore per ruolo; icona + colore del ruolo uguale all'icona (tinta unita, sfumato solo Official Bots) */
const MARK = "roleIconsVinili.v4";
const SFUMATI = new Set(["1472903558792740956"]); /* Official Bots */
const DIR = path.join(__dirname, "..", "..", "Vinili", "Data", "role-icons-vinili");
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function scriviElencoEmoji(client: any) {
  try {
    const out: any = { app: [], guilds: {} };
    try {
      const app = await client.application?.emojis?.fetch?.();
      if (app) out.app = [...app.values()].map((e: any) => ({ name: e.name, id: e.id, animated: !!e.animated }));
    } catch {}
    for (const g of client.guilds?.cache?.values?.() || []) {
      try {
        const em = await g.emojis.fetch();
        out.guilds[g.id] = { name: g.name, emojis: [...em.values()].map((e: any) => ({ name: e.name, id: e.id, animated: !!e.animated })) };
      } catch {}
    }
    fs.writeFileSync(`/tmp/vc_emoji_elenco_${client.user?.id || "bot"}.json`, JSON.stringify(out, null, 1));
  } catch {}
}

/** Elenco delle immagini salvate in dashboard per il server principale (per trovare grafiche vecchie). */
async function scriviImmaginiDashboard() {
  try {
    const gid = String(IDs?.guilds?.main || "").trim();
    const out: any = { immagini: {}, bumpVotes: null };
    const chiavi = ["multiGuildMessages.v1", "multiGuildBumpVotes.v1", "multiGuildWelcome.v1", "multiGuildAnnouncements.v1", "multiGuildLevels.v1", "multiGuildChatReminders.v1", "multiGuildAutoResponders.v1", "multiGuildLiveAlerts.v1", "multiGuildBirthdays.v1", "multiGuildTicketPanels.v1", "multiGuildRolePanels.v1", "multiGuildPolls.v1", "multiGuildPartnershipConfig.v1", "multiGuildCustomCommands.v1"];
    for (const k of chiavi) {
      const map: any = await getBotState(k, null);
      const v = map?.[gid];
      if (v == null) continue;
      if (k === "multiGuildBumpVotes.v1") out.bumpVotes = v;
      const trovate = new Set<string>();
      JSON.stringify(v).replace(/https?:\/\/[^"\s\\)]+?\.(?:png|jpe?g|gif|webp)(?:\?[^"\s\\)]*)?|https?:\/\/(?:cdn|media)\.discordapp\.(?:com|net)\/attachments\/[^"\s\\)]+/gi, (m) => { trovate.add(m); return m; });
      if (trovate.size) out.immagini[k] = [...trovate];
    }
    fs.writeFileSync("/tmp/vc_dashboard_immagini.json", JSON.stringify(out, null, 1));
  } catch {}
}

async function runRoleIconsVinili(client?: any) {
  await scriviElencoEmoji(client);
  if (isMongoReady()) await scriviImmaginiDashboard();
  /* da qui in poi icone e colori dei ruoli li fa Scripts/carica-icone-ruoli.cjs (più veloce, lanciato a mano) */
  if (Date.now() > 0) return { ok: true, skipped: "script" };
  if (!isMongoReady() || !fs.existsSync(DIR)) return { ok: false };
  const diario = (x: any) => { try { fs.writeFileSync("/tmp/vc_role_icons.json", JSON.stringify({ ora: new Date().toISOString(), ...x }, null, 1)); } catch {} };
  const v1: any = await getBotState("roleIconsVinili.v1", null).catch(() => null);
  diario({ fase: "inizio", erroriV1: Object.entries(v1?.errori || {}).slice(0, 5) });
  const stato: any = (await getBotState(MARK, null)) || { fatti: [], errori: {} };
  if (stato.finito) return { ok: true, skipped: true };
  const gid = String(IDs?.guilds?.main || "").trim();
  /* bot-workers usa un client leggero: il REST sta in client._rest */
  const rest = client?._rest || client?.rest;
  if (!gid || !rest) { diario({ fase: "fermo", motivo: "REST non disponibile" }); return { ok: false, reason: "rest" }; }
  const { Routes } = require("discord.js") as typeof import("discord.js");
  const fatti = new Set<string>(stato.fatti || []);
  const errori: Record<string, string> = stato.errori || {};
  const files = fs.readdirSync(DIR).filter((f) => /^\d+\.png$/.test(f));
  let colori: Record<string, { colore: string; colore2?: string | null }> = {};
  try { for (const c of JSON.parse(fs.readFileSync(path.join(DIR, "colori.json"), "utf8"))) colori[c.id] = c; } catch {}
  const hexInt = (h?: string | null) => (h && /^#[0-9a-f]{6}$/i.test(h) ? parseInt(h.slice(1), 16) : null);
  let n = 0;
  let mostrati = 0;
  for (const f of files) {
    const id = f.replace(".png", "");
    if (fatti.has(id)) continue;
    diario({ fase: "invio", ruolo: id, fatti: fatti.size, caricate: n });
    try {
      const icon = `data:image/png;base64,${fs.readFileSync(path.join(DIR, f)).toString("base64")}`;
      const body: any = { icon };
      const c = colori[id];
      const primo = hexInt(c?.colore);
      if (primo != null) {
        const secondo = SFUMATI.has(id) ? hexInt(c?.colore2) : null;
        body.colors = { primary_color: primo, secondary_color: secondo, tertiary_color: null };
      }
      await rest.patch(Routes.guildRole(gid, id), { body, reason: "Rebrand Vinili: nuove icone e colori dei ruoli" });
      n++;
      delete errori[id];
    } catch (e: any) {
      errori[id] = String(e?.message || e).slice(0, 160);
      if (mostrati++ < 3) console.warn(`[ROLE-ICONS] ruolo ${id}: ${errori[id]}`);
    }
    fatti.add(id);
    diario({ fase: "in corso", fatti: fatti.size, caricate: n, ultimi: Object.entries(errori).slice(-3) });
    if (fatti.size % 10 === 0) await setBotState(MARK, { fatti: [...fatti], errori });
    await pausa(1500);
  }
  await setBotState(MARK, { fatti: [...fatti], errori, finito: true, at: new Date().toISOString(), caricate: n });
  console.log(`[ROLE-ICONS] icone ruoli caricate: ${n}/${files.length} · errori: ${Object.keys(errori).length}`);
  return { ok: true, caricate: n, errori };
}

export = { runRoleIconsVinili };
