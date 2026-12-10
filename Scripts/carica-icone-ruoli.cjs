#!/usr/bin/env node
/**
 * Carica le icone 3D e i colori dei ruoli del server principale (Vinili).
 * Si lancia SUL SERVER, la chiave del bot la incolli tu quando la chiede (input nascosto, non viene mai mostrata):
 *   ssh -t vinili-standby "~/.nvm/versions/node/v22.22.2/bin/node /tmp/carica-icone-ruoli.cjs"
 * Opzioni:  --solo-icone   --solo-colori
 * Dati: bots-ts/src/Vinili/Data/role-icons-vinili/<idRuolo>.png + colori.json
 * Colore del ruolo = colore principale dell'icona, tinta unita; sfumato solo Official Bots.
 */
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const DIR = "/opt/bot/bots-ts/src/Vinili/Data/role-icons-vinili";
const GUILD = "1329080093599076474";
const SFUMATI = new Set(["1472903558792740956"]); /* Official Bots */
const SALTA = new Set(["1329119091348213854"]); /* ruolo del bot Vinili: Discord non lo fa modificare */
/* Staff, Partner Manager, Blogger: niente colore (si toglie se c'è) */
const SENZA_COLORE = new Set(["1442568910070349985", "1544831242510270464", "1557507157899878533"]);
/* --forza: rifà anche i ruoli che hanno già il colore giusto */
const FORZA = process.argv.includes("--forza");
const SOLO_ICONE = process.argv.includes("--solo-icone");
const SOLO_COLORI = process.argv.includes("--solo-colori");
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

function chiediChiave() {
  if (process.env.DISCORD_TOKEN) return Promise.resolve(process.env.DISCORD_TOKEN.trim());
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muto = false;
    rl._writeToOutput = (s) => { if (!muto) rl.output.write(s); };
    rl.question("Incolla la chiave del bot Vinili (non si vede) e premi Invio: ", (k) => { rl.close(); process.stdout.write("\n"); ok(String(k || "").trim()); });
    muto = true;
  });
}

(async () => {
  const token = await chiediChiave();
  if (!token) { console.error("Nessuna chiave: niente fatto."); process.exit(1); }

  async function chiama(metodo, url, body) {
    for (let t = 0; t < 8; t++) {
      const r = await fetch(`https://discord.com/api/v10${url}`, {
        method: metodo,
        headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json", "X-Audit-Log-Reason": encodeURIComponent("Rebrand Vinili: icone e colori dei ruoli") },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.status === 429) {
        const j = await r.json().catch(() => ({}));
        const ms = Math.ceil((Number(j.retry_after) || 2) * 1000) + 200;
        if (ms > 3000) console.log(`  Discord chiede di aspettare ${Math.round(ms / 1000)} s…`);
        await pausa(ms);
        continue;
      }
      const testo = await r.text();
      let json = null;
      try { json = JSON.parse(testo); } catch {}
      return { ok: r.ok, status: r.status, json, testo };
    }
    return { ok: false, status: 429, json: null, testo: "troppe attese" };
  }

  const ruoli = await chiama("GET", `/guilds/${GUILD}/roles`);
  if (!ruoli.ok) {
    console.error(ruoli.status === 401 ? "Chiave non valida (401): controlla di aver incollato quella del bot Vinili." : `Non riesco a leggere i ruoli (${ruoli.status}).`);
    process.exit(1);
  }
  const nomi = new Map(ruoli.json.map((r) => [r.id, r.name]));
  const attuali = new Map(ruoli.json.map((r) => [r.id, r]));
  const colori = {};
  try { for (const c of JSON.parse(fs.readFileSync(path.join(DIR, "colori.json"), "utf8"))) colori[c.id] = c; } catch {}
  const hexInt = (h) => (h && /^#[0-9a-f]{6}$/i.test(h) ? parseInt(h.slice(1), 16) : null);

  const files = fs.readdirSync(DIR).filter((f) => /^\d+\.png$/.test(f));
  console.log(`Ruoli da aggiornare: ${files.length}${SOLO_ICONE ? " (solo icone)" : SOLO_COLORI ? " (solo colori)" : " (icone + colori)"}`);
  let ok = 0;
  const errori = [];
  for (const [i, f] of files.entries()) {
    const id = f.slice(0, -4);
    const nome = nomi.get(id);
    if (!nome) { errori.push(`${id}: ruolo non trovato`); continue; }
    if (SALTA.has(id)) { console.log(`--  ${i + 1}/${files.length} · ${nome} (saltato: va cambiato a mano)`); continue; }
    const body = {};
    const ora = attuali.get(id);
    const coloreOra = Number(ora?.colors?.primary_color ?? ora?.color ?? 0);
    const coloreIcona = hexInt(colori[id]?.colore);
    const primo = SENZA_COLORE.has(id) ? 0 : coloreIcona;
    /* icona già messa: il bot mette icona e colore insieme, quindi se il ruolo ha già il colore nuovo ha anche l'icona */
    const iconaFatta = !FORZA && !!ora?.icon && coloreIcona != null && coloreOra === coloreIcona;
    const coloreFatto = primo == null || coloreOra === primo;
    if (!FORZA && (iconaFatta || SOLO_COLORI) && (coloreFatto || SOLO_ICONE)) {
      console.log(`=   ${i + 1}/${files.length} · ${nome} (già a posto)`);
      continue;
    }
    if (!SOLO_COLORI && !iconaFatta) body.icon = `data:image/png;base64,${fs.readFileSync(path.join(DIR, f)).toString("base64")}`;
    if (!SOLO_ICONE && primo != null) body.colors = { primary_color: primo, secondary_color: SFUMATI.has(id) && primo ? hexInt(colori[id]?.colore2) : null, tertiary_color: null };
    const r = await chiama("PATCH", `/guilds/${GUILD}/roles/${id}`, body);
    if (r.ok) { ok++; console.log(`ok  ${i + 1}/${files.length} · ${nome}${primo != null && !SOLO_ICONE ? ` · ${colori[id].colore}` : ""}`); }
    else { errori.push(`${nome}: ${r.status} ${String(r.json?.message || r.testo).slice(0, 120)}`); console.log(`NO  ${i + 1}/${files.length} · ${nome} · ${r.status}`); }
  }
  console.log(`\nFatto: ${ok}/${files.length} ruoli aggiornati.`);
  if (errori.length) console.log(`Errori (${errori.length}):\n - ${errori.join("\n - ")}`);
})();
